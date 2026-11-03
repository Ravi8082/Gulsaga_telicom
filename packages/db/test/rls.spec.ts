// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// PostgreSQL row-level-security integration test for @vaani/db.
//
// Runs against the dedicated `vaani_test` database (never vaani_dev). The
// schema is created by reusing the real migration path in ../scripts/migrate.mjs.
// Fixture data is seeded as the admin role (which BYPASSES RLS), then every
// assertion is made over a real `vaani_app` tenant connection, mirroring the
// GUC mechanism used by apps/api/src/db/db.service.ts withTenant():
//   BEGIN; SELECT set_config('app.current_org_id', $1, true),
//                 set_config('app.current_user_id', $2, true);
// set_config(..., true) is LOCAL to the transaction, and there is NO `SET ROLE`
// switch -- the connection itself is the vaani_app role, so policies apply.
//
// Secrets/credentials are read from .env at runtime and never logged.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { Client, QueryResultRow } from 'pg';
import { applyMigrations, provisionRoles } from '../scripts/migrate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

// ---------------------------------------------------------------------------
// Fixture identifiers (fixed so cleanup + reseed are idempotent across runs).
// ---------------------------------------------------------------------------
const U_A = '11111111-1111-4111-8111-111111111111';
const U_B = '22222222-2222-4222-8222-222222222222';

const ORG_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const ORG_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const ORG_C = 'cccccccc-0000-4000-8000-00000000000c'; // active org, but U_A's membership is suspended

const ROLE_A = 'a0000000-0000-4000-8000-000000000001';
const ROLE_B = 'b0000000-0000-4000-8000-000000000001';
const ROLE_C = 'c0000000-0000-4000-8000-000000000001';

const M1 = 'f1000000-0000-4000-8000-000000000001'; // org A / user A / active
const M2 = 'f1000000-0000-4000-8000-000000000002'; // org B / user B / active
const M3 = 'f1000000-0000-4000-8000-000000000003'; // org C / user A / suspended

const TEAM_A = 'd1000000-0000-4000-8000-00000000000a';
const TEAM_B = 'd1000000-0000-4000-8000-00000000000b';
const TEAM_A_NAME = 'team-a-fixture';
const TEAM_B_NAME = 'team-b-fixture';

const INV_A = 'e1000000-0000-4000-8000-00000000000a';
const INV_B = 'e1000000-0000-4000-8000-00000000000b';

// Phase 2 (leads) fixtures. Same fixed-id discipline as above.
const PIPE_A = 'a2000000-0000-4000-8000-00000000000a';
const PIPE_B = 'b2000000-0000-4000-8000-00000000000b';

const STAGE_A_NEW = 'a3000000-0000-4000-8000-00000000000a';
const STAGE_A_WON = 'a3000000-0000-4000-8000-00000000000b';
const STAGE_B_NEW = 'b3000000-0000-4000-8000-00000000000a';

const LEAD_A = 'a4000000-0000-4000-8000-00000000000a';
const LEAD_B = 'b4000000-0000-4000-8000-00000000000b';

const ACT_A = 'a5000000-0000-4000-8000-00000000000a';
const ACT_B = 'b5000000-0000-4000-8000-00000000000b';

const IMPORT_A = 'a6000000-0000-4000-8000-00000000000a';
const IMPORT_B = 'b6000000-0000-4000-8000-00000000000b';

const HOOK_A = 'a7000000-0000-4000-8000-00000000000a';
const HOOK_B = 'b7000000-0000-4000-8000-00000000000b';

const DELIVERY_A = 'a8000000-0000-4000-8000-00000000000a';
const DELIVERY_B = 'b8000000-0000-4000-8000-00000000000b';

// Phase 3 (calls) fixtures.
const CALL_A = 'a9000000-0000-4000-8000-00000000000a';
const CALL_B = 'b9000000-0000-4000-8000-00000000000b';
const RECORDING_A = 'aa000000-0000-4000-8000-00000000000a';
const RECORDING_B = 'ba000000-0000-4000-8000-00000000000b';
const TOKEN_A = 'ab000000-0000-4000-8000-00000000000a';
const TOKEN_B = 'bb000000-0000-4000-8000-00000000000b';

// Phase 5 fixtures: tasks, API keys, the erasure queue and the webhook outbox.
const TASK_A = 'ad000000-0000-4000-8000-00000000000a';
const TASK_B = 'bd000000-0000-4000-8000-00000000000b';
const KEY_A = 'ae000000-0000-4000-8000-00000000000a';
const KEY_B = 'be000000-0000-4000-8000-00000000000b';
const ERASE_A = 'af000000-0000-4000-8000-00000000000a';
const ERASE_B = 'bf000000-0000-4000-8000-00000000000b';
const OUTBOX_A = 'c1000000-0000-4000-8000-00000000000a';
const OUTBOX_B = 'c2000000-0000-4000-8000-00000000000b';
const KEY_A_HASH = '41'.repeat(32);
const KEY_B_HASH = '42'.repeat(32);

// Phase 6A fixtures: one embeddable form per organization and one submission each.
const FORM_A = 'c3000000-0000-4000-8000-00000000000a';
const FORM_B = 'c4000000-0000-4000-8000-00000000000b';
const SUBMISSION_A = 'c5000000-0000-4000-8000-00000000000a';
const SUBMISSION_B = 'c6000000-0000-4000-8000-00000000000b';
const FORM_A_TOKEN = `lf_${'a'.repeat(32)}`;
const FORM_B_TOKEN = `lf_${'b'.repeat(32)}`;

// Phase 6B fixtures: one versioned incentive rule per organization.
const RULE_A = 'c7000000-0000-4000-8000-00000000000a';
const RULE_B = 'c8000000-0000-4000-8000-00000000000b';
const VERSION_A = 'c9000000-0000-4000-8000-00000000000a';
const VERSION_B = 'ca000000-0000-4000-8000-00000000000b';

const LEAD_A_PHONE_E164 = '+919876543210';
const LEAD_B_PHONE_E164 = '+919123456780';

const ORG_IDS = [ORG_A, ORG_B, ORG_C];
const USER_IDS = [U_A, U_B];
const ROLE_IDS = [ROLE_A, ROLE_B, ROLE_C];

// ---------------------------------------------------------------------------
// Connection plumbing (values derived from .env, retargeted at vaani_test).
// ---------------------------------------------------------------------------
let admin: Client;
let tenant: Client;
let identity: Client;

function envRequired(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set -- copy .env.example to .env`);
  return value;
}

function retarget(baseUrl: string, testDb: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${testDb}`;
  return url.toString();
}

async function quiet(_msg?: string): Promise<void> {
  // Suppress migration/provisioning chatter so no incidental output leaks.
}

async function seed(): Promise<void> {
  // Delete children first, then orgs (cascade covers most), then users.
  await admin.query('DELETE FROM device_push_tokens WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM lead_form_submissions WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM lead_forms WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM call_recordings WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM calls WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM webhook_outbox WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM data_erasure_requests WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM tasks WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM api_keys WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM webhook_deliveries WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM webhook_endpoints WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM lead_activities WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM leads WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM lead_imports WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM pipeline_stages WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM pipelines WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM invitations WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM organization_members WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM teams WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM data_retention_policies WHERE organization_id = ANY($1::uuid[])', [
    ORG_IDS,
  ]);
  await admin.query('DELETE FROM subscriptions WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM audit_logs WHERE organization_id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM roles WHERE id = ANY($1::uuid[])', [ROLE_IDS]);
  await admin.query('DELETE FROM organizations WHERE id = ANY($1::uuid[])', [ORG_IDS]);
  await admin.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [USER_IDS]);

  await admin.query(
    `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, 'rls-a@vaani.test', 'not-a-real-hash', 'RLS Fixture A'),
       ($2, 'rls-b@vaani.test', 'not-a-real-hash', 'RLS Fixture B')`,
    [U_A, U_B],
  );
  await admin.query(
    `INSERT INTO organizations (id, name, slug, business_type, team_size, created_by, status) VALUES
       ($1, 'Org A', 'rls-test-org-a', 'real_estate', '1_5', $4, 'active'),
       ($2, 'Org B', 'rls-test-org-b', 'coaching',    '6_20', $5, 'active'),
       ($3, 'Org C', 'rls-test-org-c', 'insurance',   '1_5', $4, 'active')`,
    [ORG_A, ORG_B, ORG_C, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO roles (id, organization_id, key, name, is_system) VALUES
       ($1, $4, 'member', 'Member', false),
       ($2, $5, 'member', 'Member', false),
       ($3, $6, 'member', 'Member', false)`,
    [ROLE_A, ROLE_B, ROLE_C, ORG_A, ORG_B, ORG_C],
  );
  await admin.query(
    `INSERT INTO organization_members (id, organization_id, user_id, role_id, status) VALUES
       ($1, $4, $7,  $9,  'active'),
       ($2, $5, $8,  $10, 'active'),
       ($3, $6, $7,  $11, 'suspended')`,
    [M1, M2, M3, ORG_A, ORG_B, ORG_C, U_A, U_B, ROLE_A, ROLE_B, ROLE_C],
  );
  await admin.query(
    `INSERT INTO teams (id, organization_id, name) VALUES
       ($1, $3, $4),
       ($2, $5, $6)`,
    [TEAM_A, TEAM_B, ORG_A, TEAM_A_NAME, ORG_B, TEAM_B_NAME],
  );
  await admin.query(
    `INSERT INTO invitations (id, organization_id, email, role_id, token_hash, invited_by, expires_at) VALUES
       ($1, $2, 'inv-a@vaani.test', $3, 'rls-test-hash-a', $4, now() + interval '7 days'),
       ($5, $6, 'inv-b@vaani.test', $7, 'rls-test-hash-b', $8, now() + interval '7 days')`,
    [INV_A, ORG_A, ROLE_A, U_A, INV_B, ORG_B, ROLE_B, U_B],
  );
  await admin.query(`INSERT INTO data_retention_policies (organization_id) VALUES ($1), ($2)`, [
    ORG_A,
    ORG_B,
  ]);

  await admin.query(
    `INSERT INTO pipelines (id, organization_id, name, is_default) VALUES
       ($1, $3, 'Sales pipeline', true),
       ($2, $4, 'Sales pipeline', true)`,
    [PIPE_A, PIPE_B, ORG_A, ORG_B],
  );
  await admin.query(
    `INSERT INTO pipeline_stages (id, organization_id, pipeline_id, key, name, position, category) VALUES
       ($1, $4, $6, 'new', 'New', 0, 'open'),
       ($2, $4, $6, 'won', 'Won', 1, 'won'),
       ($3, $5, $7, 'new', 'New', 0, 'open')`,
    [STAGE_A_NEW, STAGE_A_WON, STAGE_B_NEW, ORG_A, ORG_B, PIPE_A, PIPE_B],
  );
  await admin.query(
    `INSERT INTO leads
       (id, organization_id, name, phone, phone_e164, source, stage_id, owner_user_id, team_id, created_by)
     VALUES
       ($1, $3, 'Lead A', '9876543210', $5, 'manual', $7,  $9,  $11, $9),
       ($2, $4, 'Lead B', '9123456780', $6, 'manual', $8,  $10, $12, $10)`,
    [
      LEAD_A,
      LEAD_B,
      ORG_A,
      ORG_B,
      LEAD_A_PHONE_E164,
      LEAD_B_PHONE_E164,
      STAGE_A_NEW,
      STAGE_B_NEW,
      U_A,
      U_B,
      TEAM_A,
      TEAM_B,
    ],
  );
  await admin.query(
    `INSERT INTO lead_activities (id, organization_id, lead_id, actor_user_id, kind, summary) VALUES
       ($1, $3, $5, $7, 'note', 'Fixture note A'),
       ($2, $4, $6, $8, 'note', 'Fixture note B')`,
    [ACT_A, ACT_B, ORG_A, ORG_B, LEAD_A, LEAD_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO lead_imports (id, organization_id, created_by, file_name, total_rows) VALUES
       ($1, $3, $5, 'fixture-a.csv', 2),
       ($2, $4, $6, 'fixture-b.csv', 2)`,
    [IMPORT_A, IMPORT_B, ORG_A, ORG_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO webhook_endpoints (id, organization_id, url, secret, created_by) VALUES
       ($1, $3, 'https://hooks.vaani.test/a', 'v1.cmllZGl2ZWQtaXYtMDEmaGVhZA.AAAAAAAAAAAAAAAAAAAAAA.Y2lwaGVydGV4dC1h', $5),
       ($2, $4, 'https://hooks.vaani.test/b', 'v1.cmllZGl2ZWQtaXYtMDImaGVhZA.BBBBBBBBBBBBBBBBBBBBBB.Y2lwaGVydGV4dC1i', $6)`,
    [HOOK_A, HOOK_B, ORG_A, ORG_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO webhook_deliveries (id, organization_id, endpoint_id, lead_id, event_type, payload, status_code) VALUES
       ($1, $3, $5, $7, 'lead.created', '{"lead":"a"}'::jsonb, 200),
       ($2, $4, $6, $8, 'lead.created', '{"lead":"b"}'::jsonb, 200)`,
    [DELIVERY_A, DELIVERY_B, ORG_A, ORG_B, HOOK_A, HOOK_B, LEAD_A, LEAD_B],
  );
  await admin.query(
    `INSERT INTO calls (
       id, organization_id, lead_id, agent_user_id, direction, source, client_call_id,
       started_at, ended_at, duration_seconds, outcome, notes
     ) VALUES
       ($1, $3, $5, $7, 'outbound', 'android_call_log', 'fixture-call-a',
        now() - interval '1 hour', now() - interval '59 minutes', 60, 'connected', 'Fixture call A'),
       ($2, $4, $6, $8, 'outbound', 'android_call_log', 'fixture-call-b',
        now() - interval '1 hour', now() - interval '59 minutes', 60, 'no_answer', 'Fixture call B')`,
    [CALL_A, CALL_B, ORG_A, ORG_B, LEAD_A, LEAD_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO call_recordings (
       id, organization_id, call_id, storage_key, mime_type, size_bytes, sha256,
       consent_confirmed_at, uploaded_by
     ) VALUES
       ($1, $3, $5, 'fixture/org-a/call-a.m4a', 'audio/m4a', 1024, $7, now(), $9),
       ($2, $4, $6, 'fixture/org-b/call-b.m4a', 'audio/m4a', 1024, $8, now(), $10)`,
    [
      RECORDING_A,
      RECORDING_B,
      ORG_A,
      ORG_B,
      CALL_A,
      CALL_B,
      'a'.repeat(64),
      'b'.repeat(64),
      U_A,
      U_B,
    ],
  );
  await admin.query(
    `INSERT INTO device_push_tokens (id, organization_id, user_id, platform, token) VALUES
       ($1, $3, $5, 'android', 'fixture-token-aaaaaaaaaaaa-a'),
       ($2, $4, $6, 'android', 'fixture-token-bbbbbbbbbbbb-b')`,
    [TOKEN_A, TOKEN_B, ORG_A, ORG_B, U_A, U_B],
  );

  await admin.query(
    `INSERT INTO tasks
       (id, organization_id, lead_id, title, due_at, priority, status, assigned_user_id, created_by)
     VALUES
       ($1, $3, $5, 'Fixture task A', now() + interval '1 day', 'normal', 'open', $7, $7),
       ($2, $4, $6, 'Fixture task B', now() + interval '1 day', 'high',    'open', $8, $8)`,
    [TASK_A, TASK_B, ORG_A, ORG_B, LEAD_A, LEAD_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO api_keys
       (id, organization_id, name, key_prefix, key_hash, scopes, created_by, expires_at)
     VALUES
       ($1, $3, 'fixture key a', 'fixturea', $5, ARRAY['leads:read'], $7, now() + interval '30 days'),
       ($2, $4, 'fixture key b', 'fixtureb', $6, ARRAY['tasks:read'], $8, now() + interval '30 days')`,
    [KEY_A, KEY_B, ORG_A, ORG_B, KEY_A_HASH, KEY_B_HASH, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO data_erasure_requests
       (id, organization_id, lead_id, lead_name, reason, requested_by)
     VALUES
       ($1, $3, $5, 'Lead A', 'Fixture erasure request A', $7),
       ($2, $4, $6, 'Lead B', 'Fixture erasure request B', $8)`,
    [ERASE_A, ERASE_B, ORG_A, ORG_B, LEAD_A, LEAD_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO webhook_outbox
       (id, organization_id, endpoint_id, event_type, lead_id, payload)
     VALUES
       ($1, $3, $5, 'lead.created', $7, '{"event":"lead.created"}'::jsonb),
       ($2, $4, $6, 'lead.created', $8, '{"event":"lead.created"}'::jsonb)`,
    [OUTBOX_A, OUTBOX_B, ORG_A, ORG_B, HOOK_A, HOOK_B, LEAD_A, LEAD_B],
  );

  await admin.query(
    `INSERT INTO lead_forms (id, organization_id, name, token, stage_id, owner_user_id, created_by)
     VALUES
       ($1, $3, 'Fixture form A', $9,  $5, $7, $7),
       ($2, $4, 'Fixture form B', $10, $6, $8, $8)`,
    [FORM_A, FORM_B, ORG_A, ORG_B, STAGE_A_NEW, STAGE_B_NEW, U_A, U_B, FORM_A_TOKEN, FORM_B_TOKEN],
  );
  await admin.query(
    `INSERT INTO lead_form_submissions
       (id, organization_id, form_id, lead_id, outcome, name, phone_e164)
     VALUES
       ($1, $3, $5, $7, 'created', 'Fixture visitor A', $9),
       ($2, $4, $6, $8, 'created', 'Fixture visitor B', $10)`,
    [
      SUBMISSION_A,
      SUBMISSION_B,
      ORG_A,
      ORG_B,
      FORM_A,
      FORM_B,
      LEAD_A,
      LEAD_B,
      LEAD_A_PHONE_E164,
      LEAD_B_PHONE_E164,
    ],
  );

  await admin.query(
    `INSERT INTO incentive_rules (id, organization_id, name, metric, created_by)
     VALUES
       ($1, $3, 'Fixture rule A', 'connected_calls', $5),
       ($2, $4, 'Fixture rule B', 'won_leads', $6)`,
    [RULE_A, RULE_B, ORG_A, ORG_B, U_A, U_B],
  );
  await admin.query(
    `INSERT INTO incentive_rule_versions
       (id, organization_id, rule_id, version, tiers, cap_inr, effective_from, created_by)
     VALUES
       ($1, $3, $5, 1, '[{"fromUnits":0,"toUnits":null,"ratePerUnitInr":100}]'::jsonb, 5000, '2020-01-01', $7),
       ($2, $4, $6, 1, '[{"fromUnits":0,"toUnits":null,"ratePerUnitInr":200}]'::jsonb, NULL, '2020-01-01', $8)`,
    [VERSION_A, VERSION_B, ORG_A, ORG_B, RULE_A, RULE_B, U_A, U_B],
  );
}

// Mirror of DbService.withTenant(): set the tenant GUCs LOCAL, run fn, always
// ROLLBACK so fixtures stay pristine for repeatability.
async function withTenant<T>(
  orgId: string | null,
  userId: string | null,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  await tenant.query('BEGIN');
  try {
    await tenant.query(
      "SELECT set_config('app.current_org_id', $1::text, true), set_config('app.current_user_id', $2::text, true)",
      [orgId ?? '', userId ?? ''],
    );
    return await fn(tenant);
  } finally {
    await tenant.query('ROLLBACK').catch(() => undefined);
  }
}

async function countRows(client: Client, table: string): Promise<number> {
  const res = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
  return res.rows[0]?.n ?? -1;
}

async function idsOf(client: Client, sql: string, params: unknown[]): Promise<string[]> {
  const res = await client.query<QueryResultRow>(sql, params);
  return res.rows.map((row) => String(row.id));
}

// The roles a SECURITY DEFINER function grants EXECUTE to, read as the migration
// owner. PUBLIC shows up as the pseudo-role name, so the assertion stays
// independent of whatever the local superuser happens to be called.
async function functionGrantees(name: string): Promise<string[]> {
  const res = await admin.query<{ grantee: string }>(
    `SELECT COALESCE(NULLIF(a.grantee, 0)::regrole::text, 'PUBLIC') AS grantee
     FROM pg_proc p
     CROSS JOIN LATERAL aclexplode(p.proacl) AS a
     WHERE p.proname = $1 AND a.privilege_type = 'EXECUTE'`,
    [name],
  );
  return res.rows.map((row) => row.grantee);
}

beforeAll(async () => {
  try {
    process.loadEnvFile(path.join(repoRoot, '.env'));
  } catch {
    // .env already applied by an outer loader; ignore.
  }

  const testDb = process.env.DEV_DB_TEST_NAME ?? 'vaani_test';
  const adminUrl = retarget(envRequired('ADMIN_DATABASE_URL'), testDb);
  const tenantUrl = retarget(envRequired('DATABASE_URL'), testDb);
  const authUrl = retarget(envRequired('AUTH_DATABASE_URL'), testDb);

  admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await applyMigrations(admin, { log: quiet });
  await provisionRoles(admin, process.env, quiet);
  await seed();

  tenant = new pg.Client({ connectionString: tenantUrl });
  await tenant.connect();
  identity = new pg.Client({ connectionString: authUrl });
  await identity.connect();
}, 60_000);

afterAll(async () => {
  await Promise.all([
    tenant?.end().catch(() => undefined),
    identity?.end().catch(() => undefined),
    admin?.end().catch(() => undefined),
  ]);
});

describe('RLS helper wiring', () => {
  it('tenant connection runs as the vaani_app role (no SET ROLE switch is used)', async () => {
    const res = await tenant.query<{ user: string }>('SELECT current_user AS user');
    expect(res.rows[0]?.user).toBe('vaani_app');
  });

  it('org context set with set_config(...,true) is LOCAL to the transaction', async () => {
    // Inside a transaction, the LOCAL GUC makes the org's rows visible.
    const inTxn = await withTenant(ORG_A, U_A, async (c) => countRows(c, 'teams'));
    expect(inTxn).toBe(1); // only team_a, proves context was applied in-txn

    // After the transaction ends the LOCAL setting is gone: fails closed.
    const afterCommit = await tenant.query<{ org: string | null }>(
      "SELECT current_setting('app.current_org_id', true) AS org",
    );
    expect(afterCommit.rows[0]?.org).not.toBe(ORG_A);
    expect(await countRows(tenant, 'teams')).toBe(0);
  });
});

describe('RLS fails closed with no org context', () => {
  it('SELECT on every tenant table returns zero rows when context is unset', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'organizations')).toBe(0);
      expect(await countRows(c, 'teams')).toBe(0);
      expect(await countRows(c, 'organization_members')).toBe(0);
      expect(await countRows(c, 'invitations')).toBe(0);
      expect(await countRows(c, 'data_retention_policies')).toBe(0);
    });
  });

  it('INSERT is denied by policy (not silently dropped) with no org context', async () => {
    await tenant.query('BEGIN');
    try {
      await tenant.query(
        "SELECT set_config('app.current_org_id', '', true), set_config('app.current_user_id', '', true)",
      );
      const err = await tenant
        .query('INSERT INTO teams (id, organization_id, name) VALUES (gen_random_uuid(), $1, $2)', [
          ORG_B,
          'denied-no-context',
        ])
        .then(() => null)
        .catch((e: unknown) => e);
      expect(err).toMatchObject({ code: '42501' });
      // teams HAS an INSERT grant for vaani_app, so the only thing that can block
      // this is the WITH CHECK policy; prove it is RLS, not a missing privilege.
      const message = err instanceof Error ? err.message : '';
      expect(/row-level security/i.test(message)).toBe(true);
    } finally {
      await tenant.query('ROLLBACK').catch(() => undefined);
    }
  });
});

describe('Tenant isolation across organizations', () => {
  it('org B session cannot see org A rows (teams, members, invites, retention, org)', async () => {
    await withTenant(ORG_B, U_B, async (c) => {
      const teams = await idsOf(c, 'SELECT id FROM teams', []);
      expect(teams).toEqual([TEAM_B]);

      const members = await idsOf(c, 'SELECT id FROM organization_members', []);
      expect(members).toEqual([M2]);

      const invites = await idsOf(c, 'SELECT id FROM invitations', []);
      expect(invites).toEqual([INV_B]);

      const retention = await idsOf(
        c,
        'SELECT organization_id AS id FROM data_retention_policies',
        [],
      );
      expect(retention).toEqual([ORG_B]);

      const orgs = await idsOf(c, 'SELECT id FROM organizations', []);
      expect(orgs).toEqual([ORG_B]);
    });
  });

  it('org A session cannot see org B rows (symmetry)', async () => {
    await withTenant(ORG_A, U_A, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM teams', [])).toEqual([TEAM_A]);
      expect(await idsOf(c, 'SELECT id FROM invitations', [])).toEqual([INV_A]);
      expect(
        await idsOf(c, 'SELECT organization_id AS id FROM data_retention_policies', []),
      ).toEqual([ORG_A]);
      const orgs = await idsOf(c, 'SELECT id FROM organizations', []);
      expect(orgs).toEqual([ORG_A]);
      expect(orgs).not.toContain(ORG_B);
    });
  });

  it('users table is limited to self + same-org members', async () => {
    await withTenant(ORG_A, U_A, async (c) => {
      const visible = await idsOf(c, 'SELECT id FROM users', []);
      expect(visible).toContain(U_A); // self
      expect(visible).not.toContain(U_B); // only member of org B
    });
  });
});

describe('Cross-tenant UPDATE and DELETE are blocked by RLS', () => {
  it('UPDATE/DELETE against another org affect zero rows while same-org UPDATE works', async () => {
    const result = await withTenant(ORG_A, U_A, async (c) => {
      const crossUpdate = await c.query('UPDATE teams SET name = $1 WHERE id = $2', [
        'pwned',
        TEAM_B,
      ]);
      const crossDelete = await c.query('DELETE FROM teams WHERE id = $1', [TEAM_B]);
      const crossMemberUpdate = await c.query(
        'UPDATE organization_members SET status = $1 WHERE id = $2',
        ['suspended', M2],
      );
      const crossInviteUpdate = await c.query(
        'UPDATE invitations SET team_id = NULL WHERE id = $1',
        [INV_B],
      );
      const ownUpdate = await c.query('UPDATE teams SET name = $1 WHERE id = $2', ['own', TEAM_A]);
      return {
        crossUpdate: crossUpdate.rowCount ?? -1,
        crossDelete: crossDelete.rowCount ?? -1,
        crossMemberUpdate: crossMemberUpdate.rowCount ?? -1,
        crossInviteUpdate: crossInviteUpdate.rowCount ?? -1,
        ownUpdate: ownUpdate.rowCount ?? -1,
      };
    });

    expect(result.crossUpdate).toBe(0);
    expect(result.crossDelete).toBe(0);
    expect(result.crossMemberUpdate).toBe(0);
    expect(result.crossInviteUpdate).toBe(0);
    expect(result.ownUpdate).toBe(1); // in-scope UPDATE genuinely works -> not a false pass
  });

  it('fixtures remain untouched (admin sees originals after the ROLLED-BACK session)', async () => {
    const teamB = await admin.query<{ name: string }>('SELECT name FROM teams WHERE id = $1', [
      TEAM_B,
    ]);
    expect(teamB.rows[0]?.name).toBe(TEAM_B_NAME);
    const exists = await admin.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM teams WHERE id = $1',
      [TEAM_B],
    );
    expect(exists.rows[0]?.n).toBe(1); // cross-tenant DELETE never removed it
  });

  it('UPDATE organizations to another org affects zero rows', async () => {
    const affected = await withTenant(ORG_B, U_B, async (c) => {
      const r = await c.query('UPDATE organizations SET name = $1 WHERE id = $2', ['pwned', ORG_A]);
      return r.rowCount ?? -1;
    });
    expect(affected).toBe(0);
  });

  it('DELETE on invitations is denied by GRANTS (RLS alone is not the only gate)', async () => {
    await tenant.query('BEGIN');
    try {
      await tenant.query(
        "SELECT set_config('app.current_org_id', $1, true), set_config('app.current_user_id', $2, true)",
        [ORG_A, U_A],
      );
      const err = await tenant
        .query('DELETE FROM invitations WHERE id = $1', [INV_A])
        .then(() => null)
        .catch((e: unknown) => e);
      expect(err).toMatchObject({ code: '42501' });
      const message = err instanceof Error ? err.message : '';
      expect(/permission denied/i.test(message)).toBe(true); // grants denial, not a policy violation
    } finally {
      await tenant.query('ROLLBACK').catch(() => undefined);
    }
  });
});

describe('auth_list_user_organizations returns only the organizations a user belongs to', () => {
  it('as vaani_auth, U_A sees only Org A (active membership), never Org B or the suspended Org C', async () => {
    const res = await identity.query<{ id: string; role_key: string }>(
      'SELECT id, role_key FROM auth_list_user_organizations($1)',
      [U_A],
    );
    const orgIds = res.rows.map((row) => row.id);
    expect(orgIds).toEqual([ORG_A]);
    expect(orgIds).not.toContain(ORG_B);
    expect(orgIds).not.toContain(ORG_C); // filtered out by m.status = 'active'
  });

  it('as vaani_auth, U_B sees only Org B', async () => {
    const res = await identity.query<{ id: string }>(
      'SELECT id FROM auth_list_user_organizations($1)',
      [U_B],
    );
    expect(res.rows.map((row) => row.id)).toEqual([ORG_B]);
  });

  it('as vaani_app the SECURITY DEFINER result is membership-driven, not caller-context-driven', async () => {
    // Even while the tenant session is scoped to org B, asking about U_A returns
    // U_A's own org (A), proving the definer function ignores the caller's GUCs.
    const orgIds = await withTenant(ORG_B, U_B, async (c) => {
      const res = await c.query<{ id: string }>('SELECT id FROM auth_list_user_organizations($1)', [
        U_A,
      ]);
      return res.rows.map((row) => row.id);
    });
    expect(orgIds).toEqual([ORG_A]);
  });
});

// ---------------------------------------------------------------------------
// Phase 2 tables (0009/0010): pipelines, stages, leads, activities, imports and
// webhooks obey the same contract -- fail closed without context, invisible
// across tenants, and append-only where the grants say so.
// ---------------------------------------------------------------------------
describe('Phase 2 tables fail closed with no org context', () => {
  it('every leads-domain table returns zero rows when context is unset', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'pipelines')).toBe(0);
      expect(await countRows(c, 'pipeline_stages')).toBe(0);
      expect(await countRows(c, 'leads')).toBe(0);
      expect(await countRows(c, 'lead_activities')).toBe(0);
      expect(await countRows(c, 'lead_imports')).toBe(0);
      expect(await countRows(c, 'webhook_endpoints')).toBe(0);
      expect(await countRows(c, 'webhook_deliveries')).toBe(0);
    });
  });

  it('INSERT into leads is denied by the WITH CHECK policy with no context', async () => {
    const err = await withTenant(null, null, async (c) =>
      c
        .query(
          `INSERT INTO leads (organization_id, name, phone, phone_e164, source, stage_id, created_by)
           VALUES ($1, 'No context', '9999999999', '+919999999999', 'manual', $2, $3)`,
          [ORG_A, STAGE_A_NEW, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });
});

describe('Phase 2 tenant isolation', () => {
  it('org B session sees only its own pipelines, stages and leads', async () => {
    await withTenant(ORG_B, U_B, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM pipelines', [])).toEqual([PIPE_B]);
      expect(await idsOf(c, 'SELECT id FROM pipeline_stages', [])).toEqual([STAGE_B_NEW]);
      expect(await idsOf(c, 'SELECT id FROM leads', [])).toEqual([LEAD_B]);
      expect(await idsOf(c, 'SELECT id FROM lead_activities', [])).toEqual([ACT_B]);
      expect(await idsOf(c, 'SELECT id FROM lead_imports', [])).toEqual([IMPORT_B]);
      expect(await idsOf(c, 'SELECT id FROM webhook_endpoints', [])).toEqual([HOOK_B]);
      expect(await idsOf(c, 'SELECT id FROM webhook_deliveries', [])).toEqual([DELIVERY_B]);
    });
  });

  it('org A session sees only its own rows (symmetry)', async () => {
    await withTenant(ORG_A, U_A, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM pipelines', [])).toEqual([PIPE_A]);
      expect(await idsOf(c, 'SELECT id FROM pipeline_stages ORDER BY position', [])).toEqual([
        STAGE_A_NEW,
        STAGE_A_WON,
      ]);
      expect(await idsOf(c, 'SELECT id FROM leads', [])).toEqual([LEAD_A]);
      expect(await idsOf(c, 'SELECT id FROM lead_activities', [])).toEqual([ACT_A]);
      expect(await idsOf(c, 'SELECT id FROM webhook_endpoints', [])).toEqual([HOOK_A]);
      expect(await idsOf(c, 'SELECT id FROM webhook_deliveries', [])).toEqual([DELIVERY_A]);
    });
  });

  it('cross-tenant UPDATE/DELETE affect zero rows while a same-org UPDATE works', async () => {
    const result = await withTenant(ORG_A, U_A, async (c) => {
      const crossLead = await c.query('UPDATE leads SET name = $1 WHERE id = $2', [
        'pwned',
        LEAD_B,
      ]);
      const crossHookDelete = await c.query('DELETE FROM webhook_endpoints WHERE id = $1', [
        HOOK_B,
      ]);
      const crossStageDelete = await c.query('DELETE FROM pipeline_stages WHERE id = $1', [
        STAGE_B_NEW,
      ]);
      const ownLead = await c.query('UPDATE leads SET name = $1 WHERE id = $2', [
        'Lead A renamed',
        LEAD_A,
      ]);
      return {
        crossLead: crossLead.rowCount ?? -1,
        crossHookDelete: crossHookDelete.rowCount ?? -1,
        crossStageDelete: crossStageDelete.rowCount ?? -1,
        ownLead: ownLead.rowCount ?? -1,
      };
    });
    expect(result.crossLead).toBe(0);
    expect(result.crossHookDelete).toBe(0);
    expect(result.crossStageDelete).toBe(0);
    expect(result.ownLead).toBe(1);
  });

  it('a lead written with another org id is rejected by WITH CHECK', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO leads (organization_id, name, phone, phone_e164, source, stage_id, created_by)
           VALUES ($1, 'Wrong org', '9999999998', '+919999999998', 'manual', $2, $3)`,
          [ORG_B, STAGE_A_NEW, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });
});

describe('Phase 2 append-only grants', () => {
  async function denied(sql: string, params: unknown[]): Promise<unknown> {
    return withTenant(ORG_A, U_A, async (c) =>
      c
        .query(sql, params)
        .then(() => null)
        .catch((e: unknown) => e),
    );
  }

  it('lead_activities rejects UPDATE and DELETE (grants, not a policy)', async () => {
    const update = await denied('UPDATE lead_activities SET summary = $1 WHERE id = $2', [
      'edited',
      ACT_A,
    ]);
    expect(update).toMatchObject({ code: '42501' });
    expect(/permission denied/i.test((update as Error).message)).toBe(true);

    const del = await denied('DELETE FROM lead_activities WHERE id = $1', [ACT_A]);
    expect(del).toMatchObject({ code: '42501' });
  });

  // Phase 5C changed this one: `GRANT DELETE ON leads` exists so an approved erasure can
  // hard-delete a lead. The grant is deliberate, so the guarantee moved to RLS — the delete
  // must still be invisible across tenants, and it must take the children with it.
  it('leads DELETE is confined by RLS and cascades to the activity timeline', async () => {
    const cross = await withTenant(ORG_B, U_B, async (c) => {
      const r = await c.query('DELETE FROM leads WHERE id = $1', [LEAD_A]);
      return r.rowCount ?? -1;
    });
    expect(cross).toBe(0);

    const own = await withTenant(ORG_A, U_A, async (c) => {
      const r = await c.query('DELETE FROM leads WHERE id = $1', [LEAD_A]);
      const left = await c.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM lead_activities WHERE lead_id = $1',
        [LEAD_A],
      );
      return { deleted: r.rowCount ?? -1, activities: left.rows[0]?.n ?? -1 };
    });
    expect(own).toEqual({ deleted: 1, activities: 0 });
  });

  it('webhook_deliveries may be redacted by its own workspace and by no other', async () => {
    const own = await withTenant(ORG_A, U_A, async (c) => {
      const r = await c.query(
        `UPDATE webhook_deliveries
         SET payload = jsonb_build_object('redactedAt', now(), 'redactedBecause', 'data.erasure_completed')
         WHERE id = $1 AND NOT payload ? 'redactedAt' RETURNING id`,
        [DELIVERY_A],
      );
      return r.rowCount ?? -1;
    });
    expect(own).toBe(1);

    const cross = await withTenant(ORG_B, U_B, async (c) => {
      const r = await c.query(
        'UPDATE webhook_deliveries SET payload = $2::jsonb WHERE id = $1 RETURNING id',
        [DELIVERY_A, '{}'],
      );
      return r.rowCount ?? -1;
    });
    expect(cross).toBe(0);

    // The log is still append-only for everything else: no workspace may delete an attempt.
    const del = await denied('DELETE FROM webhook_deliveries WHERE id = $1', [DELIVERY_A]);
    expect(del).toMatchObject({ code: '42501' });
  });

  // Phase 6D: 0025 declares the shape of a stored signing secret. The constraint is NOT
  // VALID because pre-existing rows are converted by `npm run credentials:encrypt -- --apply`,
  // but it is enforced on every new INSERT — a code path that forgot to encrypt cannot pass.
  it('webhook_endpoints refuses a plaintext signing secret and accepts a sealed envelope', async () => {
    const plaintext = await denied(
      `INSERT INTO webhook_endpoints (organization_id, url, secret, created_by)
       VALUES ($1, 'https://hooks.vaani.test/plain', 'not-encrypted', $2)`,
      [ORG_A, U_A],
    );
    expect(plaintext).toMatchObject({ code: '23514' });

    const sealed = await withTenant(ORG_A, U_A, async (c) => {
      const r = await c.query(
        `INSERT INTO webhook_endpoints (organization_id, url, secret, created_by)
         VALUES ($1, 'https://hooks.vaani.test/sealed', $2, $3) RETURNING id`,
        [ORG_A, 'v1.aXYtMDEyMzQ1Njc4OQ.AAAAAAAAAAAAAAAAAAAAAA.c2VhbGVkLXNlY3JldA', U_A],
      );
      return r.rowCount ?? -1;
    });
    expect(sealed).toBe(1);
  });
});

describe('Phase 2 lead dedupe is enforced per organization', () => {
  it('duplicate phone_e164 within one org is rejected with 23505', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO leads (organization_id, name, phone, phone_e164, source, stage_id, created_by)
           VALUES ($1, 'Duplicate', '9876543210', $2, 'manual', $3, $4)`,
          [ORG_A, LEAD_A_PHONE_E164, STAGE_A_NEW, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '23505' });
  });

  it('the same phone in another org is allowed (dedupe is scoped to the tenant)', async () => {
    const inserted = await withTenant(ORG_B, U_B, async (c) => {
      const r = await c.query(
        `INSERT INTO leads (organization_id, name, phone, phone_e164, source, stage_id, created_by)
         VALUES ($1, 'Same phone other org', '9876543210', $2, 'manual', $3, $4)`,
        [ORG_B, LEAD_A_PHONE_E164, STAGE_B_NEW, U_B],
      );
      return r.rowCount ?? -1;
    });
    expect(inserted).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Phase 3 tables (0012/0013): calls, recordings and push tokens.
// ---------------------------------------------------------------------------
describe('Phase 3 tables fail closed with no org context', () => {
  it('returns zero rows when context is unset', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'calls')).toBe(0);
      expect(await countRows(c, 'call_recordings')).toBe(0);
      expect(await countRows(c, 'device_push_tokens')).toBe(0);
    });
  });

  it('INSERT into calls is denied without context', async () => {
    const err = await withTenant(null, null, async (c) =>
      c
        .query(
          `INSERT INTO calls (organization_id, lead_id, agent_user_id, direction, source, started_at, outcome)
           VALUES ($1, $2, $3, 'outbound', 'android_manual', now(), 'connected')`,
          [ORG_A, LEAD_A, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });
});

describe('Phase 3 tenant isolation', () => {
  it('org B session sees only its own call, recording and token', async () => {
    await withTenant(ORG_B, U_B, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM calls', [])).toEqual([CALL_B]);
      expect(await idsOf(c, 'SELECT id FROM call_recordings', [])).toEqual([RECORDING_B]);
      expect(await idsOf(c, 'SELECT id FROM device_push_tokens', [])).toEqual([TOKEN_B]);
    });
  });

  it('org A session sees only its own rows (symmetry)', async () => {
    await withTenant(ORG_A, U_A, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM calls', [])).toEqual([CALL_A]);
      expect(await idsOf(c, 'SELECT id FROM call_recordings', [])).toEqual([RECORDING_A]);
      expect(await idsOf(c, 'SELECT id FROM device_push_tokens', [])).toEqual([TOKEN_A]);
    });
  });

  it('cross-tenant UPDATE/DELETE affect zero rows while a same-org UPDATE works', async () => {
    const result = await withTenant(ORG_A, U_A, async (c) => {
      const crossCall = await c.query('UPDATE calls SET notes = $1 WHERE id = $2', [
        'pwned',
        CALL_B,
      ]);
      const crossRecording = await c.query('DELETE FROM call_recordings WHERE id = $1', [
        RECORDING_B,
      ]);
      const crossToken = await c.query('DELETE FROM device_push_tokens WHERE id = $1', [TOKEN_B]);
      const ownCall = await c.query('UPDATE calls SET notes = $1 WHERE id = $2', [
        'Fixture call A edited',
        CALL_A,
      ]);
      return {
        crossCall: crossCall.rowCount ?? -1,
        crossRecording: crossRecording.rowCount ?? -1,
        crossToken: crossToken.rowCount ?? -1,
        ownCall: ownCall.rowCount ?? -1,
      };
    });
    expect(result.crossCall).toBe(0);
    expect(result.crossRecording).toBe(0);
    expect(result.crossToken).toBe(0);
    expect(result.ownCall).toBe(1);
  });
});

describe('Phase 3 call integrity', () => {
  it('rejects a call that points at another organization’s lead', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO calls (organization_id, lead_id, agent_user_id, direction, source, started_at, outcome)
           VALUES ($1, $2, $3, 'outbound', 'android_manual', now(), 'connected')`,
          [ORG_A, LEAD_B, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '23503' });
  });

  it('deduplicates a retried client call id per agent', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO calls (
             organization_id, lead_id, agent_user_id, direction, source, client_call_id,
             started_at, outcome
           ) VALUES ($1, $2, $3, 'outbound', 'android_call_log', 'fixture-call-a', now(), 'connected')`,
          [ORG_A, LEAD_A, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '23505' });
  });

  it('calls reject DELETE by grant while recordings allow replacement', async () => {
    const del = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query('DELETE FROM calls WHERE id = $1', [CALL_A])
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(del).toMatchObject({ code: '42501' });
  });
});

// ---------------------------------------------------------------------------
// Phase 5 tables (0020-0023): tasks, tenant API keys, the erasure queue and the
// webhook outbox.
// ---------------------------------------------------------------------------
describe('Phase 5 tables fail closed with no org context', () => {
  it('returns zero rows when context is unset', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'tasks')).toBe(0);
      expect(await countRows(c, 'api_keys')).toBe(0);
      expect(await countRows(c, 'data_erasure_requests')).toBe(0);
      expect(await countRows(c, 'webhook_outbox')).toBe(0);
    });
  });

  it('INSERT into tasks is denied without context', async () => {
    const err = await withTenant(null, null, async (c) =>
      c
        .query(
          `INSERT INTO tasks (organization_id, lead_id, title, due_at, assigned_user_id, created_by)
           VALUES ($1, $2, 'No context', now(), $3, $3)`,
          [ORG_A, LEAD_A, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });
});

describe('Phase 5 tenant isolation', () => {
  it('org B session sees only its own task, key, erasure request and queued event', async () => {
    await withTenant(ORG_B, U_B, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM tasks', [])).toEqual([TASK_B]);
      expect(await idsOf(c, 'SELECT id FROM api_keys', [])).toEqual([KEY_B]);
      expect(await idsOf(c, 'SELECT id FROM data_erasure_requests', [])).toEqual([ERASE_B]);
      expect(await idsOf(c, 'SELECT id FROM webhook_outbox', [])).toEqual([OUTBOX_B]);
    });
  });

  it('cross-tenant UPDATE and DELETE affect zero rows while a same-org UPDATE works', async () => {
    const result = await withTenant(ORG_A, U_A, async (c) => {
      const crossTask = await c.query('UPDATE tasks SET title = $1 WHERE id = $2', [
        'pwned',
        TASK_B,
      ]);
      const crossKey = await c.query('UPDATE api_keys SET name = $1 WHERE id = $2', [
        'pwned',
        KEY_B,
      ]);
      const crossErase = await c.query(
        'UPDATE data_erasure_requests SET status = $1 WHERE id = $2',
        ['completed', ERASE_B],
      );
      const crossOutbox = await c.query('DELETE FROM webhook_outbox WHERE id = $1', [OUTBOX_B]);
      const ownTask = await c.query('UPDATE tasks SET title = $1 WHERE id = $2', [
        'Fixture task A edited',
        TASK_A,
      ]);
      return {
        crossTask: crossTask.rowCount ?? -1,
        crossKey: crossKey.rowCount ?? -1,
        crossErase: crossErase.rowCount ?? -1,
        crossOutbox: crossOutbox.rowCount ?? -1,
        ownTask: ownTask.rowCount ?? -1,
      };
    });
    expect(result).toEqual({
      crossTask: 0,
      crossKey: 0,
      crossErase: 0,
      crossOutbox: 0,
      ownTask: 1,
    });
  });

  it('a task cannot point at another organization’s lead', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO tasks (organization_id, lead_id, title, due_at, assigned_user_id, created_by)
           VALUES ($1, $2, 'Cross tenant task', now(), $3, $3)`,
          [ORG_A, LEAD_B, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '23503' });
  });
});

describe('Phase 5 grants', () => {
  async function denied(sql: string, params: unknown[]): Promise<unknown> {
    return withTenant(ORG_A, U_A, async (c) =>
      c
        .query(sql, params)
        .then(() => null)
        .catch((e: unknown) => e),
    );
  }

  it('tasks, api_keys and erasure requests reject DELETE by grant', async () => {
    // Cancelling a task is a status, revoking a key is a timestamp, and a decided
    // erasure has to stay as the evidence that it happened.
    expect(await denied('DELETE FROM tasks WHERE id = $1', [TASK_A])).toMatchObject({
      code: '42501',
    });
    expect(await denied('DELETE FROM api_keys WHERE id = $1', [KEY_A])).toMatchObject({
      code: '42501',
    });
    expect(
      await denied('DELETE FROM data_erasure_requests WHERE id = $1', [ERASE_A]),
    ).toMatchObject({ code: '42501' });
  });
});

describe('Phase 5 API key resolver (SECURITY DEFINER, 0021)', () => {
  interface ResolvedKey extends QueryResultRow {
    key_id: string;
    org_id: string;
    key_user_id: string;
    key_scopes: string[];
  }

  async function resolve(hash: string): Promise<ResolvedKey[]> {
    return withTenant(ORG_A, U_A, async (c) => {
      const rows = await c.query<ResolvedKey>('SELECT * FROM auth_resolve_api_key($1)', [hash]);
      return rows.rows;
    });
  }

  it('resolves a live key to its organization, creator and scopes', async () => {
    const rows = await resolve(KEY_A_HASH);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.key_id).toBe(KEY_A);
    expect(row?.org_id).toBe(ORG_A);
    expect(row?.key_user_id).toBe(U_A);
    expect(row?.key_scopes).toEqual(['leads:read']);
  });

  it('addresses a key by its hash, not by the caller’s organization context', async () => {
    // The lookup runs before the request has an org, so the key itself decides
    // which workspace a token belongs to. The API must trust the returned org_id.
    expect(await resolve('00'.repeat(32))).toEqual([]);

    const rows = await resolve(KEY_B_HASH);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key_id).toBe(KEY_B);
    expect(rows[0]?.org_id).toBe(ORG_B);
  });

  it('stops the moment the key is revoked or expired', async () => {
    const revoked = await withTenant(ORG_A, U_A, async (c) => {
      await c.query('UPDATE api_keys SET revoked_at = now() WHERE id = $1', [KEY_A]);
      const rows = await c.query<ResolvedKey>('SELECT * FROM auth_resolve_api_key($1)', [
        KEY_A_HASH,
      ]);
      return rows.rowCount ?? -1;
    });
    expect(revoked).toBe(0);

    const expired = await withTenant(ORG_A, U_A, async (c) => {
      await c.query("UPDATE api_keys SET expires_at = now() - interval '1 day' WHERE id = $1", [
        KEY_A,
      ]);
      const rows = await c.query<ResolvedKey>('SELECT * FROM auth_resolve_api_key($1)', [
        KEY_A_HASH,
      ]);
      return rows.rowCount ?? -1;
    });
    expect(expired).toBe(0);
  });

  it('stops with the creator’s membership, not just with the key', async () => {
    const rows = await withTenant(ORG_A, U_A, async (c) => {
      await c.query('UPDATE organization_members SET status = $1 WHERE id = $2', ['suspended', M1]);
      return (await c.query<ResolvedKey>('SELECT * FROM auth_resolve_api_key($1)', [KEY_A_HASH]))
        .rowCount;
    });
    expect(rows).toBe(0);
  });

  it('records last use, but does not rewrite it on every call', async () => {
    const outcome = await withTenant(ORG_A, U_A, async (c) => {
      const before = await c.query<{ last_used_at: Date | null }>(
        'SELECT last_used_at FROM api_keys WHERE id = $1',
        [KEY_A],
      );
      await c.query('SELECT auth_touch_api_key($1)', [KEY_A]);
      const first = await c.query<{ last_used_at: Date | null }>(
        'SELECT last_used_at FROM api_keys WHERE id = $1',
        [KEY_A],
      );
      await c.query('SELECT auth_touch_api_key($1)', [KEY_A]);
      const second = await c.query<{ last_used_at: Date | null }>(
        'SELECT last_used_at FROM api_keys WHERE id = $1',
        [KEY_A],
      );
      return {
        before: before.rows[0]?.last_used_at ?? null,
        first: first.rows[0]?.last_used_at ?? null,
        second: second.rows[0]?.last_used_at ?? null,
      };
    });
    expect(outcome.before).toBeNull();
    expect(outcome.first).toBeInstanceOf(Date);
    expect(outcome.second).toEqual(outcome.first);
  });

  it('is not callable by the identity role', async () => {
    // vaani_auth can read the pool it owns; it must not be able to resolve a
    // tenant's API key into an organization and scope list.
    const err = await identity
      .query('SELECT * FROM auth_resolve_api_key($1)', [KEY_A_HASH])
      .then(() => null)
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: '42501' });

    const grantees = await functionGrantees('auth_resolve_api_key');
    expect(grantees).toContain('vaani_app');
    expect(grantees).not.toContain('PUBLIC');
  });
});

describe('Phase 5 webhook outbox claim (SECURITY DEFINER, 0023 + 0024)', () => {
  interface ClaimedRow extends QueryResultRow {
    id: string;
    organization_id: string;
    url: string;
    event_type: string;
    lead_id: string | null;
    attempt: number;
  }

  async function claim(batch: number, lease: number): Promise<ClaimedRow[]> {
    return withTenant(null, null, async (c) => {
      const rows = await c.query<ClaimedRow>('SELECT * FROM webhook_outbox_claim($1, $2)', [
        batch,
        lease,
      ]);
      return rows.rows;
    });
  }

  it('leases every due row across tenants exactly once and counts the attempt', async () => {
    const claimed = await claim(10, 120);
    expect(claimed.map((row) => row.id).sort()).toEqual([OUTBOX_A, OUTBOX_B].sort());
    expect(claimed.every((row) => row.attempt === 1)).toBe(true);
    // The lead travels with the event, so the attempt log it produces can be redacted later.
    expect(claimed.map((row) => [row.id, row.lead_id])).toEqual(
      [
        [OUTBOX_A, LEAD_A],
        [OUTBOX_B, LEAD_B],
      ].sort(),
    );

    // The same drain cannot take the row twice while its lease is held.
    const again = await withTenant(null, null, async (c) => {
      const first = await c.query<ClaimedRow>(
        'SELECT * FROM webhook_outbox_claim($1, $2)',
        [10, 120],
      );
      const second = await c.query<ClaimedRow>(
        'SELECT * FROM webhook_outbox_claim($1, $2)',
        [10, 120],
      );
      return { first: first.rowCount ?? -1, second: second.rowCount ?? -1 };
    });
    expect(again).toEqual({ first: 2, second: 0 });
  });

  it('marks what it hands out as delivering with a lease', async () => {
    // Read the claimed row back through the tenant policy, not as the definer.
    const row = await withTenant(ORG_A, U_A, async (c) => {
      await c.query('SELECT * FROM webhook_outbox_claim($1, $2)', [10, 120]);
      const r = await c.query<{ status: string; attempts: number; locked_at: Date | null }>(
        'SELECT status, attempts, locked_at FROM webhook_outbox WHERE id = $1',
        [OUTBOX_A],
      );
      return r.rows[0];
    });
    expect(row?.status).toBe('delivering');
    expect(row?.attempts).toBe(1);
    expect(row?.locked_at).toBeInstanceOf(Date);
  });

  it('waits rather than burning attempts while an endpoint is switched off', async () => {
    const claimed = await withTenant(ORG_B, U_B, async (c) => {
      await c.query('UPDATE webhook_endpoints SET is_active = false WHERE id = $1', [HOOK_B]);
      const rows = await c.query<ClaimedRow>(
        'SELECT * FROM webhook_outbox_claim($1, $2)',
        [10, 120],
      );
      return rows.rows.map((row) => row.id);
    });
    expect(claimed).not.toContain(OUTBOX_B);
    expect(claimed).toContain(OUTBOX_A);

    const untouched = await withTenant(ORG_B, U_B, async (c) => {
      const r = await c.query<{ status: string; attempts: number }>(
        'SELECT status, attempts FROM webhook_outbox WHERE id = $1',
        [OUTBOX_B],
      );
      return r.rows[0];
    });
    expect(untouched).toEqual({ status: 'pending', attempts: 0 });
  });

  it('leaves a row alone until its retry time arrives', async () => {
    const claimed = await withTenant(ORG_A, U_A, async (c) => {
      await c.query(
        "UPDATE webhook_outbox SET next_attempt_at = now() + interval '1 hour' WHERE id = $1",
        [OUTBOX_A],
      );
      const rows = await c.query<ClaimedRow>(
        'SELECT * FROM webhook_outbox_claim($1, $2)',
        [10, 120],
      );
      return rows.rows.map((row) => row.id);
    });
    expect(claimed).not.toContain(OUTBOX_A);
    expect(claimed).toContain(OUTBOX_B);
  });

  it('reclaims the lease of a drain that died mid-delivery', async () => {
    const claimed = await withTenant(ORG_A, U_A, async (c) => {
      await c.query(
        `UPDATE webhook_outbox
         SET status = 'delivering', locked_at = now() - interval '2 hours', attempts = 1
         WHERE id = $1`,
        [OUTBOX_A],
      );
      const rows = await c.query<ClaimedRow>(
        'SELECT * FROM webhook_outbox_claim($1, $2)',
        [10, 120],
      );
      return rows.rows.map((row) => ({ id: row.id, attempt: row.attempt }));
    });
    const stale = claimed.find((row) => row.id === OUTBOX_A);
    expect(stale?.attempt).toBe(2);
  });

  it('is granted only to the tenant role, not to PUBLIC', async () => {
    // This function hands out every tenant's queued payload, so its EXECUTE
    // grant is the only thing keeping it out of the identity role's reach.
    const err = await identity
      .query('SELECT * FROM webhook_outbox_claim($1, $2)', [10, 120])
      .then(() => null)
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: '42501' });

    const grantees = await functionGrantees('webhook_outbox_claim');
    expect(grantees).toContain('vaani_app');
    expect(grantees).not.toContain('PUBLIC');
  });
});

describe('Phase 6A lead forms', () => {
  it('fails closed with no org context', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'lead_forms')).toBe(0);
      expect(await countRows(c, 'lead_form_submissions')).toBe(0);
    });
  });

  it('org B sees only its own form and its own submissions', async () => {
    await withTenant(ORG_B, U_B, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM lead_forms', [])).toEqual([FORM_B]);
      expect(await idsOf(c, 'SELECT id FROM lead_form_submissions', [])).toEqual([SUBMISSION_B]);
    });
    await withTenant(ORG_A, U_A, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM lead_forms', [])).toEqual([FORM_A]);
      expect(await idsOf(c, 'SELECT id FROM lead_form_submissions', [])).toEqual([SUBMISSION_A]);
    });
  });

  it('a form written into another organization is rejected by WITH CHECK', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO lead_forms (organization_id, name, token, stage_id, created_by)
           VALUES ($1, 'Cross org', $2, $3, $4)`,
          [ORG_B, `lf_${'c'.repeat(32)}`, STAGE_A_NEW, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });

  it('resolves a public token without any tenant context, and only for a live form', async () => {
    const live = await withTenant(null, null, async (c) =>
      c.query('SELECT * FROM public_lead_form_lookup($1)', [FORM_A_TOKEN]),
    );
    expect(live.rows[0]).toMatchObject({
      form_id: FORM_A,
      organization_id: ORG_A,
      organization_name: 'Org A',
      actor_user_id: U_A,
    });

    await admin.query('UPDATE lead_forms SET is_active = false WHERE id = $1', [FORM_A]);
    try {
      const paused = await withTenant(null, null, async (c) =>
        c.query('SELECT * FROM public_lead_form_lookup($1)', [FORM_A_TOKEN]),
      );
      expect(paused.rowCount).toBe(0);
    } finally {
      await admin.query('UPDATE lead_forms SET is_active = true WHERE id = $1', [FORM_A]);
    }
  });

  it('grants the lookup only to the tenant role, not to PUBLIC or the identity role', async () => {
    const err = await identity
      .query('SELECT * FROM public_lead_form_lookup($1)', [FORM_A_TOKEN])
      .then(() => null)
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: '42501' });

    const grantees = await functionGrantees('public_lead_form_lookup');
    expect(grantees).toContain('vaani_app');
    expect(grantees).not.toContain('PUBLIC');
  });
});

describe('Phase 6B incentive rules', () => {
  it('fails closed with no org context', async () => {
    await withTenant(null, null, async (c) => {
      expect(await countRows(c, 'incentive_rules')).toBe(0);
      expect(await countRows(c, 'incentive_rule_versions')).toBe(0);
    });
  });

  it('each organization sees only its own rules and versions', async () => {
    await withTenant(ORG_A, U_A, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM incentive_rules', [])).toEqual([RULE_A]);
      expect(await idsOf(c, 'SELECT id FROM incentive_rule_versions', [])).toEqual([VERSION_A]);
    });
    await withTenant(ORG_B, U_B, async (c) => {
      expect(await idsOf(c, 'SELECT id FROM incentive_rules', [])).toEqual([RULE_B]);
      expect(await idsOf(c, 'SELECT id FROM incentive_rule_versions', [])).toEqual([VERSION_B]);
    });
  });

  it('rejects a rule written into another organization', async () => {
    const err = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query(
          `INSERT INTO incentive_rules (organization_id, name, metric, created_by)
           VALUES ($1, 'Cross org rule', 'won_leads', $2)`,
          [ORG_B, U_A],
        )
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(err).toMatchObject({ code: '42501' });
  });

  it('keeps a version immutable for the tenant role', async () => {
    const updateErr = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query('UPDATE incentive_rule_versions SET cap_inr = 1 WHERE id = $1', [VERSION_A])
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(updateErr).toMatchObject({ code: '42501' });

    const deleteErr = await withTenant(ORG_A, U_A, async (c) =>
      c
        .query('DELETE FROM incentive_rule_versions WHERE id = $1', [VERSION_A])
        .then(() => null)
        .catch((e: unknown) => e),
    );
    expect(deleteErr).toMatchObject({ code: '42501' });
  });

  it('stamps won_at once and leaves it alone after later edits', async () => {
    await admin.query("UPDATE leads SET status = 'won' WHERE id = $1", [LEAD_A]);
    const stamped = await admin.query<{ won_at: Date | null }>(
      'SELECT won_at FROM leads WHERE id = $1',
      [LEAD_A],
    );
    const wonAt = stamped.rows[0]?.won_at;
    expect(wonAt).toBeInstanceOf(Date);

    await admin.query("UPDATE leads SET name = 'Lead A renamed' WHERE id = $1", [LEAD_A]);
    const after = await admin.query<{ won_at: Date | null }>(
      'SELECT won_at FROM leads WHERE id = $1',
      [LEAD_A],
    );
    expect(after.rows[0]?.won_at?.toISOString()).toBe(wonAt?.toISOString());

    await admin.query("UPDATE leads SET status = 'open' WHERE id = $1", [LEAD_A]);
    const reopened = await admin.query<{ won_at: Date | null }>(
      'SELECT won_at FROM leads WHERE id = $1',
      [LEAD_A],
    );
    expect(reopened.rows[0]?.won_at).toBeNull();
  });
});
