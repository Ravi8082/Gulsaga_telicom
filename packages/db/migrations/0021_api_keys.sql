-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 5B: tenant API keys for integrations that act without a browser session.
--
-- Only a SHA-256 hash of the token is stored. The plaintext is returned once at
-- creation and can never be read back, so a database dump does not hand an
-- attacker working credentials. Tokens are 32 random bytes, which is why a plain
-- hash (no password stretching) is enough: there is no low-entropy guess space.
--
-- A key acts as the member who created it, but only inside the scopes recorded
-- here. Route-level scope checks in the API decide which endpoints a key may
-- call; the permissions derived from those scopes only satisfy the service-layer
-- visibility checks (for example, seeing every lead in the workspace).
--
-- Revoking is an UPDATE, never a DELETE: the audit trail should keep the key's
-- identity after it stops working.

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  key_prefix text NOT NULL CHECK (length(key_prefix) BETWEEN 6 AND 12),
  key_hash text NOT NULL UNIQUE CHECK (length(key_hash) = 64),
  scopes text[] NOT NULL CHECK (
    cardinality(scopes) >= 1
    AND scopes <@ ARRAY['leads:read', 'leads:write', 'tasks:read', 'tasks:write', 'reports:read']::text[]
  ),
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  last_used_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX api_keys_org_created_idx ON api_keys (organization_id, created_at DESC);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;

CREATE POLICY api_keys_select ON api_keys FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY api_keys_insert ON api_keys FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY api_keys_update ON api_keys FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON api_keys TO vaani_app;

-- Key lookup happens before the request has an organization context, so this
-- helper runs as the migration owner and returns only the four values the API
-- needs. Inactive members and suspended users lose their keys immediately.
CREATE OR REPLACE FUNCTION auth_resolve_api_key(p_key_hash text)
RETURNS TABLE (key_id uuid, org_id uuid, key_user_id uuid, key_scopes text[])
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT k.id, k.organization_id, k.created_by, k.scopes
  FROM api_keys k
  JOIN organization_members m
    ON m.organization_id = k.organization_id
   AND m.user_id = k.created_by
   AND m.status = 'active'
  JOIN users u ON u.id = k.created_by AND u.status = 'active'
  WHERE k.key_hash = p_key_hash
    AND k.revoked_at IS NULL
    AND k.expires_at > now()
$$;

REVOKE ALL ON FUNCTION auth_resolve_api_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_resolve_api_key(text) TO vaani_app;

-- "Last used" is a coarse signal, so at most one write a minute per key.
CREATE OR REPLACE FUNCTION auth_touch_api_key(p_key_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE api_keys SET last_used_at = now()
  WHERE id = p_key_id
    AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')
$$;

REVOKE ALL ON FUNCTION auth_touch_api_key(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_touch_api_key(uuid) TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
