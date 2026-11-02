-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- RLS, grants, permissions and retention for the Phase 4D tables. The policy
-- shape is identical to earlier tenant tables: ENABLE + FORCE and a check on
-- app_current_org_id().
--
-- Messages are append-only from the application's point of view: they are
-- evidence of what was sent, so only the retention sweep may remove them.
-- Campaign children are written once when the campaign starts.

ALTER TABLE follow_up_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE follow_up_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE dialler_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE dialler_campaigns FORCE ROW LEVEL SECURITY;
ALTER TABLE campaign_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_agents FORCE ROW LEVEL SECURITY;
ALTER TABLE campaign_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_leads FORCE ROW LEVEL SECURITY;

CREATE POLICY follow_ups_select ON follow_up_messages FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY follow_ups_insert ON follow_up_messages FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY campaigns_select ON dialler_campaigns FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY campaigns_insert ON dialler_campaigns FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY campaigns_update ON dialler_campaigns FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY campaign_agents_select ON campaign_agents FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY campaign_agents_insert ON campaign_agents FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY campaign_leads_select ON campaign_leads FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY campaign_leads_insert ON campaign_leads FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT ON follow_up_messages TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON dialler_campaigns TO vaani_app;
GRANT SELECT, INSERT ON campaign_agents TO vaani_app;
GRANT SELECT, INSERT ON campaign_leads TO vaani_app;

-- New capabilities for the existing system roles. The seed script rewrites the
-- same matrix on a fresh install; this keeps already-provisioned databases in
-- step without a manual reseed. Team leads may send messages but may not start
-- a campaign, because distribution crosses the team boundary.
INSERT INTO permissions (key, description) VALUES
  ('follow_ups.send', 'Send follow-up email or messaging to a lead'),
  ('campaigns.manage', 'Create and run dialler campaigns')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, grant_row.permission_key
FROM roles r
JOIN (
  VALUES
    ('owner', 'follow_ups.send'),
    ('admin', 'follow_ups.send'),
    ('manager', 'follow_ups.send'),
    ('team_lead', 'follow_ups.send'),
    ('agent', 'follow_ups.send'),
    ('owner', 'campaigns.manage'),
    ('admin', 'campaigns.manage'),
    ('manager', 'campaigns.manage')
) AS grant_row (role_key, permission_key) ON grant_row.role_key = r.key
WHERE r.organization_id IS NULL
ON CONFLICT DO NOTHING;

-- Messages follow data_retention_policies.message_days. SECURITY DEFINER so one
-- sweep covers every tenant; each row still compares against its own policy.
CREATE OR REPLACE FUNCTION follow_up_messages_delete_expired(p_batch_size integer)
RETURNS TABLE (organization_id uuid, removed integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS (
    SELECT m.id
    FROM follow_up_messages m
    LEFT JOIN data_retention_policies p ON p.organization_id = m.organization_id
    WHERE m.created_at < now() - make_interval(days => COALESCE(p.message_days, 730))
    ORDER BY m.created_at
    LIMIT p_batch_size
  ),
  removed AS (
    DELETE FROM follow_up_messages m
    USING candidates c
    WHERE m.id = c.id
    RETURNING m.organization_id
  )
  SELECT r.organization_id, count(*)::int AS removed
  FROM removed r
  GROUP BY r.organization_id
$$;

REVOKE ALL ON FUNCTION follow_up_messages_delete_expired(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION follow_up_messages_delete_expired(integer) TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
