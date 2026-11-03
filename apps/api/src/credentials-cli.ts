// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import 'reflect-metadata';
import path from 'node:path';
import pg from 'pg';
import { findRepoRoot } from './config/config';
import {
  CredentialCryptoError,
  encryptCredential,
  isEncryptedCredential,
  parseCredentialKey,
  webhookSecretContext,
} from './security/credential-codec';

interface PendingRow {
  id: string;
  organization_id: string;
  secret: string;
}

const PLAINTEXT_WHERE = "secret !~ '^v1\\.'";
const CONSTRAINT_NAME = 'webhook_endpoints_secret_encrypted';

/**
 * One-time operator sweep that turns a webhook signing secret stored as plaintext into the
 * AES-256-GCM envelope the API now writes.
 *
 * It cannot live in a migration: Postgres has no way to produce this format, because the key
 * is in the API's environment and the owning workspace is folded into the ciphertext as
 * authenticated data. So migration 0025 declares the shape and this script fills it in.
 *
 * Read-only unless --apply is passed. Run it once, then validate the constraint:
 *
 *   npm run credentials:encrypt
 *   npm run credentials:encrypt -- --apply
 *   npm run credentials:encrypt -- --validate
 */
async function main(): Promise<void> {
  try {
    process.loadEnvFile(path.join(findRepoRoot(process.cwd()), '.env'));
  } catch {
    // The environment may come from the platform instead.
  }

  const rawKey = process.env.CREDENTIAL_ENCRYPTION_KEY ?? '';
  if (rawKey.length === 0) {
    throw new CredentialCryptoError('no_key');
  }
  const key = parseCredentialKey(rawKey);

  const adminUrl = process.env.ADMIN_DATABASE_URL;
  if (!adminUrl) {
    throw new Error('ADMIN_DATABASE_URL is not set. Put it in .env first.');
  }

  const apply = process.argv.includes('--apply');
  const validate = process.argv.includes('--validate');
  const batchIndex = process.argv.indexOf('--batch');
  const batch = batchIndex === -1 ? 200 : Number(process.argv[batchIndex + 1]);
  if (!Number.isInteger(batch) || batch < 1 || batch > 1000) {
    throw new Error('--batch must be an integer between 1 and 1000');
  }

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    if (validate) {
      await client.query(`ALTER TABLE webhook_endpoints VALIDATE CONSTRAINT ${CONSTRAINT_NAME}`);
      process.stdout.write(
        `webhook_endpoints.${CONSTRAINT_NAME} is validated: no plaintext secret remains.\n`,
      );
      return;
    }

    const pending = await client.query<PendingRow>(
      `SELECT id, organization_id, secret FROM webhook_endpoints
       WHERE ${PLAINTEXT_WHERE}
       ORDER BY created_at
       LIMIT $1`,
      [batch],
    );

    if (!apply) {
      process.stdout.write(
        `${pending.rows.length} webhook endpoint(s) still hold a plaintext secret. ` +
          'Re-run with --apply to encrypt them.\n',
      );
      return;
    }

    let converted = 0;
    for (const row of pending.rows) {
      if (isEncryptedCredential(row.secret)) continue;
      const sealed = encryptCredential(key, row.secret, webhookSecretContext(row.organization_id));
      // Re-check the column in the WHERE clause: a concurrent rotation would otherwise have
      // its fresh secret overwritten with a sealing of the value read above.
      const written = await client.query(
        `UPDATE webhook_endpoints SET secret = $2, updated_at = now()
         WHERE id = $1 AND ${PLAINTEXT_WHERE}`,
        [row.id, sealed],
      );
      if ((written.rowCount ?? 0) === 1) converted += 1;
    }

    const remaining = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM webhook_endpoints WHERE ${PLAINTEXT_WHERE}`,
    );
    process.stdout.write(
      `${JSON.stringify({ converted, remaining: Number(remaining.rows[0]?.count ?? 0) })}\n`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `credential sweep failed: ${error instanceof Error ? error.message : error}\n`,
  );
  process.exitCode = 1;
});
