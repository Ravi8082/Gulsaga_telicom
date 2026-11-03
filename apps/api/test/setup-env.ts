// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { findRepoRoot } from '../src/config/config';

const root = findRepoRoot(process.cwd());
const envFile = path.join(root, '.env');

/**
 * Read `.env` directly rather than through process.loadEnvFile: inside the jest sandbox that
 * call has been observed to leave process.env untouched, which silently produced connection
 * strings carrying the literal text "undefined" as the password.
 */
function applyEnvFile(): void {
  let text = '';
  try {
    text = fs.readFileSync(envFile, 'utf8');
  } catch {
    return; // CI provides every value through the workflow environment.
  }
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?<name>[A-Z_][A-Z0-9_]*)\s*=\s*(?<value>.*)$/.exec(line);
    const name = match?.groups?.name;
    const rawValue = match?.groups?.value;
    if (!name || rawValue === undefined) continue;
    const value = rawValue.trim().replace(/^["']|["']$/g, '');
    if (process.env[name] === undefined && value.length > 0) {
      process.env[name] = value;
    }
  }
}

applyEnvFile();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `VAANI test environment is incomplete: ${name} is unset and ${envFile} did not provide it.`,
    );
  }
  return value;
}

const dbName = process.env.VAANI_API_TEST_DB ?? 'vaani_api_test';
if (!dbName.startsWith('vaani_') || !dbName.endsWith('_test')) {
  throw new Error(`Refusing to run API tests against "${dbName}". Use a *_test database.`);
}

/** Same role and password as development, only a different database, so credentials have one source. */
function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

const configuredAdmin = required('ADMIN_DATABASE_URL');
process.env.NODE_ENV = 'test';
process.env.API_PORT = '3399';
process.env.WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
process.env.ADMIN_DATABASE_URL = withDatabase(configuredAdmin, 'postgres');
process.env.VAANI_TEST_ADMIN_URL = withDatabase(configuredAdmin, dbName);
process.env.DATABASE_URL = withDatabase(required('DATABASE_URL'), dbName);
process.env.AUTH_DATABASE_URL = withDatabase(required('AUTH_DATABASE_URL'), dbName);
process.env.JWT_SECRET = 'test-only-secret-not-used-outside-jest-0000000000000000000000000000';
// 32 bytes of base64, decodeable by parseCredentialKey. The suites that need the *absence* of
// a key build their own AppConfig rather than clearing the environment.
process.env.CREDENTIAL_ENCRYPTION_KEY = 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=';
process.env.MAILBOX_DIR = 'var/mailbox-test';
process.env.RECORDING_DIR = 'var/recordings-test';
process.env.REDIS_URL = '';
