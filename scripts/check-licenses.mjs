// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Fails the build when a dependency uses a license outside the approved set.
// Approved: MIT, MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, Apache-2.0, OFL-1.1.
// Build-time-only exceptions must be listed in license-exceptions.json with a
// reason, a devOnly flag and an expiry date. An exception may set "prefix": true
// to cover a family of platform packages that share one license expression.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 0BSD carries the same public-domain-equivalent terms as BSD-2-Clause and is what
// tslib (required by the NestJS runtime helpers) ships under.
// MIT-0 is MIT with the attribution clause removed; nodemailer (the SMTP transport) ships
// under it in every published version. It imposes no obligation on a proprietary build.
// OFL-1.1 covers the two self-hosted UI fonts; each ships its own licence text,
// copied into licenses/ so the notice travels with the work.
const allowed = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Apache-2.0',
  'OFL-1.1',
]);
const skipDirs = new Set(['.bin', '.cache', '.package-lock.json']);

function loadExceptions() {
  const file = path.join(root, 'license-exceptions.json');
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  return parsed.filter((entry) => {
    if (!entry.devOnly) {
      console.error(`exception for ${entry.package} must be devOnly`);
      return false;
    }
    if (!entry.expires || entry.expires < today) {
      console.error(`exception for ${entry.package} is missing a future expiry date`);
      return false;
    }
    return true;
  });
}

const exceptions = loadExceptions();

function normalizeLicense(raw) {
  if (!raw) return 'UNKNOWN';
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => (typeof entry === 'string' ? entry : (entry?.type ?? 'UNKNOWN')))
      .join(' OR ');
  }
  if (typeof raw === 'object' && typeof raw.type === 'string') return raw.type.trim();
  return 'UNKNOWN';
}

function isAllowedExpression(expression) {
  const cleaned = expression
    .replace(/[()]/g, ' ')
    .replace(/\s+WITH\s+[\w.+-]+/gi, '')
    .replace(/\*/g, '')
    .trim();
  if (/\bOR\b/i.test(cleaned)) {
    return cleaned.split(/\bOR\b/i).some((part) => isAllowedExpression(part));
  }
  if (/\bAND\b/i.test(cleaned)) {
    return cleaned.split(/\bAND\b/i).every((part) => isAllowedExpression(part));
  }
  return allowed.has(cleaned);
}

function readPackage(dir, found) {
  const pkgFile = path.join(dir, 'package.json');
  if (!fs.existsSync(pkgFile)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    if (pkg.name && !pkg.private) {
      found.set(`${pkg.name}@${pkg.version ?? '0.0.0'}`, {
        name: pkg.name,
        version: pkg.version ?? '0.0.0',
        license: normalizeLicense(pkg.license ?? pkg.licenses),
        path: dir,
      });
    }
  } catch {
    // A malformed package.json is reported by npm, not here.
  }
  return true;
}

function walk(dir, found) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (readPackage(full, found)) {
      if (entry.name !== 'node_modules') {
        walk(path.join(full, 'node_modules'), found);
      }
      continue;
    }
    // A scoped folder (@nestjs, @fontsource-variable, …) holds no package.json of its
    // own; without descending into it every scoped dependency would go unchecked.
    if (entry.name.startsWith('@')) {
      for (const child of fs.readdirSync(full, { withFileTypes: true })) {
        if (!child.isDirectory() || skipDirs.has(child.name)) continue;
        const scoped = path.join(full, child.name);
        readPackage(scoped, found);
        if (child.name !== 'node_modules') {
          walk(path.join(scoped, 'node_modules'), found);
        }
      }
    }
  }
}

const packages = new Map();
walk(path.join(root, 'node_modules'), packages);
walk(path.join(root, 'apps'), packages);
walk(path.join(root, 'packages'), packages);

const violations = [];
const counts = new Map();
for (const pkg of packages.values()) {
  const exception = exceptions.find(
    (entry) =>
      entry.license === pkg.license &&
      (pkg.name === entry.package || (entry.prefix === true && pkg.name.startsWith(entry.package))),
  );
  const ok = isAllowedExpression(pkg.license) || (exception && exception.license === pkg.license);
  counts.set(pkg.license, (counts.get(pkg.license) ?? 0) + 1);
  if (!ok) violations.push(pkg);
}

console.log(`checked ${packages.size} installed packages`);
for (const [license, count] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
  console.log(`  ${license || 'UNKNOWN'}: ${count}`);
}

if (violations.length > 0) {
  console.error('\nDisallowed licenses:');
  for (const pkg of violations.sort((a, b) => a.name.localeCompare(b.name))) {
    console.error(`  ${pkg.name}@${pkg.version} -> ${pkg.license}`);
  }
  console.error('\nAdd a devOnly exception with a reason and expiry, or replace the dependency.');
  process.exit(1);
}

console.log('license gate passed');
