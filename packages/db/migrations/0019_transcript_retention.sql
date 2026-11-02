-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 4B retention: transcripts follow data_retention_policies.transcript_days
-- (365 by default). The insight derived from a transcript is deleted with it,
-- because the summary and sentiment are the same customer content in a shorter
-- form. QA reviews are human-authored and remain part of the call record.
--
-- SECURITY DEFINER so one sweep covers every tenant; each row still compares
-- against its own organization's policy.

CREATE OR REPLACE FUNCTION call_transcripts_delete_expired(p_batch_size integer)
RETURNS TABLE (organization_id uuid, removed integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS (
    SELECT t.id, t.organization_id, t.call_id
    FROM call_transcripts t
    LEFT JOIN data_retention_policies p ON p.organization_id = t.organization_id
    WHERE t.created_at < now() - make_interval(days => COALESCE(p.transcript_days, 365))
    ORDER BY t.created_at
    LIMIT p_batch_size
  ),
  removed AS (
    DELETE FROM call_transcripts t
    USING candidates c
    WHERE t.id = c.id
    RETURNING t.organization_id
  ),
  removed_insights AS (
    DELETE FROM call_insights i
    USING candidates c
    WHERE i.organization_id = c.organization_id AND i.call_id = c.call_id
    RETURNING 1
  )
  SELECT r.organization_id, count(*)::int AS removed
  FROM removed r
  GROUP BY r.organization_id
$$;

REVOKE ALL ON FUNCTION call_transcripts_delete_expired(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION call_transcripts_delete_expired(integer) TO vaani_app;
