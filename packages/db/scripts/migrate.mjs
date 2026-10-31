// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Applies ordered SQL migrations as the admin connection. Roles are created by
// migrations, but their passwords are provisioned here for local development.
//
// applyMigrations/provisionRoles are exported so the packages/db RLS
// integration test shares one migration path with the CLI. The CLI only runs
// when this file is executed directly (npm run db:migrate).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
export const migrationsDir = path.join(here, '..', 'migrations');

/**
 * Apply every migration not already recorded in schema_migrations, in filename
 * order, as the connected admin client. Idempotent: a second call is a no-op.
 */
export async function applyMigrations(
  client,
  { dir = migrationsDir, reset = false, log = console.log } = {},
) {
  if (reset) {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
    log('schema public reset');
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const applied = new Set(
    (await client.query('SELECT filename FROM schema_migrations')).rows.map((row) => row.filename),
  );
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      log(`applied ${file}`);
      count += 1;
    } catch (error) {
      await client.query('ROLLBACK');
      console.error(`failed ${file}`);
      throw error;
    }
  }
  log(count === 0 ? 'database already up to date' : `applied ${count} migration(s)`);
  return count;
}

/**
 * Give vaani_app / vaani_auth local login passwords (skipped when NODE_ENV is
 * production). Cluster-wide, so this is safe to re-run against any database.
 */
export async function provisionRoles(client, env = process.env, log = console.log) {
  if (env.NODE_ENV === 'production') return;
  const appPassword = env.DEV_DB_APP_PASSWORD ?? '';
  const authPassword = env.DEV_DB_AUTH_PASSWORD ?? '';
  // Refusing to guess matters: an invented password would be written into the cluster while
  // DATABASE_URL still carried the old one, and the failure would surface as a mysterious
  // "password authentication failed" later on.
  if (appPassword.length < 8 || authPassword.length < 8) {
    throw new Error(
      'DEV_DB_APP_PASSWORD and DEV_DB_AUTH_PASSWORD must be set to at least 8 characters each ' +
        '(they are the login passwords for vaani_app and vaani_auth, and DATABASE_URL / ' +
        'AUTH_DATABASE_URL have to use the same values).',
    );
  }
  for (const [role, password] of [
    ['vaani_app', appPassword],
    ['vaani_auth', authPassword],
  ]) {
    const formatted = await client.query('SELECT format($1::text, $2::text) AS sql', [
      `ALTER ROLE ${role} WITH LOGIN PASSWORD %L`,
      password,
    ]);
    const statement = formatted.rows[0]?.sql;
    if (typeof statement !== 'string') throw new Error(`could not provision ${role}`);
    await client.query(statement);
  }
  log('provisioned local login passwords for vaani_app and vaani_auth');
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(fileURLToPath(import.meta.url)) ===
      fs.realpathSync(path.resolve(process.argv[1]))
    );
  } catch {
    return false;
  }
}

async function runCli() {
  try {
    process.loadEnvFile(path.join(root, '.env'));
  } catch {
    // .env is optional when the environment already provides URLs.
  }

  const adminUrl = process.env.ADMIN_DATABASE_URL;
  if (!adminUrl) {
    console.error('ADMIN_DATABASE_URL is required. Copy .env.example to .env first.');
    process.exit(1);
  }

  const reset = process.argv.includes('--reset');
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await applyMigrations(client, { reset });
    await provisionRoles(client);
  } finally {
    await client.end();
  }
}

if (isDirectCliRun()) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
