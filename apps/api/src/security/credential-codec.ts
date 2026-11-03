// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encryption at rest for the integration credentials the database has to hand back
 * verbatim: an outbound webhook's HMAC signing secret. Everything else the API keeps is
 * one-way (password, session, API-key and IP hashes), so it needs no codec.
 *
 * AES-256-GCM with a random 12-byte IV per value and the owning workspace folded in as
 * additional authenticated data. The AAD is why a ciphertext copied from one
 * organization's row into another's refuses to open: the tag covers the workspace as well
 * as the secret, so a row-swapping attack is a decryption failure rather than a working
 * credential.
 *
 * Format: v1.<iv base64url>.<tag base64url>.<ciphertext base64url>. The `v1` prefix is
 * what the database CHECK recognises and what a future key rotation gets to distinguish
 * old values from new ones.
 */
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export class CredentialCryptoError extends Error {
  constructor(reason: 'malformed' | 'auth_failed' | 'no_key' | 'bad_key') {
    // Never a message from the ciphertext, the key or the plaintext: this string ends up
    // in operator logs and, through reasonOf(), in the delivery log.
    super(
      reason === 'no_key'
        ? 'CREDENTIAL_ENCRYPTION_KEY is not configured'
        : reason === 'bad_key'
          ? 'CREDENTIAL_ENCRYPTION_KEY must be 32 bytes of base64'
          : `Stored credential is unreadable (${reason})`,
    );
    this.name = 'CredentialCryptoError';
  }
}

/** Accepts base64 or base64url, with or without padding, and returns exactly 32 bytes. */
export function parseCredentialKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new CredentialCryptoError('no_key');
  }
  const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const decoded = Buffer.from(padded, 'base64');
  if (decoded.length !== KEY_BYTES || decoded.toString('base64') !== padded) {
    throw new CredentialCryptoError('bad_key');
  }
  return decoded;
}

/** True for anything this module wrote and the database CHECK accepts. */
export function isEncryptedCredential(stored: string): boolean {
  return stored.startsWith(`${VERSION}.`);
}

/**
 * The additional authenticated data for a webhook signing secret. Kept here because the API
 * and the operator CLI that converts old rows must derive exactly the same string; a secret
 * sealed under one spelling would not open under another.
 */
export function webhookSecretContext(orgId: string): string {
  return `vaani.webhook_secret:${orgId}`;
}

function segments(stored: string): [string, string, string] {
  const parts = stored.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new CredentialCryptoError('malformed');
  }
  const [, iv, tag, data] = parts as [string, string, string, string];
  return [iv, tag, data];
}

export function encryptCredential(key: Buffer, plaintext: string, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${VERSION}.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}

export function decryptCredential(key: Buffer, stored: string, context: string): string {
  const [ivPart, tagPart, dataPart] = segments(stored);
  const iv = Buffer.from(ivPart ?? '', 'base64url');
  const tag = Buffer.from(tagPart ?? '', 'base64url');
  const data = Buffer.from(dataPart ?? '', 'base64url');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new CredentialCryptoError('malformed');
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    // Wrong key, edited ciphertext, or the row moved to another workspace. All the same
    // outcome, and none of it explains which, because the answer would be a probe oracle.
    throw new CredentialCryptoError('auth_failed');
  }
}
