// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import express from 'express';
import request from 'supertest';
import { loadConfig, type AppConfig } from '../src/config/config';
import { apiContentSecurityPolicy, contentSecurityPolicy } from '../src/common/security-headers';

const secret = 'test-only-secret-not-used-outside-jest-00000000000000000000000000000';
// A hardened production environment includes the credential key as of Phase 6D; without it the
// API refuses to boot, which is asserted in credential-codec.spec.ts.
const credentialKey = 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=';

function env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    JWT_SECRET: secret,
    CREDENTIAL_ENCRYPTION_KEY: credentialKey,
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return { nodeEnv: 'test', ...overrides } as AppConfig;
}

describe('phase 4A: production cookie and origin guards', () => {
  it('refuses to start in production without COOKIE_SECURE', () => {
    expect(() =>
      loadConfig(env({ NODE_ENV: 'production', WEB_ORIGIN: 'https://crm.example.com' })),
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          WEB_ORIGIN: 'https://crm.example.com',
          COOKIE_SECURE: 'false',
        }),
      ),
    ).toThrow(/plain HTTP/);
  });

  it('still rejects an http WEB_ORIGIN in production', () => {
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          WEB_ORIGIN: 'http://crm.example.com',
          COOKIE_SECURE: 'true',
        }),
      ),
    ).toThrow(/https/);
  });

  it('accepts a hardened production environment', () => {
    const loaded = loadConfig(
      env({
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://crm.example.com',
        COOKIE_SECURE: 'true',
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'smtp.example.com',
      }),
    );
    expect(loaded.cookieSecure).toBe(true);
    expect(loaded.nodeEnv).toBe('production');
    expect(loaded.mailTransport).toBe('smtp');
  });

  it('leaves local development on insecure cookies', () => {
    expect(loadConfig(env({ NODE_ENV: 'development' })).cookieSecure).toBe(false);
  });
});

describe('phase 4A: API content security policy', () => {
  it('blocks everything the API can hand a browser', () => {
    const policy = apiContentSecurityPolicy(config());
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("media-src 'self'");
    expect(policy).not.toContain('upgrade-insecure-requests');
  });

  it('upgrades requests in production', () => {
    expect(apiContentSecurityPolicy(config({ nodeEnv: 'production' }))).toContain(
      'upgrade-insecure-requests',
    );
  });

  it('sends the header on every response, including errors', async () => {
    const app = express();
    app.use(contentSecurityPolicy(config()));
    app.get('/api/v1/ok', (_req, res) => res.json({ ok: true }));

    const ok = await request(app).get('/api/v1/ok');
    expect(ok.headers['content-security-policy']).toBe(apiContentSecurityPolicy(config()));

    // Express's own 404 page is HTML, which is the response that most needs the policy.
    const listener = app.listen(0);
    await new Promise((resolve) => listener.once('listening', resolve));
    try {
      const notFound = await request(app).get('/api/v1/missing');
      expect(notFound.status).toBe(404);
      expect(notFound.headers['content-security-policy']).toBeDefined();
    } finally {
      listener.close();
    }
  });
});
