-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 4D: the outbound follow-up channel and dialler campaigns.
--
-- follow_up_messages is an immutable outbox: a row is written only after the
-- transport answered, with the outcome kept as sent or failed. It stores the
-- body so an agent can see what was already said to a lead; retention follows
-- data_retention_policies.message_days (see the sweep at the end of 0016).
--
-- A campaign is a one-shot distribution: starting it snapshots the matching
-- open leads, assigns them round-robin (or keeps the existing owner), and
-- nudges next_follow_up_at so the leads surface in My Day and on Android.
-- There is no telephony here: the agent still places the call.

-- --------------------------------------------------- outbound follow-ups
CREATE TABLE follow_up_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  lead_id uuid NOT NULL,
  sent_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'sms')),
  status text NOT NULL CHECK (status IN ('sent', 'failed')),
  -- The address actually used. Email goes to the lead's stored address only;
  -- a free-form recipient would turn this endpoint into an open relay.
  recipient text NOT NULL CHECK (length(btrim(recipient)) BETWEEN 3 AND 254),
  subject text CHECK (subject IS NULL OR length(subject) <= 160),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  provider text NOT NULL CHECK (length(btrim(provider)) BETWEEN 1 AND 40),
  provider_ref text CHECK (provider_ref IS NULL OR length(provider_ref) <= 200),
  error_code text CHECK (error_code IS NULL OR length(error_code) <= 60),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT follow_ups_lead_tenant FOREIGN KEY (organization_id, lead_id)
    REFERENCES leads (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX follow_ups_org_created_idx ON follow_up_messages (organization_id, created_at DESC);
CREATE INDEX follow_ups_lead_created_idx ON follow_up_messages (lead_id, created_at DESC);
CREATE INDEX follow_ups_retention_idx ON follow_up_messages (created_at);

-- --------------------------------------------------------- dialler campaigns
CREATE TABLE dialler_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'running', 'paused', 'completed')),
  assignment_mode text NOT NULL DEFAULT 'round_robin'
    CHECK (assignment_mode IN ('round_robin', 'keep_owner')),
  -- Optional targeting. A null filter means "any".
  stage_id uuid,
  source text CHECK (source IS NULL OR source IN (
    'website_form', 'csv_import', 'meta_lead_ads', 'google_lead_forms',
    'indiamart', 'justdial', 'manual', 'api'
  )),
  priority text CHECK (priority IS NULL OR priority IN ('low', 'normal', 'high')),
  max_leads integer NOT NULL DEFAULT 100 CHECK (max_leads BETWEEN 1 AND 500),
  created_by uuid NOT NULL REFERENCES users (id),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX campaigns_org_id_uidx ON dialler_campaigns (organization_id, id);
CREATE INDEX campaigns_org_created_idx ON dialler_campaigns (organization_id, created_at DESC);

CREATE TRIGGER campaigns_set_updated_at BEFORE UPDATE ON dialler_campaigns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE campaign_agents (
  campaign_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Stable round-robin order; the API inserts in the order the manager chose.
  position integer NOT NULL CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, user_id),
  CONSTRAINT campaign_agents_tenant FOREIGN KEY (organization_id, campaign_id)
    REFERENCES dialler_campaigns (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX campaign_agents_user_idx ON campaign_agents (organization_id, user_id);

CREATE TABLE campaign_leads (
  campaign_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  assigned_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, lead_id),
  CONSTRAINT campaign_leads_tenant FOREIGN KEY (organization_id, campaign_id)
    REFERENCES dialler_campaigns (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT campaign_leads_lead FOREIGN KEY (organization_id, lead_id)
    REFERENCES leads (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX campaign_leads_agent_idx
  ON campaign_leads (organization_id, assigned_user_id, assigned_at DESC);
