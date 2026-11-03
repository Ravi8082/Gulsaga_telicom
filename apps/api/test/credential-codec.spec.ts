// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  CredentialCryptoError,
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
  parseCredentialKey,
  webhookSecretContext,
} from '../src/security/credential-codec';
import { CredentialsService } from '../src/security/credentials.service';
import { loadConfig, type AppConfig } from '../src/config/config';
import { AppError } from '../src/common/app-error';

const SECRET = 'test-only-secret-not-used-outside-jest-00000000000000000000000000000';
const ORG_A = '6a1d0e34-6f2e-4c31-9f0a-1c2d3e4f5a6b';
const ORG_B = '0b9c8d7e-6f50-4a31-8b2c-3d4e5f607182';
const KEY_TEXT = 'vaani test credential key 000000';
const KEY_B64 = 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=';
const KEY = parseCredentialKey(KEY_B64);
const OTHER_KEY = parseCredentialKey(Buffer.alloc(32, 9).toString('base64'));

function env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    JWT_SECRET: SECRET,
    CREDENTIAL_ENCRYPTION_KEY: KEY_B64,
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function service(overrides: Record<string, string> = {}): CredentialsService {
  return new CredentialsService(loadConfig(env(overrides)) as AppConfig);
}

describe('credential codec', () => {
  it('round-trips a secret and stores no plaintext', () => {
    const sealed = encryptCredential(KEY, 'shh-0123456789', webhookSecretContext(ORG_A));
    expect(isEncryptedCredential(sealed)).toBe(true);
    expect(sealed.startsWith('v1.')).toBe(true);
    expect(sealed).not.toContain('shh-0123456789');
    expect(sealed.split('.')).toHaveLength(4);
    expect(decryptCredential(KEY, sealed, webhookSecretContext(ORG_A))).toBe('shh-0123456789');
  });

  it('never reuses an IV, so the same secret seals to a different envelope each time', () => {
    const first = encryptCredential(KEY, 'same-secret', webhookSecretContext(ORG_A));
    const second = encryptCredential(KEY, 'same-secret', webhookSecretContext(ORG_A));
    expect(first).not.toBe(second);
    expect(decryptCredential(KEY, first, webhookSecretContext(ORG_A))).toBe('same-secret');
    expect(decryptCredential(KEY, second, webhookSecretContext(ORG_A))).toBe('same-secret');
  });

  it('refuses a row sealed under another workspace', () => {
    const sealed = encryptCredential(KEY, 'tenant-a-secret', webhookSecretContext(ORG_A));
    expect(() => decryptCredential(KEY, sealed, webhookSecretContext(ORG_B))).toThrow(
      CredentialCryptoError,
    );
    expect(() => decryptCredential(KEY, sealed, webhookSecretContext(ORG_B))).toThrow(/unreadable/);
  });

  it('refuses a different key and an edited ciphertext', () => {
    const sealed = encryptCredential(KEY, 'tamper-me', webhookSecretContext(ORG_A));
    expect(() => decryptCredential(OTHER_KEY, sealed, webhookSecretContext(ORG_A))).toThrow(
      CredentialCryptoError,
    );

    const parts = sealed.split('.');
    const body = parts[3] ?? '';
    // Flip the first sextet: the last character can sit in the padding bits, where a change
    // decodes to the same byte and would make this test pass for the wrong reason.
    const flipped = `${body.startsWith('A') ? 'B' : 'A'}${body.slice(1)}`;
    const edited = [parts[0], parts[1], parts[2], flipped].join('.');
    expect(() => decryptCredential(KEY, edited, webhookSecretContext(ORG_A))).toThrow(
      CredentialCryptoError,
    );
  });

  it('treats a plaintext or truncated value as malformed, never as a secret', () => {
    for (const stored of [
      'fixture-secret-a',
      'v1.only-three-segments',
      'v2.a.b.c',
      `v1.${Buffer.alloc(4).toString('base64url')}.${Buffer.alloc(16).toString('base64url')}.AAAA`,
    ]) {
      expect(() => decryptCredential(KEY, stored, webhookSecretContext(ORG_A))).toThrow(
        CredentialCryptoError,
      );
    }
  });

  it('parses a 32-byte key from base64 or base64url and rejects anything else', () => {
    expect(parseCredentialKey(KEY_B64).equals(Buffer.from(KEY_TEXT))).toBe(true);
    expect(parseCredentialKey(Buffer.from(KEY_TEXT).toString('base64url')).length).toBe(32);
    expect(parseCredentialKey(`  ${KEY_B64}  `).length).toBe(32);

    for (const bad of [
      '',
      '   ',
      'short',
      Buffer.alloc(16, 1).toString('base64'),
      'not base64!!',
    ]) {
      expect(() => parseCredentialKey(bad)).toThrow(CredentialCryptoError);
    }
  });
});

describe('credential configuration', () => {
  it('loads the key from the environment and keeps it out of the parsed text', () => {
    const config = loadConfig(env());
    expect(config.credentialKey?.equals(Buffer.from(KEY_TEXT))).toBe(true);
    expect(loadConfig(env({ CREDENTIAL_ENCRYPTION_KEY: '' })).credentialKey).toBeNull();
  });

  it('refuses a malformed key at startup instead of at the first delivery', () => {
    expect(() => loadConfig(env({ CREDENTIAL_ENCRYPTION_KEY: 'too-short' }))).toThrow(
      /CREDENTIAL_ENCRYPTION_KEY must be 32 bytes/,
    );
  });

  it('will not run production without a real key', () => {
    expect(() =>
      loadConfig(env({ NODE_ENV: 'production', CREDENTIAL_ENCRYPTION_KEY: '' })),
    ).toThrow(/CREDENTIAL_ENCRYPTION_KEY is required in production/);
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          CREDENTIAL_ENCRYPTION_KEY: 'dev-only-credential-key-000000000',
        }),
      ),
    ).toThrow(/must not be a placeholder/);
  });
});

describe('credentials service', () => {
  it('seals and opens a webhook secret for its own workspace', () => {
    const credentials = service();
    const sealed = credentials.encryptWebhookSecret(ORG_A, 'hook-secret');
    expect(sealed).not.toContain('hook-secret');
    expect(credentials.decryptWebhookSecret(ORG_A, sealed)).toBe('hook-secret');
  });

  it('refuses to seal or open anything when no key is configured', () => {
    const credentials = service({ CREDENTIAL_ENCRYPTION_KEY: '' });
    expect(credentials.configured).toBe(false);

    const refused = (): unknown => {
      try {
        credentials.encryptWebhookSecret(ORG_A, 'hook-secret');
      } catch (error) {
        return error;
      }
      return null;
    };
    const error = refused();
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 503, code: 'CREDENTIALS_UNCONFIGURED' });

    // A row written before the key existed is still refused, not returned as plaintext.
    expect(() => credentials.decryptWebhookSecret(ORG_A, 'legacy-plaintext')).toThrow(
      CredentialCryptoError,
    );
  });

  it('refuses a stored value that is still plaintext even with a key configured', () => {
    expect(() => service().decryptWebhookSecret(ORG_A, 'legacy-plaintext')).toThrow(
      /unreadable \(malformed\)/,
    );
  });
});
