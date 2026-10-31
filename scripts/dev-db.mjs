// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Manages a local, self-contained PostgreSQL for machines without Docker.
// Production and CI use the Compose service (postgres:16); this script exists so
// migrations, RLS tests and the API can be verified locally.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const varDir = path.join(root, 'var');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // .env is optional; the cluster can also be configured through the real environment.
}

// The cluster lives outside the repository on purpose: `git clean`, a deleted project folder or a
// re-clone must never be able to take customer data with it. DEV_DB_DATA_DIR overrides the location.
const dataDir = process.env.DEV_DB_DATA_DIR
  ? path.resolve(process.env.DEV_DB_DATA_DIR)
  : path.join(os.homedir(), 'VaaniData', 'pgdata');
// Versions before this moved the cluster to var/pgdata, inside the repository.
const legacyDataDir = path.join(varDir, 'pgdata');
const pidFile = path.join(varDir, 'dev-db.pid');
const logFile = path.join(varDir, 'dev-db.log');

const port = Number(process.env.DEV_DB_PORT ?? 55432);
const databases = [
  process.env.DEV_DB_NAME ?? 'vaani_dev',
  process.env.DEV_DB_TEST_NAME ?? 'vaani_test',
];
const adminUser = process.env.DEV_DB_ADMIN_USER ?? 'postgres';
// Deliberately not defaulted: this account owns every local database, so the password is only ever
// read from the environment. The first `db:up` uses it for initdb.
const adminPassword = process.env.DEV_DB_ADMIN_PASSWORD ?? '';

function requireAdminPassword() {
  if (adminPassword.length > 0) return;
  console.error(
    [
      'DEV_DB_ADMIN_PASSWORD is unset.',
      `Set it in ${path.join(root, '.env')} (choose your own value), and point ADMIN_DATABASE_URL at`,
      `postgres://${adminUser}:<the same value>@127.0.0.1:${port}/<database>.`,
    ].join('\n'),
  );
  process.exit(1);
}

function ensureDirs() {
  fs.mkdirSync(varDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  // Starting a brand-new cluster while the old in-repo one still holds the data would make the
  // database look deleted, so the move has to happen first.
  if (
    !fs.existsSync(path.join(dataDir, 'PG_VERSION')) &&
    fs.existsSync(path.join(legacyDataDir, 'PG_VERSION'))
  ) {
    console.error(
      [
        `the cluster is still in the repository at ${path.relative(root, legacyDataDir)},`,
        `but this script expects it in ${dataDir}.`,
        '',
        'npm run db:down, then move the folder (nothing is copied or deleted by this script):',
        `  mv "${legacyDataDir}" "${dataDir}"`,
        `or pick another location with DEV_DB_DATA_DIR in ${path.join(root, '.env')}.`,
      ].join('\n'),
    );
    process.exit(1);
  }
}

function readPid() {
  try {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function canConnect() {
  const client = new pg.Client({
    host: '127.0.0.1',
    port,
    user: adminUser,
    password: adminPassword,
    database: 'postgres',
    connectionTimeoutMillis: 800,
  });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function waitForReady(timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await canConnect()) return true;
    await sleep(350);
  }
  return false;
}

async function ensureDatabases() {
  const client = new pg.Client({
    host: '127.0.0.1',
    port,
    user: adminUser,
    password: adminPassword,
    database: 'postgres',
  });
  await client.connect();
  try {
    for (const name of databases) {
      // Mixed case is allowed (e.g. "vaniCrm") but has to be quoted, since PostgreSQL folds
      // an unquoted identifier to lower case.
      if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Unsafe database name: ${name}`);
      const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
      if (existing.rowCount === 0) {
        await client.query(`CREATE DATABASE "${name}"`);
        console.log(`created database ${name}`);
      }
    }
  } finally {
    await client.end();
  }
}

async function serve() {
  ensureDirs();
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const embedded = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: adminUser,
    password: adminPassword,
    port,
    persistent: true,
  });

  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) {
    await embedded.initialise();
  }
  await embedded.start();
  await ensureDatabases();
  console.log(`embedded-postgres ready on 127.0.0.1:${port}`);

  const shutdown = async () => {
    try {
      await embedded.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  setInterval(() => undefined, 60_000);
}

async function up() {
  ensureDirs();
  const pid = readPid();
  if (pid && isAlive(pid)) {
    if (await canConnect()) {
      console.log(`dev database already running (pid ${pid}, port ${port})`);
      return;
    }
    console.log(`stale pid ${pid}; restarting`);
    try {
      process.kill(pid);
    } catch {
      // ignore
    }
    fs.rmSync(pidFile, { force: true });
  }

  const logHandle = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '__serve'], {
    detached: true,
    stdio: ['ignore', logHandle, logHandle],
    windowsHide: true,
  });
  child.unref();
  fs.writeFileSync(pidFile, String(child.pid));

  const ready = await waitForReady();
  if (!ready) {
    console.error(`dev database did not become ready. See ${path.relative(root, logFile)}`);
    process.exit(1);
  }
  console.log(`dev database ready on 127.0.0.1:${port} (pid ${child.pid})`);
  console.log('next: npm run db:migrate && npm run db:seed');
}

async function down() {
  const pid = readPid();
  if (!pid || !isAlive(pid)) {
    console.log('dev database is not running');
    fs.rmSync(pidFile, { force: true });
    return;
  }
  try {
    process.kill(pid);
  } catch (error) {
    console.error(`could not stop pid ${pid}: ${String(error)}`);
  }
  for (let i = 0; i < 40; i += 1) {
    if (!isAlive(pid)) break;
    await sleep(250);
  }
  fs.rmSync(pidFile, { force: true });
  console.log('dev database stopped');
}

async function status() {
  const pid = readPid();
  const alive = pid ? isAlive(pid) : false;
  const reachable = await canConnect();
  console.log(
    JSON.stringify({
      port,
      pid: pid ?? null,
      processAlive: alive,
      acceptingConnections: reachable,
    }),
  );
  if (!reachable) process.exitCode = 1;
}

function portInUse() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.once('listening', () => server.close(() => resolve(false)));
    server.listen(port, '127.0.0.1');
  });
}

const command = process.argv[2] ?? 'status';
if (command === 'up' || command === 'status' || command === '__serve') requireAdminPassword();
if (command === 'up') {
  if (await portInUse()) {
    if (await canConnect()) {
      console.log(`port ${port} already serving a compatible database`);
    } else {
      console.error(`port ${port} is in use by another process`);
      process.exit(1);
    }
  } else {
    await up();
  }
} else if (command === 'down') {
  await down();
} else if (command === 'status') {
  await status();
} else if (command === '__serve') {
  await serve();
} else {
  console.error(`unknown command: ${command}`);
  process.exit(1);
}
