-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Narrow SECURITY DEFINER helper used by the identity pool to list only the
-- caller's own organizations. Tenant tables stay protected by RLS for vaani_app.

CREATE OR REPLACE FUNCTION auth_list_user_organizations(p_user_id uuid)
RETURNS TABLE (
  id uuid,
  name text,
  slug citext,
  role_key text,
  business_type text,
  team_size text,
  onboarding_progress jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT o.id, o.name, o.slug, r.key, o.business_type, o.team_size, o.onboarding_progress
  FROM organization_members m
  JOIN organizations o ON o.id = m.organization_id
  JOIN roles r ON r.id = m.role_id
  WHERE m.user_id = p_user_id
    AND m.status = 'active'
    AND o.status = 'active'
  ORDER BY m.created_at ASC
$$;

REVOKE ALL ON FUNCTION auth_list_user_organizations(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_list_user_organizations(uuid) TO vaani_auth, vaani_app;
