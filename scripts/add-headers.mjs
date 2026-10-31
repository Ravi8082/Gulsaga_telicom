// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED
//
// Adds the project copyright header to source files that are missing it.
// Idempotent: files already carrying an SPDX identifier are left untouched.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipDirs = new Set(['node_modules', '.git', '.next', 'dist', 'var', 'coverage', '.qoder']);
const styles = {
  '.ts': 'line',
  '.tsx': 'line',
  '.js': 'line',
  '.mjs': 'line',
  '.cjs': 'line',
  '.css': 'block',
  '.sql': 'sql',
};

const HOLDER = 'Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.';

function header(style) {
  const year = 2026;
  if (style === 'line') {
    return `// Copyright (c) ${year} ${HOLDER}\n// SPDX-License-Identifier: UNLICENSED\n`;
  }
  if (style === 'sql') {
    return `-- Copyright (c) ${year} ${HOLDER}\n-- SPDX-License-Identifier: UNLICENSED\n`;
  }
  return `/* Copyright (c) ${year} ${HOLDER}\n * SPDX-License-Identifier: UNLICENSED\n */\n`;
}

let updated = 0;

function processFile(file) {
  const ext = path.extname(file);
  const style = styles[ext];
  if (!style) return;
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes('SPDX-License-Identifier')) return;

  let prefix = '';
  let body = content;
  if (body.startsWith('#!')) {
    const newline = body.indexOf('\n');
    prefix = body.slice(0, newline + 1);
    body = body.slice(newline + 1);
  }
  fs.writeFileSync(file, `${prefix}${header(style)}\n${body}`);
  updated += 1;
}

function walk(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      processFile(path.join(dir, entry.name));
    }
  }
}

walk(root);
console.log(`headers added to ${updated} file(s)`);
