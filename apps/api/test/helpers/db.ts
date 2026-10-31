// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import { findRepoRoot } from '../../src/config/config';

const root = findRepoRoot(process.cwd());

declare global {
  // eslint-disable-next-line no-var
  var vaaniTestDbReady: boolean | undefined;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set — test/setup-env.ts should have provided it`);
  return value;
}

/** Connection strings appear in driver errors; keep them out of the test output. */
function redact(text: string): string {
  return text.replace(/postgres:\/\/[^\s"']+/g, 'postgres://<redacted>');
}

function databaseName(url: string): string {
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`unsafe test database name: ${name}`);
  return name;
}

function runScript(relative: string, args: string[], adminUrl: string): void {
  try {
    execFileSync(process.execPath, [path.join(root, relative), ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ADMIN_DATABASE_URL: adminUrl, NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string };
    throw new Error(
      `${relative} failed: ${redact([failure.message, failure.stdout, failure.stderr].filter(Boolean).join('\n'))}`,
    );
  }
}

/** Creates the isolated test database, then applies every migration and the reference seed. */
export async function prepareDatabase(): Promise<void> {
  if (globalThis.vaaniTestDbReady) return;
  const adminUrl = required('VAANI_TEST_ADMIN_URL');
  const name = databaseName(adminUrl);

  const bootstrap = new pg.Client({ connectionString: required('ADMIN_DATABASE_URL') });
  try {
    await bootstrap.connect();
    const existing = await bootstrap.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (existing.rowCount === 0) {
      await bootstrap.query(`CREATE DATABASE "${name}"`);
    }
  } finally {
    await bootstrap.end();
  }

  runScript('packages/db/scripts/migrate.mjs', ['--reset'], adminUrl);
  runScript('packages/db/scripts/seed.mjs', [], adminUrl);
  globalThis.vaaniTestDbReady = true;
}

export async function adminQuery<T extends pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const client = new pg.Client({ connectionString: required('VAANI_TEST_ADMIN_URL') });
  try {
    await client.connect();
    const result = await client.query<T>(text, params);
    return result.rows;
  } finally {
    await client.end();
  }
}

/** Runs a query as the tenant role with the same GUC contract the API uses. */
export async function tenantQuery<T extends pg.QueryResultRow>(
  orgId: string | null,
  userId: string | null,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = new pg.Client({ connectionString: required('DATABASE_URL') });
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.current_org_id', $1::text, true), set_config('app.current_user_id', $2::text, true)",
      [orgId ?? '', userId ?? ''],
    );
    const result = await client.query<T>(text, params);
    await client.query('ROLLBACK');
    return result.rows;
  } finally {
    await client.end();
  }
}

export async function identityQuery<T extends pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = new pg.Client({ connectionString: required('AUTH_DATABASE_URL') });
  try {
    await client.connect();
    const result = await client.query<T>(text, params);
    return result.rows;
  } finally {
    await client.end();
  }
}
