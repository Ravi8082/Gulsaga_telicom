// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { isDeliverableWebhookUrl, signPayload } from '../src/webhooks/webhooks.service';

describe('webhook signing and URL gate', () => {
  it('signs the exact bytes with HMAC-SHA256', () => {
    // Standard published test vector.
    expect(signPayload('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('accepts a public https URL', () => {
    expect(isDeliverableWebhookUrl('https://hooks.example.com/vaani')).toBe(true);
  });

  it('rejects plain http, credentials, IP literals and internal hosts', () => {
    for (const url of [
      'http://hooks.example.com/vaani',
      'https://user:secret@hooks.example.com/vaani',
      'https://127.0.0.1/vaani',
      'https://10.0.0.8/vaani',
      'https://[::1]/vaani',
      'https://localhost/vaani',
      'https://receiver.internal/vaani',
      'https://printer.local/vaani',
      'not-a-url',
    ]) {
      expect(isDeliverableWebhookUrl(url)).toBe(false);
    }
  });
});
