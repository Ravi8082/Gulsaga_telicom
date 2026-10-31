// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createSign } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { JsonLogger } from '../common/logger.service';
import { DbService } from '../db/db.service';

interface AccessToken {
  token: string;
  expiresAt: number;
}

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface PushResult {
  sent: number;
  skipped: number;
  failed: number;
}

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

/**
 * Firebase Cloud Messaging HTTP v1 sender. A service account is signed here with
 * node:crypto instead of pulling in the whole Admin SDK.
 *
 * No credentials means no delivery: the service reports `skipped` and the API
 * keeps working. Delivery against Google is unverified until a real Firebase
 * project is supplied — see docs/phase-3-report.md.
 */
@Injectable()
export class PushService {
  private accessToken: AccessToken | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly logger: JsonLogger,
  ) {}

  get configured(): boolean {
    return Boolean(
      this.config.fcmProjectId && this.config.fcmClientEmail && this.config.fcmPrivateKey,
    );
  }

  async sendToUser(orgId: string, userId: string, message: PushMessage): Promise<PushResult> {
    if (!this.configured) return { sent: 0, skipped: 1, failed: 0 };

    const tokens = await this.db.withTenant(orgId, userId, async (client) => {
      const result = await client.query<{ token: string }>(
        'SELECT token FROM device_push_tokens WHERE organization_id = $1 AND user_id = $2',
        [orgId, userId],
      );
      return result.rows.map((row) => row.token);
    });
    if (tokens.length === 0) return { sent: 0, skipped: 0, failed: 0 };

    const result: PushResult = { sent: 0, skipped: 0, failed: 0 };
    let bearer: string;
    try {
      bearer = await this.bearerToken();
    } catch {
      this.logger.warn({ event: 'push.auth_failed' });
      return { sent: 0, skipped: 0, failed: tokens.length };
    }

    for (const token of tokens) {
      try {
        const response = await fetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.config.fcmProjectId ?? '')}/messages:send`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              message: {
                token,
                notification: { title: message.title, body: message.body },
                data: message.data,
              },
            }),
          },
        );
        if (response.ok) {
          result.sent += 1;
          continue;
        }
        // FCM reports a token it no longer owns as UNREGISTERED. Keeping that row
        // would retry a dead device forever and re-deliver nothing.
        if (await this.isUnregistered(response)) {
          await this.forget(orgId, userId, token);
          result.skipped += 1;
          continue;
        }
        result.failed += 1;
      } catch {
        result.failed += 1;
      }
    }
    this.logger.log({
      event: 'push.dispatch',
      sent: result.sent,
      failed: result.failed,
      skipped: result.skipped,
    });
    return result;
  }

  /** The error status is in the JSON body; a malformed response is treated as a normal failure. */
  private async isUnregistered(response: Response): Promise<boolean> {
    try {
      const payload = (await response.json()) as { error?: { status?: string } };
      return payload.error?.status === 'UNREGISTERED';
    } catch {
      return false;
    }
  }

  private async forget(orgId: string, userId: string, token: string): Promise<void> {
    await this.db.withTenant(orgId, userId, (client) =>
      client.query(
        'DELETE FROM device_push_tokens WHERE organization_id = $1 AND user_id = $2 AND token = $3',
        [orgId, userId, token],
      ),
    );
    // The token itself is never logged.
    this.logger.warn({ event: 'push.token_unregistered', userId });
  }

  private async bearerToken(): Promise<string> {
    const now = Date.now();
    if (this.accessToken && this.accessToken.expiresAt > now + 60_000) {
      return this.accessToken.token;
    }
    const issuedAt = Math.floor(now / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(
      JSON.stringify({
        iss: this.config.fcmClientEmail,
        scope: FCM_SCOPE,
        aud: TOKEN_ENDPOINT,
        iat: issuedAt,
        exp: issuedAt + 3600,
      }),
    ).toString('base64url');
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(this.config.fcmPrivateKey ?? '', 'base64url');
    const assertion = `${header}.${claims}.${signature}`;

    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) throw new Error('push_auth_failed');
    const payload = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!payload.access_token) throw new Error('push_auth_failed');
    this.accessToken = {
      token: payload.access_token,
      expiresAt: now + (payload.expires_in ?? 3600) * 1000,
    };
    return this.accessToken.token;
  }
}
