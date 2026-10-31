-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Tenancy: organizations, teams, roles and memberships. System roles are global
-- (organization_id IS NULL); custom roles belong to one organization.

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug citext NOT NULL UNIQUE,
  business_type text NOT NULL CHECK (business_type IN (
    'real_estate', 'coaching', 'insurance', 'lending', 'healthcare', 'ecommerce', 'other'
  )),
  team_size text NOT NULL CHECK (team_size IN ('1_5', '6_20', '21_50', '51_200', '200_plus')),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  working_hours jsonb CHECK (
    working_hours IS NULL
    OR (
      jsonb_typeof(working_hours -> 'days') = 'array'
      AND jsonb_typeof(working_hours -> 'start') = 'string'
      AND jsonb_typeof(working_hours -> 'end') = 'string'
    )
  ),
  onboarding_progress jsonb NOT NULL DEFAULT '{"completed": [], "skipped": []}'::jsonb,
  created_by uuid NOT NULL REFERENCES users (id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX organizations_created_by_idx ON organizations (created_by);

CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE INDEX teams_org_idx ON teams (organization_id);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX roles_system_key_idx ON roles (key) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX roles_org_key_idx ON roles (organization_id, key) WHERE organization_id IS NOT NULL;

CREATE TABLE permissions (
  key text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE role_permissions (
  role_id uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions (key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles (id),
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  invited_by uuid REFERENCES users (id),
  joined_at timestamptz,
  suspended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX members_user_idx ON organization_members (user_id);
CREATE INDEX members_org_status_idx ON organization_members (organization_id, status);
CREATE INDEX members_team_idx ON organization_members (team_id);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  email citext NOT NULL,
  role_id uuid NOT NULL REFERENCES roles (id),
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users (id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES users (id),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX invitations_org_idx ON invitations (organization_id, created_at DESC);
CREATE UNIQUE INDEX invitations_pending_email_idx
  ON invitations (organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE data_retention_policies (
  organization_id uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  recording_days integer NOT NULL DEFAULT 90 CHECK (recording_days BETWEEN 1 AND 3650),
  transcript_days integer NOT NULL DEFAULT 365 CHECK (transcript_days BETWEEN 1 AND 3650),
  message_days integer NOT NULL DEFAULT 730 CHECK (message_days BETWEEN 1 AND 3650),
  lead_days integer CHECK (lead_days IS NULL OR lead_days BETWEEN 30 AND 3650),
  updated_by uuid REFERENCES users (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE sessions
  ADD CONSTRAINT sessions_active_organization_fk
  FOREIGN KEY (active_organization_id) REFERENCES organizations (id) ON DELETE SET NULL;
