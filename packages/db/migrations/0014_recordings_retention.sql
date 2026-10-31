-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Recording retention. Each organization keeps recordings for
-- data_retention_policies.recording_days; this sweep removes rows past that
-- point and returns the storage keys so the matching files can be deleted too.
--
-- It is SECURITY DEFINER because retention is the one job that must see every
-- tenant at once. RLS stays in force for every ordinary query, and the function
-- only ever deletes recordings already older than their own organization's
-- policy.

CREATE INDEX recordings_retention_due_idx ON call_recordings (created_at);

CREATE OR REPLACE FUNCTION recordings_delete_expired(p_batch_size integer)
RETURNS TABLE (organization_id uuid, call_id uuid, storage_key text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS (
    SELECT r.id
    FROM call_recordings r
    LEFT JOIN data_retention_policies p ON p.organization_id = r.organization_id
    WHERE r.created_at < now() - make_interval(days => COALESCE(p.recording_days, 90))
    ORDER BY r.created_at
    LIMIT p_batch_size
  ),
  removed AS (
    DELETE FROM call_recordings r
    USING candidates c
    WHERE r.id = c.id
    RETURNING r.organization_id, r.call_id, r.storage_key
  ),
  cleared AS (
    UPDATE calls s
    SET recording_status = 'none', updated_at = now()
    FROM removed rm
    WHERE s.id = rm.call_id
  )
  SELECT organization_id, call_id, storage_key FROM removed
$$;

REVOKE ALL ON FUNCTION recordings_delete_expired(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recordings_delete_expired(integer) TO vaani_app;
