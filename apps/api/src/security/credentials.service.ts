// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error';
import { APP_CONFIG, type AppConfig } from '../config/config';
import {
  CredentialCryptoError,
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
  webhookSecretContext,
} from './credential-codec';

/**
 * The one place that knows how a stored credential is opened. Fail-closed by design: with
 * no key configured the API refuses to create a webhook endpoint and refuses to sign a
 * delivery, rather than quietly writing the secret in the clear and leaving the operator to
 * discover that the column never got encrypted.
 */
@Injectable()
export class CredentialsService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get configured(): boolean {
    return this.config.credentialKey !== null;
  }

  private requireKey(): NonNullable<AppConfig['credentialKey']> {
    const key = this.config.credentialKey;
    if (!key) {
      throw new AppError(
        503,
        'CREDENTIALS_UNCONFIGURED',
        'CREDENTIAL_ENCRYPTION_KEY is not set on this server, so signing secrets cannot be stored. Set it and restart the API.',
      );
    }
    return key;
  }

  encryptWebhookSecret(orgId: string, plaintext: string): string {
    return encryptCredential(this.requireKey(), plaintext, webhookSecretContext(orgId));
  }

  /**
   * Reads a secret back. A row that is still plaintext — created before this code existed
   * and not yet converted — throws the same error as a tampered one, because the fix is the
   * same operator action and the message must not distinguish the two to a caller.
   */
  decryptWebhookSecret(orgId: string, stored: string): string {
    if (!isEncryptedCredential(stored)) {
      throw new CredentialCryptoError('malformed');
    }
    return decryptCredential(this.requireKey(), stored, webhookSecretContext(orgId));
  }
}
