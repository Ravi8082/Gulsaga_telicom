-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 3 calling core: the call record itself, the optional recording that was
-- legitimately available to the agent, and push tokens for the Android app.
--
-- Only calls tied to a known CRM lead exist here. Android call-log sync matches
-- numbers against the tenant's leads before anything is stored; unmatched
-- personal calls are discarded by the API and never reach this table.

-- Composite tenant key so a call can never point at another organization's lead
-- even if an application check is missed.
CREATE UNIQUE INDEX leads_org_id_uidx ON leads (organization_id, id);

CREATE TABLE calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  lead_id uuid NOT NULL,
  agent_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  source text NOT NULL CHECK (source IN (
    'android_call_log', 'android_manual', 'web_manual', 'api'
  )),
  -- The Android call-log identifier (or a client-generated id for manual
  -- wrap-ups). Unique per agent so a retried sync cannot double-count a call.
  client_call_id text CHECK (
    client_call_id IS NULL OR length(btrim(client_call_id)) BETWEEN 1 AND 128
  ),
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds BETWEEN 0 AND 86400),
  outcome text NOT NULL CHECK (outcome IN (
    'connected', 'no_answer', 'not_reachable', 'wrong_number',
    'interested', 'not_interested', 'callback'
  )),
  disposition text CHECK (
    disposition IS NULL OR length(btrim(disposition)) BETWEEN 1 AND 80
  ),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  recording_status text NOT NULL DEFAULT 'none'
    CHECK (recording_status IN ('none', 'available', 'failed')),
  next_follow_up_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calls_time_order CHECK (ended_at IS NULL OR ended_at >= started_at),
  CONSTRAINT calls_lead_tenant FOREIGN KEY (organization_id, lead_id)
    REFERENCES leads (organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX calls_client_id_idx
  ON calls (organization_id, agent_user_id, client_call_id)
  WHERE client_call_id IS NOT NULL;
CREATE UNIQUE INDEX calls_org_id_uidx ON calls (organization_id, id);
CREATE INDEX calls_org_started_idx ON calls (organization_id, started_at DESC);
CREATE INDEX calls_org_agent_started_idx ON calls (organization_id, agent_user_id, started_at DESC);
CREATE INDEX calls_lead_started_idx ON calls (lead_id, started_at DESC);
CREATE INDEX calls_org_follow_up_idx ON calls (organization_id, next_follow_up_at)
  WHERE next_follow_up_at IS NOT NULL;

CREATE TRIGGER calls_set_updated_at BEFORE UPDATE ON calls
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One recording per call. The file itself lives behind the storage adapter; this
-- row is the index and the consent evidence. Consent is recorded only after the
-- agent confirms the recording may be kept and reviewed.
CREATE TABLE call_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  call_id uuid NOT NULL,
  storage_key text NOT NULL CHECK (length(storage_key) BETWEEN 8 AND 300),
  mime_type text NOT NULL CHECK (mime_type IN (
    'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg',
    'audio/3gpp', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/webm'
  )),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  consent_confirmed_at timestamptz NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (call_id),
  CONSTRAINT recordings_call_tenant FOREIGN KEY (organization_id, call_id)
    REFERENCES calls (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX recordings_org_idx ON call_recordings (organization_id, created_at DESC);

-- Registered Android devices. The token is stored as issued because FCM needs it
-- verbatim; it is never logged and is deleted when the agent signs out.
CREATE TABLE device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('android')),
  token text NOT NULL CHECK (length(token) BETWEEN 16 AND 4096),
  device_label text CHECK (device_label IS NULL OR length(device_label) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, token)
);

CREATE INDEX device_tokens_user_idx ON device_push_tokens (organization_id, user_id);
