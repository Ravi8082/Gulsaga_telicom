-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Grants are deliberately narrower than RLS: RLS decides which rows are visible,
-- grants decide which operations are possible at all.

GRANT SELECT ON subscription_plans, permissions TO vaani_app, vaani_auth;

GRANT SELECT, INSERT, UPDATE ON organizations TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON teams TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON roles TO vaani_app;
GRANT SELECT ON role_permissions TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON organization_members TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON invitations TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON subscriptions TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON data_retention_policies TO vaani_app;
GRANT SELECT, INSERT ON audit_logs TO vaani_app;
GRANT USAGE, SELECT ON SEQUENCE audit_logs_id_seq TO vaani_app;

GRANT SELECT ON users TO vaani_app;
GRANT UPDATE (full_name, locale, timezone, updated_at) ON users TO vaani_app;

GRANT SELECT, INSERT, UPDATE ON users TO vaani_auth;
GRANT SELECT, INSERT, UPDATE ON sessions TO vaani_auth;
GRANT SELECT, INSERT, UPDATE ON auth_tokens TO vaani_auth;
GRANT SELECT ON organizations, roles, invitations TO vaani_auth;
GRANT INSERT ON demo_requests, contact_messages TO vaani_auth;

-- Future tables created by migrations must not be silently accessible.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
