-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 2 domain tables: pipelines, leads, their activity timeline, CSV imports
-- and outbound webhooks. Every table carries organization_id so one policy shape
-- applies to all of them (see 0010_leads_rls.sql).
--
-- Row scope by role (own / team / all) is enforced in the API layer, where the
-- caller's permission set is already resolved. The database guarantees tenant
-- isolation, which is the boundary that must never depend on application code.

-- ------------------------------------------------------------------- pipelines
CREATE TABLE pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX pipelines_org_name_idx ON pipelines (organization_id, lower(name));
CREATE UNIQUE INDEX pipelines_one_default_idx ON pipelines (organization_id) WHERE is_default;

CREATE TABLE pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL REFERENCES pipelines (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  category text NOT NULL CHECK (category IN ('open', 'won', 'lost')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pipeline_id, key),
  UNIQUE (pipeline_id, position)
);

CREATE INDEX stages_org_idx ON pipeline_stages (organization_id, pipeline_id, position);

-- ----------------------------------------------------------------------- leads
CREATE TABLE leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  -- Ten local digits and the canonical E.164 form. Dedupe uses E.164.
  phone text NOT NULL CHECK (phone ~ '^[0-9]{10}$'),
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+91[0-9]{10}$'),
  email citext,
  company text,
  city text,
  source text NOT NULL CHECK (source IN (
    'website_form', 'csv_import', 'meta_lead_ads', 'google_lead_forms',
    'indiamart', 'justdial', 'manual', 'api'
  )),
  source_detail text,
  stage_id uuid NOT NULL REFERENCES pipeline_stages (id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost', 'archived')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  owner_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  -- Deal value in paise so no floating point ever touches money.
  value_paise bigint CHECK (value_paise IS NULL OR value_paise >= 0),
  notes text,
  next_follow_up_at timestamptz,
  last_activity_at timestamptz,
  last_outcome text CHECK (last_outcome IS NULL OR last_outcome IN (
    'connected', 'no_answer', 'not_reachable', 'wrong_number',
    'interested', 'not_interested', 'callback'
  )),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE UNIQUE INDEX leads_org_phone_idx ON leads (organization_id, phone_e164);
CREATE INDEX leads_org_stage_idx ON leads (organization_id, stage_id, status);
CREATE INDEX leads_org_owner_idx ON leads (organization_id, owner_user_id, status);
CREATE INDEX leads_org_team_idx ON leads (organization_id, team_id, status);
CREATE INDEX leads_org_follow_up_idx ON leads (organization_id, next_follow_up_at)
  WHERE status = 'open' AND next_follow_up_at IS NOT NULL;
CREATE INDEX leads_org_recent_idx ON leads (organization_id, last_activity_at DESC NULLS LAST);
CREATE INDEX leads_org_created_idx ON leads (organization_id, created_at DESC);

CREATE TRIGGER leads_set_updated_at BEFORE UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- activities
CREATE TABLE lead_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN (
    'call', 'note', 'whatsapp', 'email', 'meeting',
    'stage_change', 'assignment', 'import', 'system'
  )),
  outcome text CHECK (outcome IS NULL OR outcome IN (
    'connected', 'no_answer', 'not_reachable', 'wrong_number',
    'interested', 'not_interested', 'callback'
  )),
  summary text NOT NULL CHECK (length(btrim(summary)) BETWEEN 1 AND 1000),
  next_follow_up_at timestamptz,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX activities_lead_idx ON lead_activities (lead_id, occurred_at DESC);
CREATE INDEX activities_org_recent_idx ON lead_activities (organization_id, occurred_at DESC);

-- ------------------------------------------------------------- import batches
CREATE TABLE lead_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users (id),
  file_name text NOT NULL,
  status text NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'committed', 'cancelled')),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  imported_rows integer NOT NULL DEFAULT 0 CHECK (imported_rows >= 0),
  skipped_rows integer NOT NULL DEFAULT 0 CHECK (skipped_rows >= 0),
  failed_rows integer NOT NULL DEFAULT 0 CHECK (failed_rows >= 0),
  mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz
);

CREATE INDEX lead_imports_org_idx ON lead_imports (organization_id, created_at DESC);

-- ------------------------------------------------------------------ webhooks
CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  url text NOT NULL CHECK (url ~ '^https://'),
  -- Returned once at creation and used to sign the `x-vaani-signature` header.
  -- Stored as-is: encrypting integration credentials at rest is Phase 6 work.
  secret text NOT NULL,
  event_types text[] NOT NULL DEFAULT ARRAY['lead.created']::text[]
    CHECK (array_length(event_types, 1) > 0),
  is_active boolean NOT NULL DEFAULT true,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX webhook_endpoints_org_idx ON webhook_endpoints (organization_id, created_at DESC);

CREATE TRIGGER webhook_endpoints_set_updated_at BEFORE UPDATE ON webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  status_code integer,
  error text,
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX webhook_deliveries_endpoint_idx ON webhook_deliveries (endpoint_id, created_at DESC);
