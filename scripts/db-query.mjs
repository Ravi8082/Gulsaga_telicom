// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Terminal view onto the local database, so browsing the data does not need a GUI client:
//
//   npm run db:query                              # every table with its row count
//   npm run db:query -- leads                     # columns of one table
//   npm run db:query -- "select name, phone from leads limit 5"
//   npm run db:query --write -- "delete from leads where id = '…'"
//
// Uses ADMIN_DATABASE_URL (the provisioning connection) because the point of this tool is to see
// every tenant's rows; the API itself never uses it. Read-only unless --write is passed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // the environment can provide the URL instead
}

const WRITE_GUARD = /\b(insert|update|delete|drop|truncate|alter|create|grant|revoke)\b/i;
const MAX_CELL = 60;

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const sql = argv
  .filter((arg) => !arg.startsWith('--'))
  .join(' ')
  .trim();

const url = process.env.ADMIN_DATABASE_URL;
if (!url) {
  console.error('ADMIN_DATABASE_URL is not set. Put it in .env first.');
  process.exit(1);
}

function format(value) {
  if (value === null) return 'null';
  if (value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value).replace(/\r?\n/g, ' ');
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL - 1)}…` : text;
}

function printTable(rows) {
  if (rows.length === 0) {
    console.log('(no rows)');
    return;
  }
  const columns = Object.keys(rows[0]);
  const cells = rows.map((row) => columns.map((key) => format(row[key])));
  const widths = columns.map((key, index) =>
    Math.max(key.length, ...cells.map((row) => row[index].length)),
  );
  const line = (values) =>
    console.log(
      values
        .map((v, i) => v.padEnd(widths[i]))
        .join('  ')
        .trimEnd(),
    );
  line(columns);
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const row of cells) line(row);
  console.log(`${rows.length} row(s)`);
}

async function listTables(client) {
  const tables = await client.query(
    `SELECT c.relname AS table_name,
            c.relrowsecurity AS rls
     FROM pg_class c
     JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public' AND c.relkind = 'r'
     ORDER BY c.relname`,
  );
  const rows = [];
  for (const table of tables.rows) {
    const counted = await client.query(
      `SELECT count(*)::bigint AS n FROM "${table.table_name.replace(/"/g, '""')}"`,
    );
    rows.push({
      table: table.table_name,
      rows: counted.rows[0].n,
      rls: table.rls ? 'on' : 'off',
    });
  }
  return rows;
}

async function describe(client, identifier) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(identifier)) {
    console.error(`not a table name: ${identifier}`);
    process.exit(1);
  }
  // pg_attribute rather than information_schema so domain-ish types (citext, jsonb) print by name
  // instead of "USER-DEFINED".
  return client.query(
    `SELECT a.attnum AS "#", a.attname AS column,
            format_type(a.atttypid, a.atttypmod) AS type,
            CASE WHEN a.attnotnull THEN 'no' ELSE 'yes' END AS nulls,
            COALESCE(pg_get_expr(d.adbin, d.adrelid), '-') AS default
     FROM pg_attribute a
     LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY a.attnum`,
    [`public.${identifier.toLowerCase()}`],
  );
}

/** A bare word is treated as a table name only when a table by that name actually exists. */
async function isTable(client, text) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(text)) return false;
  const found = await client.query(
    'SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2',
    ['public', text.toLowerCase()],
  );
  return found.rowCount > 0;
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  if (sql === '') {
    printTable(await listTables(client));
  } else if (await isTable(client, sql)) {
    printTable((await describe(client, sql)).rows);
  } else {
    if (!write && WRITE_GUARD.test(sql)) {
      console.error(
        'this looks like a statement that changes data. Re-run with --write when you mean it.',
      );
      process.exit(1);
    }
    const result = await client.query(sql);
    printTable(result.rows ?? []);
    if (result.rows === undefined) console.log(`${result.command} ok`);
  }
} finally {
  await client.end();
}
