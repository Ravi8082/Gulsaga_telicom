-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Right-to-erasure reaches the delivery log.
--
-- webhook_deliveries is the append-only record of every webhook attempt, and its
-- payload column carries the lead's name, phone and owner. An approved erasure deleted
-- the lead, its timeline, its tasks and its queued events — but left that copy of the
-- payload behind. Verified against this database on 2026-11-02: two attempt rows for an
-- erased lead still held "Outbox Drain Lead" and +919876500088.
--
-- The fix keeps the row and drops the personal data. The workspace must still be able to
-- prove it told an endpoint about an event, when, and what the receiver answered, so the
-- attempt, status code, error class and timestamps stay; only the payload becomes a
-- redaction marker. lead_id is recorded from here on so the erasure can find the rows;
-- it has no foreign key, for the same reason 0023 gave the outbox — the log must be
-- writable without a live lead row, and a delivery must survive the lead it describes.

ALTER TABLE webhook_deliveries ADD COLUMN lead_id uuid;

-- Events about a lead all carry it at data.lead.id; anything else keeps a null lead_id
-- and is left alone.
UPDATE webhook_deliveries
   SET lead_id = (payload -> 'data' -> 'lead' ->> 'id')::uuid
 WHERE payload -> 'data' -> 'lead' ->> 'id'
       ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

CREATE INDEX webhook_deliveries_lead_idx ON webhook_deliveries (organization_id, lead_id)
  WHERE lead_id IS NOT NULL;

-- Erasures approved before this migration left their payloads behind and the lead row is
-- already gone, so those copies can no longer be matched to anything. Redact them now.
UPDATE webhook_deliveries d
   SET payload = jsonb_build_object(
         'redactedAt', now(),
         'redactedBecause', 'data.erasure_completed',
         'leadId', d.lead_id::text,
         'eventType', d.event_type
       )
 WHERE d.lead_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM leads l
     WHERE l.organization_id = d.organization_id AND l.id = d.lead_id
   );

-- Redaction is the only UPDATE this table ever receives, and it always runs inside the
-- erasing workspace's own tenant context.
CREATE POLICY deliveries_update ON webhook_deliveries FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT UPDATE ON webhook_deliveries TO vaani_app;

/**
 * The drain now hands lead_id back with the event, so the attempt it logs can be found
 * again by a later erasure. Postgres cannot add a column to an existing function's
 * RETURNS TABLE, so this replaces 0023's version; its grants go with it and are re-set.
 */
DROP FUNCTION webhook_outbox_claim(integer, integer);

CREATE FUNCTION webhook_outbox_claim(p_batch_size integer, p_lease_seconds integer)
RETURNS TABLE (
  id uuid,
  organization_id uuid,
  endpoint_id uuid,
  url text,
  secret text,
  event_type text,
  lead_id uuid,
  payload jsonb,
  attempt integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH picked AS (
    SELECT o.id
    FROM webhook_outbox o
    JOIN webhook_endpoints e ON e.id = o.endpoint_id
    WHERE e.is_active = true
      AND (
        (o.status IN ('pending', 'retrying') AND o.next_attempt_at <= now())
        OR (o.status = 'delivering' AND o.locked_at < now() - make_interval(secs => p_lease_seconds))
      )
    ORDER BY o.next_attempt_at
    LIMIT p_batch_size
    FOR UPDATE OF o SKIP LOCKED
  ),
  leased AS (
    UPDATE webhook_outbox o
    SET status = 'delivering', locked_at = now(), attempts = o.attempts + 1, updated_at = now()
    FROM picked p
    WHERE o.id = p.id
    RETURNING o.id, o.organization_id, o.endpoint_id, o.event_type, o.lead_id, o.payload, o.attempts
  )
  SELECT l.id, l.organization_id, l.endpoint_id, e.url, e.secret,
         l.event_type, l.lead_id, l.payload, l.attempts AS attempt
  FROM leased l
  JOIN webhook_endpoints e ON e.id = l.endpoint_id
$$;

REVOKE ALL ON FUNCTION webhook_outbox_claim(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION webhook_outbox_claim(integer, integer) TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
