// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { WebhookEndpointRow, WebhookEventType } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { JsonLogger } from '../common/logger.service';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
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
    private readonly logger: JsonLogger,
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

    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const inserted = await client.query<EndpointDbRow>(
        `INSERT INTO webhook_endpoints (organization_id, url, secret, event_types, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, url, event_types, is_active, last_success_at, last_failure_at,
                   failure_count, created_at`,
        [orgId, url, secret, eventTypes, auth.userId],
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

  /**
   * Best-effort fan-out. Called after the tenant transaction commits; a failing
   * receiver never rolls back the lead change that triggered it.
   */
  async dispatch(
    orgId: string,
    userId: string,
    eventType: WebhookEventType,
    payload: Record<string, unknown>,
  ): Promise<void> {
    let endpoints: Array<{ id: string; url: string; secret: string }> = [];
    try {
      endpoints = await this.db.withTenant(orgId, userId, async (client) => {
        const result = await client.query<{ id: string; url: string; secret: string }>(
          `SELECT id, url, secret FROM webhook_endpoints
           WHERE organization_id = $1 AND is_active = true AND $2 = ANY (event_types)`,
          [orgId, eventType],
        );
        return result.rows;
      });
    } catch (error) {
      this.logger.warn({
        event: 'webhook.endpoints_unavailable',
        message: error instanceof Error ? error.message : 'unknown',
      });
      return;
    }

    await Promise.all(
      endpoints.map((endpoint) =>
        this.deliver(orgId, userId, endpoint, eventType, payload).catch(() => undefined),
      ),
    );
  }

  private async deliver(
    orgId: string,
    userId: string,
    endpoint: { id: string; url: string; secret: string },
    eventType: WebhookEventType,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const body = JSON.stringify(payload);
    const started = Date.now();
    let statusCode: number | null = null;
    let error: string | null = null;

    try {
      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'VaaniCRM-Webhooks/1.0',
          'x-vaani-event': eventType,
          'x-vaani-signature': `sha256=${signPayload(endpoint.secret, body)}`,
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      });
      statusCode = response.status;
      if (!response.ok) error = `HTTP ${response.status}`;
    } catch (caught) {
      // Only the error class: a fetch failure message can contain the URL.
      error = caught instanceof Error ? caught.name : 'Request failed';
    }

    const durationMs = Date.now() - started;
    try {
      await this.db.withTenant(orgId, userId, async (client) => {
        await client.query(
          `INSERT INTO webhook_deliveries
             (organization_id, endpoint_id, event_type, payload, status_code, error, duration_ms)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
          [orgId, endpoint.id, eventType, body, statusCode, error, durationMs],
        );
        if (error) {
          await client.query(
            `UPDATE webhook_endpoints
             SET last_failure_at = now(), failure_count = failure_count + 1
             WHERE id = $1 AND organization_id = $2`,
            [endpoint.id, orgId],
          );
        } else {
          await client.query(
            `UPDATE webhook_endpoints
             SET last_success_at = now(), failure_count = 0
             WHERE id = $1 AND organization_id = $2`,
            [endpoint.id, orgId],
          );
        }
      });
    } catch (caught) {
      this.logger.warn({
        event: 'webhook.delivery_not_recorded',
        message: caught instanceof Error ? caught.message : 'unknown',
      });
    }
  }
}

// Local alias keeps the audit helper import tidy without exporting request types.
type AuthedRequestLike = Parameters<typeof auditRequestMeta>[0];
