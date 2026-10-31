-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Database roles. vaani_app is the RLS-enforced tenant role; vaani_auth is the
-- narrow identity/public-form role; vaani_platform is reserved for the Phase 7
-- platform super admin and bypasses RLS by design.
-- Passwords are provisioned outside migrations (dev script, secrets manager, or
-- the Docker Compose init script). Roles are created NOLOGIN here on purpose.

CREATE EXTENSION IF NOT EXISTS citext;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vaani_app') THEN
    CREATE ROLE vaani_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vaani_auth') THEN
    CREATE ROLE vaani_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vaani_platform') THEN
    CREATE ROLE vaani_platform NOLOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO vaani_app, vaani_auth, vaani_platform;

ALTER ROLE vaani_app SET statement_timeout = '15s';
ALTER ROLE vaani_auth SET statement_timeout = '15s';
ALTER ROLE vaani_app SET row_security = on;
ALTER ROLE vaani_auth SET row_security = on;

CREATE FUNCTION app_current_org_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.current_org_id', true), '')::uuid
$$;

CREATE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.current_user_id', true), '')::uuid
$$;

GRANT EXECUTE ON FUNCTION app_current_org_id() TO vaani_app, vaani_auth, vaani_platform;
GRANT EXECUTE ON FUNCTION app_current_user_id() TO vaani_app, vaani_auth, vaani_platform;
