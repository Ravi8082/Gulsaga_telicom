// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { LeadFormRow } from '@vaani/shared';

/**
 * The snippet is public by design: the token only lets a visitor render this one form
 * and submit to it. Nothing else in the workspace is reachable with it.
 */
export function embedSnippet(form: LeadFormRow, webOrigin: string): string {
  const src = `${webOrigin}/f/${form.token}`;
  return [
    `<!-- Vaani CRM lead form: ${form.name} -->`,
    '<iframe',
    `  src="${src}"`,
    `  title="${form.name}"`,
    '  style="width:100%;max-width:560px;height:720px;border:0"',
    '  loading="lazy"',
    '></iframe>',
  ].join('\n');
}

export function fetchSnippet(form: LeadFormRow, apiBase: string): string {
  const endpoint = `${apiBase}/public/lead-forms/${form.token}/submissions`;
  return [
    '// Send from your own form or backend. No API key or session is needed.',
    `await fetch('${endpoint}', {`,
    "  method: 'POST',",
    "  headers: { 'content-type': 'application/json' },",
    '  body: JSON.stringify({',
    "    name: 'Priya Nair',",
    "    phone: '+91 98765 43210',",
    "    email: 'priya@example.in',",
    "    company: 'Nair Estates',",
    "    city: 'Pune',",
    "    message: 'Interested in a 2BHK',",
    "    website: '',",
    '  }),',
    '});',
    '',
    '// Fields the form does not ask for are ignored. Keep "website" empty:',
    '// it is a honeypot and a filled value discards the submission silently.',
  ].join('\n');
}
