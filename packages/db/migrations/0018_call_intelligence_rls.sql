-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- RLS, grants and permission bootstrap for the Phase 4B tables. Transcripts and
-- insights are rewritten by the analysis endpoint, so the tenant role needs
-- UPDATE for the upsert; QA reviewers revise their own scorecard through the same
-- upsert. Deletion only happens when the parent call is deleted.

ALTER TABLE call_transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_transcripts FORCE ROW LEVEL SECURITY;
ALTER TABLE call_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_insights FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_reviews FORCE ROW LEVEL SECURITY;

CREATE POLICY transcripts_select ON call_transcripts FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY transcripts_insert ON call_transcripts FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY transcripts_update ON call_transcripts FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY insights_select ON call_insights FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY insights_insert ON call_insights FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY insights_update ON call_insights FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY qa_reviews_select ON qa_reviews FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY qa_reviews_insert ON qa_reviews FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY qa_reviews_update ON qa_reviews FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON call_transcripts TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON call_insights TO vaani_app;
GRANT SELECT, INSERT, UPDATE ON qa_reviews TO vaani_app;

-- The QA seat gains read-only access to calls and recordings so a reviewer can
-- open what they score; analysis is a separate permission from reviewing.
INSERT INTO permissions (key, description) VALUES
  ('calls.analyse', 'Transcribe calls and generate summaries')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, grant_row.permission_key
FROM roles r
JOIN (
  VALUES
    ('owner', 'calls.analyse'),
    ('admin', 'calls.analyse'),
    ('manager', 'calls.analyse'),
    ('team_lead', 'calls.analyse'),
    ('qa_reviewer', 'calls.analyse'),
    ('qa_reviewer', 'calls.view.all'),
    ('qa_reviewer', 'recordings.listen')
) AS grant_row (role_key, permission_key) ON grant_row.role_key = r.key
WHERE r.organization_id IS NULL
ON CONFLICT DO NOTHING;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
