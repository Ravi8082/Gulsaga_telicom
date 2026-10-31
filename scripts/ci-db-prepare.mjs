// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// CI-only database gate. The GitHub workflow starts postgres:16-alpine as a service container (the
// version docker-compose.yml and every deployment target), and this script proves two things before
// the suites run: the server really is that major version, and the database the RLS suite connects to
// exists. The local embedded cluster stays on PostgreSQL 17.10 — a 17 data directory cannot be opened
// by 16, so the version proof belongs in CI, not on a developer machine.
//
//   node scripts/ci-db-prepare.mjs          # requires CI_PG_MAJOR (e.g. "16") and ADMIN_DATABASE_URL
//
// Refuses to create anything but a database name taken from DEV_DB_TEST_NAME, which must be lowercase
// and end in _test.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // the environment can provide everything instead
}

const expectedMajor = process.env.CI_PG_MAJOR ?? '';
const adminUrl = process.env.ADMIN_DATABASE_URL ?? '';
const testDb = process.env.DEV_DB_TEST_NAME ?? '';

if (!/^\d+$/.test(expectedMajor)) {
  console.error('CI_PG_MAJOR must be the deployment PostgreSQL major version, e.g. 16');
  process.exit(1);
}
if (!adminUrl) {
  console.error('ADMIN_DATABASE_URL is not set');
  process.exit(1);
}
if (!/^[a-z][a-z0-9_]*_test$/.test(testDb)) {
  console.error(`DEV_DB_TEST_NAME must be a lowercase name ending in _test, got "${testDb}"`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: adminUrl });
await client.connect();
try {
  const version = await client.query('SHOW server_version');
  const serverVersion = String(version.rows[0]?.server_version ?? '');
  const major = serverVersion.split('.')[0];
  console.log(`server_version ${serverVersion}`);
  if (major !== expectedMajor) {
    throw new Error(
      `CI expects PostgreSQL ${expectedMajor}.x (the deployment target) but the server answered ${serverVersion}. ` +
        'The migration and RLS gates would prove nothing about the version that ships.',
    );
  }

  const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [testDb]);
  if (existing.rowCount === 0) {
    await client.query(`CREATE DATABASE "${testDb.replaceAll('"', '""')}"`);
    console.log(`created ${testDb}`);
  } else {
    console.log(`${testDb} already exists`);
  }

  const roles = await client.query(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('vaani_app','vaani_auth') ORDER BY rolname",
  );
  console.log(`roles present: ${roles.rows.map((row) => row.rolname).join(', ') || 'none yet'}`);
} finally {
  await client.end();
}
