-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- RLS and grants for the Phase 3 tables. Tenant isolation matches every earlier
-- domain table: ENABLE + FORCE, policy on app_current_org_id().
--
-- Call rows are an operational record. Agents update their own wrap-up fields
-- through the API; the table grants UPDATE because wrap-ups are corrected after
-- the fact. Deletion is not granted: retention and erasure are Phase 6 flows.

ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE calls FORCE ROW LEVEL SECURITY;
ALTER TABLE call_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_recordings FORCE ROW LEVEL SECURITY;
ALTER TABLE device_push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_push_tokens FORCE ROW LEVEL SECURITY;

CREATE POLICY calls_select ON calls FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY calls_insert ON calls FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY calls_update ON calls FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY recordings_tenant ON call_recordings FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY device_tokens_tenant ON device_push_tokens FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON calls TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON call_recordings TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON device_push_tokens TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
