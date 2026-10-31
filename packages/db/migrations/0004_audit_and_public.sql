-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Audit trail (append-only) and platform-level public form submissions.

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  organization_id uuid REFERENCES organizations (id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  actor_email citext,
  action text NOT NULL CHECK (length(action) <= 80),
  entity_type text NOT NULL CHECK (length(entity_type) <= 60),
  entity_id uuid,
  summary text NOT NULL CHECK (length(summary) <= 300),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_org_created_idx ON audit_logs (organization_id, created_at DESC, id DESC);
CREATE INDEX audit_actor_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_action_idx ON audit_logs (action, created_at DESC);

CREATE FUNCTION prevent_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END
$$;

CREATE TRIGGER audit_logs_no_update
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE TABLE demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(full_name) <= 120),
  work_email citext NOT NULL,
  phone text,
  company text NOT NULL CHECK (length(company) <= 120),
  team_size text NOT NULL,
  interest text NOT NULL,
  message text CHECK (message IS NULL OR length(message) <= 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'scheduled', 'closed')),
  consent_at timestamptz NOT NULL,
  source text NOT NULL DEFAULT 'website',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX demo_requests_created_idx ON demo_requests (created_at DESC);

CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(full_name) <= 120),
  email citext NOT NULL,
  topic text NOT NULL CHECK (topic IN ('sales', 'support', 'privacy', 'security', 'other')),
  message text NOT NULL CHECK (length(message) <= 4000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'resolved')),
  consent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX contact_messages_created_idx ON contact_messages (created_at DESC);

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END
$$;

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER organizations_set_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER organization_members_set_updated_at BEFORE UPDATE ON organization_members
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
