// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Creates (or re-passwords) an account that owns the given organizations.
// The password is read from the environment so it never has to be typed into a file,
// a shell history entry kept by an editor, or the repository:
//
//   VAANI_ADMIN_PASSWORD='…' npm run db:admin -- palravi1093@gmail.com \
//     --org meridian-realty --org asha-coaching
//
// Nothing printed by this script contains the password.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hash, verify } from '@node-rs/argon2';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // optional
}

const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 };

function usage() {
  console.error(
    [
      'usage: VAANI_ADMIN_PASSWORD=… npm run db:admin -- <email> [--org <slug>]… [--locale en|hi]',
      '',
      'Environment:',
      '  VAANI_ADMIN_PASSWORD  required, 12+ characters; read from the environment only',
      '  VAANI_ADMIN_NAME      display name, defaults to "Administrator"',
      '  ADMIN_DATABASE_URL    from .env; must be the admin (superuser) connection',
    ].join('\n'),
  );
  process.exit(1);
}

const argv = process.argv.slice(2);
const email = argv.shift();
if (!email || email.startsWith('--')) usage();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
  console.error('email does not look valid');
  process.exit(1);
}

const fullName = process.env.VAANI_ADMIN_NAME?.trim() || 'Administrator';
let locale = 'en';
const orgSlugs = [];

for (let i = 0; i < argv.length; i += 1) {
  const flag = argv[i];
  if (flag === '--org') {
    const slug = argv[i + 1];
    if (!slug) usage();
    orgSlugs.push(slug);
    i += 1;
  } else if (flag === '--locale') {
    const value = argv[i + 1];
    if (value !== 'en' && value !== 'hi') usage();
    locale = value;
    i += 1;
  } else {
    console.error(`unknown argument: ${flag}`);
    usage();
  }
}

// The password is used here and nowhere else — never logged, never returned.
const password = process.env.VAANI_ADMIN_PASSWORD ?? '';
if (password.length < 12) {
  console.error('VAANI_ADMIN_PASSWORD is missing or shorter than 12 characters');
  process.exit(1);
}

const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!adminUrl) {
  console.error('ADMIN_DATABASE_URL is required. Copy .env.example to .env first.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: adminUrl });
await client.connect();

try {
  const passwordHash = await hash(password, ARGON2_OPTIONS);
  // Keep the verification flag: a suspended or unverified account cannot sign in.
  const user = await client.query(
    `INSERT INTO users (email, password_hash, full_name, email_verified_at, locale)
     VALUES ($1, $2, $3, now(), $4)
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           full_name = EXCLUDED.full_name,
           status = 'active',
           locked_until = NULL,
           failed_login_count = 0,
           email_verified_at = now()
     RETURNING id`,
    [email, passwordHash, fullName, locale],
  );
  const userId = user.rows[0].id;

  const ownerRole = await client.query(
    "SELECT id FROM roles WHERE organization_id IS NULL AND key = 'owner'",
  );
  if (ownerRole.rowCount === 0) {
    console.error('the owner role is missing; run npm run db:seed first');
    process.exit(1);
  }

  if (orgSlugs.length === 0) {
    console.log(`created account for ${email} (no --org passed, nothing linked)`);
  }
  for (const slug of orgSlugs) {
    const org = await client.query('SELECT id FROM organizations WHERE slug = $1', [slug]);
    if (org.rowCount === 0) {
      console.error(`no organization with slug ${slug}`);
      process.exit(1);
    }
    await client.query(
      `INSERT INTO organization_members (
         organization_id, user_id, role_id, status, joined_at
       ) VALUES ($1,$2,$3,'active', now())
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id`,
      [org.rows[0].id, userId, ownerRole.rows[0].id],
    );
    console.log(`granted owner in ${slug}`);
  }

  // Proves the stored hash matches what was supplied without printing either.
  const stored = await client.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  const matches = await verify(stored.rows[0].password_hash, password);
  console.log(`${email}: ${matches ? 'password stored correctly' : 'PASSWORD VERIFY FAILED'}`);
  if (!matches) process.exit(1);
} finally {
  await client.end();
}
