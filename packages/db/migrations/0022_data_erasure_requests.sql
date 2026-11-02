-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 5C: the right-to-erasure queue.
--
-- Lead data is normally never deleted: archiving keeps the activity timeline for
-- the team. This table is the one reviewed exception. A member asks for a lead's
-- personal data to be erased, an owner approves, and the API hard-deletes the
-- lead row; every child row (activities, calls, recordings, transcripts,
-- insights, QA reviews, follow-ups, tasks and campaign links) goes with it
-- through ON DELETE CASCADE.
--
-- lead_id deliberately has no foreign key. The request must outlive the lead it
-- describes, otherwise the organisational record of "we erased this on this date"
-- would disappear together with the data. The lead's name is copied at request
-- time and cleared on completion, so a completed row keeps the decision trail
-- without keeping the person.
--
-- The reason and decision note stay: they are the requester's and approver's
-- own statements and are needed to justify the erasure. They may mention the
-- data subject, so the settings screen shows them only to owners.

CREATE TABLE data_erasure_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  lead_id uuid NOT NULL,
  -- Snapshot for the queue; NULL once erased.
  lead_name text CHECK (lead_name IS NULL OR length(btrim(lead_name)) BETWEEN 1 AND 160),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'rejected')),
  requested_by uuid REFERENCES users (id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users (id) ON DELETE SET NULL,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
  decided_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One open request per lead: a second asker joins the decision already in flight.
CREATE UNIQUE INDEX erasure_requests_one_pending_idx
  ON data_erasure_requests (organization_id, lead_id)
  WHERE status = 'pending';

CREATE INDEX erasure_requests_org_created_idx
  ON data_erasure_requests (organization_id, created_at DESC);

ALTER TABLE data_erasure_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_erasure_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY erasure_requests_select ON data_erasure_requests FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY erasure_requests_insert ON data_erasure_requests FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY erasure_requests_update ON data_erasure_requests FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON data_erasure_requests TO vaani_app;

-- Hard deleting a lead is now possible, but only through the audited erasure
-- service. The RLS policy is the same tenant boundary as every other table, and
-- the API checks data.delete before it gets here.
CREATE POLICY leads_delete ON leads FOR DELETE TO vaani_app
  USING (organization_id = app_current_org_id());

GRANT DELETE ON leads TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
