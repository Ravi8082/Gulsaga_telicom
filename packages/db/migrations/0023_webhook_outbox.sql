-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Durable outbound webhooks. Phase 2 posted events fire-and-forget after the lead
-- transaction committed, so a restarting API, a 5xx receiver or a network blip lost
-- the event forever. This is an outbox: the lead transaction inserts one row per
-- matching endpoint, so "the lead changed" and "the receiver will be told" commit
-- together or not at all.
--
-- webhook_deliveries keeps its old job — an append-only log of every attempt — and
-- the outbox keeps only work in flight: a delivered row is deleted once its attempt
-- is logged, so the table holds pending, backing-off and dead letters.
--
-- Right-to-erasure reaches in here too. A request that was approved yesterday must
-- not let a queue from this morning deliver the erased lead's name and number
-- tomorrow, so lead_id is recorded and the erasure flow deletes queued rows for it.
-- It has no foreign key: the rows must be deletable without touching leads.

CREATE TABLE webhook_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  lead_id uuid,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivering', 'retrying', 'delivered', 'dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'delivering' OR locked_at IS NOT NULL)
);

-- Rows never settle as 'delivered' (they are deleted), but the value is kept so a
-- dead letter can be replayed by hand without inventing a status.
CREATE INDEX webhook_outbox_due_idx ON webhook_outbox (next_attempt_at)
  WHERE status IN ('pending', 'delivering', 'retrying');
CREATE INDEX webhook_outbox_org_idx ON webhook_outbox (organization_id, created_at DESC);
CREATE INDEX webhook_outbox_lead_idx ON webhook_outbox (organization_id, lead_id)
  WHERE lead_id IS NOT NULL;

CREATE TRIGGER webhook_outbox_set_updated_at BEFORE UPDATE ON webhook_outbox
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE webhook_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_outbox FORCE ROW LEVEL SECURITY;

CREATE POLICY outbox_tenant ON webhook_outbox FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON webhook_outbox TO vaani_app;

/**
 * Hands one batch of due events to a worker and leases it, across every tenant at
 * once, which is why it is SECURITY DEFINER: the drain has no organization context
 * until a row is claimed. RLS still governs every ordinary query.
 *
 * SKIP LOCKED means two API replicas never take the same row. A lease older than
 * itself is abandoned — that is a worker that died mid-delivery — so the event is
 * retried rather than stranded. Endpoints that are switched off are not claimed at
 * all, so their queue waits without burning attempts.
 */
CREATE OR REPLACE FUNCTION webhook_outbox_claim(p_batch_size integer, p_lease_seconds integer)
RETURNS TABLE (
  id uuid,
  organization_id uuid,
  endpoint_id uuid,
  url text,
  secret text,
  event_type text,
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
    RETURNING o.id, o.organization_id, o.endpoint_id, o.event_type, o.payload, o.attempts
  )
  SELECT l.id, l.organization_id, l.endpoint_id, e.url, e.secret,
         l.event_type, l.payload, l.attempts AS attempt
  FROM leased l
  JOIN webhook_endpoints e ON e.id = l.endpoint_id
$$;

REVOKE ALL ON FUNCTION webhook_outbox_claim(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION webhook_outbox_claim(integer, integer) TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
