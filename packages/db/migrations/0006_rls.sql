-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Row Level Security. Every tenant-owned table is scoped to
-- app.current_org_id. With no setting present, policies yield NULL and return
-- zero rows, so a forgotten context fails closed.
--
-- vaani_auth has no tenant policies; it is limited by grants to identity tables
-- plus read access needed to accept an invitation. vaani_platform bypasses RLS
-- by design and is unused in Phase 1.

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams FORCE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members FORCE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE data_retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_retention_policies FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- organizations
CREATE POLICY organizations_select ON organizations FOR SELECT TO vaani_app
  USING (id = app_current_org_id());
CREATE POLICY organizations_insert ON organizations FOR INSERT TO vaani_app
  WITH CHECK (created_by = app_current_user_id());
CREATE POLICY organizations_update ON organizations FOR UPDATE TO vaani_app
  USING (id = app_current_org_id()) WITH CHECK (id = app_current_org_id());
CREATE POLICY organizations_auth_read ON organizations FOR SELECT TO vaani_auth
  USING (true);

-- ------------------------------------------------------------------------ teams
CREATE POLICY teams_tenant ON teams FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

-- ------------------------------------------------------------------------ roles
CREATE POLICY roles_select ON roles FOR SELECT TO vaani_app
  USING (organization_id IS NULL OR organization_id = app_current_org_id());
CREATE POLICY roles_insert ON roles FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY roles_update ON roles FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY roles_delete ON roles FOR DELETE TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY roles_auth_read ON roles FOR SELECT TO vaani_auth
  USING (true);

CREATE POLICY role_permissions_tenant ON role_permissions FOR SELECT TO vaani_app
  USING (
    EXISTS (
      SELECT 1 FROM roles r
      WHERE r.id = role_permissions.role_id
        AND (r.organization_id IS NULL OR r.organization_id = app_current_org_id())
    )
  );

-- ------------------------------------------------------------- members & invites
CREATE POLICY members_tenant ON organization_members FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY invitations_tenant ON invitations FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY invitations_auth_read ON invitations FOR SELECT TO vaani_auth
  USING (true);

-- ------------------------------------------------------------------------ users
CREATE POLICY users_self_or_same_org ON users FOR SELECT TO vaani_app
  USING (
    id = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM organization_members m
      WHERE m.user_id = users.id
        AND m.organization_id = app_current_org_id()
    )
  );
CREATE POLICY users_update_self ON users FOR UPDATE TO vaani_app
  USING (id = app_current_user_id())
  WITH CHECK (id = app_current_user_id());
CREATE POLICY users_auth ON users FOR ALL TO vaani_auth
  USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------ audit logs
CREATE POLICY audit_select ON audit_logs FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY audit_insert ON audit_logs FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

-- --------------------------------------------------------------- subscriptions
CREATE POLICY subscriptions_tenant ON subscriptions FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

-- ------------------------------------------------------------ retention policy
CREATE POLICY retention_tenant ON data_retention_policies FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
