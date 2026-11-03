// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { WebhookEndpointRow, WebhookEventType } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { CredentialsService } from '../security/credentials.service';
import { requireOrg } from '../leads/lead-access';

interface EndpointDbRow {
  id: string;
  url: string;
  event_types: string[];
  is_active: boolean;
  last_success_at: Date | null;
  last_failure_at: Date | null;
  failure_count: number;
  created_at: Date;
}

/** The exact bytes signed are the JSON body the receiver will parse. */
export function signPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

/**
 * https only, no credentials in the URL, no literal IPs and no internal host
 * suffixes. This stops the obvious SSRF attempts; it cannot stop DNS rebinding,
 * so outbound egress still has to be restricted at the network layer.
 */
export function isDeliverableWebhookUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  if (host.includes(':')) return false; // IPv6 literal in brackets
  return true;
}

function mapEndpoint(row: EndpointDbRow): WebhookEndpointRow {
  return {
    id: row.id,
    url: row.url,
    eventTypes: row.event_types as WebhookEventType[],
    isActive: row.is_active,
    lastSuccessAt: row.last_success_at ? row.last_success_at.toISOString() : null,
    lastFailureAt: row.last_failure_at ? row.last_failure_at.toISOString() : null,
    failureCount: row.failure_count,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class WebhooksService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly credentials: CredentialsService,
  ) {}

  async list(auth: AuthContext): Promise<WebhookEndpointRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<EndpointDbRow>(
        `SELECT id, url, event_types, is_active, last_success_at, last_failure_at,
                failure_count, created_at
         FROM webhook_endpoints
         WHERE organization_id = $1
         ORDER BY created_at DESC`,
        [orgId],
      );
      return result.rows.map(mapEndpoint);
    });
  }

  async create(
    auth: AuthContext,
    url: string,
    eventTypes: WebhookEventType[],
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<WebhookEndpointRow & { secret: string }> {
    const orgId = requireOrg(auth);
    if (!isDeliverableWebhookUrl(url)) {
      throw new AppError(
        422,
        'VALIDATION_FAILED',
        'Use a public https URL; IP addresses and internal hosts are not allowed',
        { url: ['Use a public https URL'] },
      );
    }
    const secret = randomBytes(24).toString('base64url');
    // Encrypted before the transaction opens, so a server with no key configured never
    // gets as far as writing a plaintext secret.
    const storedSecret = this.credentials.encryptWebhookSecret(orgId, secret);

    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const inserted = await client.query<EndpointDbRow>(
        `INSERT INTO webhook_endpoints (organization_id, url, secret, event_types, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, url, event_types, is_active, last_success_at, last_failure_at,
                   failure_count, created_at`,
        [orgId, url, storedSecret, eventTypes, auth.userId],
      );
      const created = inserted.rows[0];
      if (!created) throw new AppError(500, 'INTERNAL', 'Could not create the webhook');
      await this.audit.record(client, orgId, {
        action: 'integrations.webhook_created',
        entityType: 'webhook_endpoint',
        entityId: created.id,
        summary: 'Outbound webhook added',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return created;
    });

    return { ...mapEndpoint(row), secret };
  }

  /**
   * Replaces the signing secret. Queued events that have not gone out yet will be
   * signed with the new one, so rotate when the receiver is ready to switch.
   */
  async rotateSecret(
    auth: AuthContext,
    endpointId: string,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<WebhookEndpointRow & { secret: string }> {
    const orgId = requireOrg(auth);
    const secret = randomBytes(24).toString('base64url');
    const storedSecret = this.credentials.encryptWebhookSecret(orgId, secret);

    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const updated = await client.query<EndpointDbRow>(
        `UPDATE webhook_endpoints SET secret = $3
         WHERE organization_id = $1 AND id = $2
         RETURNING id, url, event_types, is_active, last_success_at, last_failure_at,
                   failure_count, created_at`,
        [orgId, endpointId, storedSecret],
      );
      const rotated = updated.rows[0];
      if (!rotated) throw new AppError(404, 'NOT_FOUND', 'Webhook not found');
      await this.audit.record(client, orgId, {
        action: 'integrations.webhook_secret_rotated',
        entityType: 'webhook_endpoint',
        entityId: endpointId,
        summary: 'Outbound webhook signing secret rotated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return rotated;
    });

    return { ...mapEndpoint(row), secret };
  }

  async remove(auth: AuthContext, endpointId: string, req?: AuthedRequestLike): Promise<void> {
    const orgId = requireOrg(auth);
    await this.db.withTenant(orgId, auth.userId, async (client) => {
      const deleted = await client.query<{ id: string }>(
        'DELETE FROM webhook_endpoints WHERE id = $1 AND organization_id = $2 RETURNING id',
        [endpointId, orgId],
      );
      if (!deleted.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Webhook not found');
      await this.audit.record(client, orgId, {
        action: 'integrations.webhook_deleted',
        entityType: 'webhook_endpoint',
        entityId: endpointId,
        summary: 'Outbound webhook removed',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
    });
  }
}

// Local alias keeps the audit helper import tidy without exporting request types.
type AuthedRequestLike = Parameters<typeof auditRequestMeta>[0];
