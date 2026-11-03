-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 6A: embeddable lead capture forms. An administrator configures a form
-- inside the workspace; the public token is the only credential a visitor's
-- browser ever carries, so it grants exactly one thing — creating a lead through
-- that one form. Submissions are logged beside the lead so a duplicate phone
-- number is still visible to the team instead of vanishing.

CREATE TABLE lead_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  -- 32 base64url characters from 24 random bytes. Published in the embed snippet,
  -- so it is an identifier rather than a secret; it is still long enough that the
  -- form cannot be found by guessing.
  token text NOT NULL UNIQUE CHECK (token ~ '^lf_[A-Za-z0-9_-]{32}$'),
  -- Both columns carry organization_id so RLS still isolates the row; the service
  -- checks that the stage belongs to the same organization before inserting.
  stage_id uuid NOT NULL REFERENCES pipeline_stages (id) ON DELETE CASCADE,
  -- Null means "route to whoever configured the form once they are gone". The
  -- lookup below prefers an active owner and falls back to an active creator.
  owner_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  headline text CHECK (headline IS NULL OR char_length(headline) <= 120),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  success_message text NOT NULL DEFAULT 'Thank you. Our team will call you shortly.'
    CHECK (char_length(btrim(success_message)) BETWEEN 1 AND 300),
  ask_company boolean NOT NULL DEFAULT true,
  ask_city boolean NOT NULL DEFAULT true,
  ask_email boolean NOT NULL DEFAULT true,
  ask_message boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  -- Denormalised counters so the settings screen does not aggregate over a table
  -- that grows with every visitor.
  submission_count integer NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
  last_submitted_at timestamptz,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX lead_forms_org_idx ON lead_forms (organization_id, created_at DESC);

CREATE TRIGGER lead_forms_set_updated_at BEFORE UPDATE ON lead_forms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per visitor submission. The lead is the record of truth; this table
-- exists so a rejected duplicate can be seen and followed up by hand.
CREATE TABLE lead_form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  form_id uuid NOT NULL REFERENCES lead_forms (id) ON DELETE CASCADE,
  -- SET NULL, not CASCADE: the submission is evidence that the form received a
  -- visitor. The erasure flow scrubs the name and phone in the same transaction.
  lead_id uuid REFERENCES leads (id) ON DELETE SET NULL,
  outcome text NOT NULL CHECK (outcome IN ('created', 'duplicate')),
  detail text CHECK (detail IS NULL OR char_length(detail) <= 200),
  name text CHECK (name IS NULL OR char_length(name) <= 160),
  phone_e164 text CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+91[0-9]{10}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX lead_form_submissions_form_idx
  ON lead_form_submissions (form_id, created_at DESC);
CREATE INDEX lead_form_submissions_lead_idx
  ON lead_form_submissions (organization_id, lead_id)
  WHERE lead_id IS NOT NULL;

ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_forms FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_form_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_form_submissions FORCE ROW LEVEL SECURITY;

CREATE POLICY lead_forms_tenant ON lead_forms FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY lead_form_submissions_tenant ON lead_form_submissions FOR ALL TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON lead_forms TO vaani_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON lead_form_submissions TO vaani_app;

-- The public submit path has no organization context yet, so the token lookup is
-- a narrow SECURITY DEFINER helper — the same shape as auth_resolve_api_key.
-- It returns only what the embed needs plus the identity the lead will be
-- attributed to, and it refuses when the form is paused or neither the owner nor
-- the creator is still an active member of the workspace.
CREATE OR REPLACE FUNCTION public_lead_form_lookup(p_token text)
RETURNS TABLE (
  form_id uuid,
  organization_id uuid,
  organization_name text,
  form_name text,
  headline text,
  description text,
  success_message text,
  stage_id uuid,
  owner_user_id uuid,
  ask_company boolean,
  ask_city boolean,
  ask_email boolean,
  ask_message boolean,
  actor_user_id uuid,
  actor_email text,
  actor_full_name text,
  actor_email_verified boolean,
  actor_locale text,
  actor_timezone text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    f.id,
    f.organization_id,
    o.name,
    f.name,
    f.headline,
    f.description,
    f.success_message,
    f.stage_id,
    f.owner_user_id,
    f.ask_company,
    f.ask_city,
    f.ask_email,
    f.ask_message,
    actor.user_id,
    u.email::text,
    u.full_name,
    u.email_verified_at IS NOT NULL,
    u.locale,
    u.timezone
  FROM lead_forms f
  JOIN organizations o ON o.id = f.organization_id AND o.status = 'active'
  JOIN LATERAL (
    SELECT m.user_id
    FROM organization_members m
    WHERE m.organization_id = f.organization_id
      AND m.status = 'active'
      AND m.user_id = ANY (ARRAY_REMOVE(ARRAY[f.owner_user_id, f.created_by], NULL))
    ORDER BY (m.user_id = f.owner_user_id) DESC
    LIMIT 1
  ) actor ON true
  JOIN users u ON u.id = actor.user_id AND u.status = 'active'
  WHERE f.token = p_token
    AND f.is_active
$$;

REVOKE ALL ON FUNCTION public_lead_form_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_lead_form_lookup(text) TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
