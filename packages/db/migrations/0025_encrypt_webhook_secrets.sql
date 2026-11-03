-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 6D: an outbound webhook's signing secret stops being plaintext.
--
-- webhook_endpoints.secret is the HMAC key the API signs `x-vaani-signature` with, and the
-- only credential in the schema the database has to hand back verbatim — every other stored
-- secret (password, session, API key, IP hash) is one-way. The API now stores AES-256-GCM
-- ciphertext in the `v1.<iv>.<tag>.<data>` shape defined by
-- apps/api/src/security/credential-codec.ts.
--
-- Postgres cannot produce that shape: the key lives in the API's environment, not in the
-- database, and the owning workspace is folded into the ciphertext as additional
-- authenticated data so a row copied into another organization refuses to open. So this
-- migration only states the shape a stored value must have; the conversion of rows that
-- already exist belongs to `npm run credentials:encrypt`.
--
-- The constraint is added NOT VALID on purpose. A workspace created before this migration
-- still holds plaintext rows, and validating the table as it stands would fail the
-- migration and take the whole deploy down with it. Once the CLI has converted every row:
--
--   ALTER TABLE webhook_endpoints VALIDATE CONSTRAINT webhook_endpoints_secret_encrypted;
--
-- After that, no role — including vaani_app — can write a plaintext secret.

ALTER TABLE webhook_endpoints
  ADD CONSTRAINT webhook_endpoints_secret_encrypted
  CHECK (secret ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$') NOT VALID;

-- The queue's claim function reads the column it already joined, so a drain that starts
-- before the sweep finishes gets ciphertext and fails that delivery closed rather than
-- signing with a value it never asked for. Nothing here changes its signature.

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
