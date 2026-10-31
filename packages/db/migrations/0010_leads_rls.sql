-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- RLS and grants for the Phase 2 tables. Same contract as 0006/0007:
-- ENABLE + FORCE so the table owner is not exempt, policy keyed on
-- app_current_org_id(), and grants narrower than the policies where a table is
-- meant to be append-only.
--
-- No new policies are granted to vaani_auth: the identity pool has no business
-- reading leads.

ALTER TABLE pipelines ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipelines FORCE ROW LEVEL SECURITY;
ALTER TABLE pipeline_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipeline_stages FORCE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_activities FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints FORCE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;

CREATE POLICY pipelines_tenant ON pipelines FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY stages_tenant ON pipeline_stages FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

-- Leads are never hard-deleted in Phase 2; archiving is a status change so the
-- activity timeline survives. data.delete is a Phase 6 flow.
CREATE POLICY leads_select ON leads FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY leads_insert ON leads FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY leads_update ON leads FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY activities_select ON lead_activities FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY activities_insert ON lead_activities FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY imports_select ON lead_imports FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY imports_insert ON lead_imports FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY imports_update ON lead_imports FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY webhooks_tenant ON webhook_endpoints FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY deliveries_select ON webhook_deliveries FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY deliveries_insert ON webhook_deliveries FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON pipelines TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON pipeline_stages TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON leads TO vaani_app;
GRANT SELECT, INSERT ON lead_activities TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON lead_imports TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON webhook_endpoints TO vaani_app;
GRANT SELECT, INSERT ON webhook_deliveries TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
