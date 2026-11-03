// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  MAX_WEBHOOK_ERROR_LENGTH,
  WEBHOOK_OUTBOX_LIST_LIMIT,
  type WebhookOutboxList,
  type WebhookOutboxRow,
  type WebhookOutboxStatus,
} from '@vaani/shared';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AppError } from '../common/app-error';
import { JsonLogger } from '../common/logger.service';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { CredentialsService } from '../security/credentials.service';
import { requireOrg } from '../leads/lead-access';
import { signPayload } from './webhooks.service';

/** Ceiling for the exponential backoff, however many attempts are configured. */
const MAX_BACKOFF_SECONDS = 3600;

interface ClaimedRow {
  id: string;
  organization_id: string;
  endpoint_id: string;
  url: string;
  secret: string;
  event_type: string;
  lead_id: string | null;
  payload: Record<string, unknown>;
  attempt: number;
}

interface OutboxDbRow {
  id: string;
  endpoint_id: string;
  url: string;
  event_type: string;
  lead_id: string | null;
  status: WebhookOutboxStatus;
  attempts: number;
  last_error: string | null;
  next_attempt_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface WebhookDrainReport {
  claimed: number;
  delivered: number;
  retrying: number;
  dead: number;
}

function mapRow(row: OutboxDbRow): WebhookOutboxRow {
  return {
    id: row.id,
    endpointId: row.endpoint_id,
    url: row.url,
    eventType: row.event_type,
    leadId: row.lead_id,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    nextAttemptAt: row.next_attempt_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** A fetch rejection can contain the URL, so only the failure class is ever stored. */
function reasonOf(caught: unknown): string {
  const name = caught instanceof Error ? caught.name : 'Request failed';
  return name.length <= MAX_WEBHOOK_ERROR_LENGTH ? name : name.slice(0, MAX_WEBHOOK_ERROR_LENGTH);
}

/** 30s, 60s, 2m, 4m … doubling from the configured base and never past an hour. */
export function backoffSeconds(base: number, attempt: number): number {
  return Math.min(MAX_BACKOFF_SECONDS, base * 2 ** Math.max(0, attempt - 1));
}

/**
 * The outbound queue: events are written by the same transaction that changed the
 * lead, then delivered by a drain that retries with backoff and gives up loudly.
 */
@Injectable()
export class WebhookOutboxService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly credentials: CredentialsService,
    private readonly logger: JsonLogger,
  ) {}

  /**
   * Fans the event out to the endpoints that asked for it. Runs on the caller's
   * transaction on purpose: the queue row commits with the lead change, so a
   * rollback queues nothing and a commit cannot lose the event.
   */
  async enqueue(
    client: PoolClient,
    orgId: string,
    eventType: string,
    payload: Record<string, unknown>,
    leadId: string | null,
  ): Promise<number> {
    const result = await client.query(
      `INSERT INTO webhook_outbox (organization_id, endpoint_id, event_type, lead_id, payload)
       SELECT $1, e.id, $2, $3, $4::jsonb
       FROM webhook_endpoints e
       WHERE e.organization_id = $1 AND e.is_active = true AND $2 = ANY (e.event_types)`,
      [orgId, eventType, leadId, JSON.stringify(payload)],
    );
    return result.rowCount ?? 0;
  }

  /** One pass over the queue. Safe to run from several replicas at the same time. */
  async drainOnce(batch = this.config.webhookBatch): Promise<WebhookDrainReport> {
    const claimed = await this.db.withTenant(null, null, (client) =>
      client.query<ClaimedRow>('SELECT * FROM webhook_outbox_claim($1, $2)', [
        batch,
        this.config.webhookLeaseSeconds,
      ]),
    );

    const report: WebhookDrainReport = {
      claimed: claimed.rowCount ?? 0,
      delivered: 0,
      retrying: 0,
      dead: 0,
    };
    for (const row of claimed.rows) {
      const outcome = await this.attempt(row);
      await this.settle(row, outcome);
      if (outcome.ok) report.delivered += 1;
      else if (row.attempt >= this.config.webhookMaxAttempts) report.dead += 1;
      else report.retrying += 1;
    }
    return report;
  }

  /** What the integrations owner sees: what is waiting, what is stuck, and why. */
  async list(auth: AuthContext): Promise<WebhookOutboxList> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const items = await client.query<OutboxDbRow>(
        `SELECT o.id, o.endpoint_id, e.url, o.event_type, o.lead_id, o.status, o.attempts,
                o.last_error, o.next_attempt_at, o.created_at, o.updated_at
         FROM webhook_outbox o
         JOIN webhook_endpoints e ON e.id = o.endpoint_id
         WHERE o.organization_id = $1
         ORDER BY o.next_attempt_at
         LIMIT $2`,
        [orgId, WEBHOOK_OUTBOX_LIST_LIMIT],
      );
      const counts = await client.query<{ status: WebhookOutboxStatus; total: string }>(
        `SELECT status, count(*)::text AS total FROM webhook_outbox
         WHERE organization_id = $1 GROUP BY status`,
        [orgId],
      );
      return {
        counts: Object.fromEntries(
          counts.rows.map((row) => [row.status, Number(row.total)]),
        ) as WebhookOutboxList['counts'],
        items: items.rows.map(mapRow),
      };
    });
  }

  /** Puts a dead letter back at the front of the queue with a fresh attempt budget. */
  async replay(
    auth: AuthContext,
    outboxId: string,
    req?: AuthedRequest,
  ): Promise<WebhookOutboxRow> {
    const orgId = requireOrg(auth);
    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const changed = await client.query<OutboxDbRow>(
        `UPDATE webhook_outbox o
         SET status = 'pending', attempts = 0, last_error = NULL, locked_at = NULL,
             next_attempt_at = now(), updated_at = now()
         FROM webhook_endpoints e
         WHERE o.id = $2 AND o.organization_id = $1 AND e.id = o.endpoint_id AND e.is_active = true
         RETURNING o.id, o.endpoint_id, e.url, o.event_type, o.lead_id, o.status, o.attempts,
                   o.last_error, o.next_attempt_at, o.created_at, o.updated_at`,
        [orgId, outboxId],
      );
      const replayed = changed.rows[0];
      if (!replayed) {
        throw new AppError(
          404,
          'NOT_FOUND',
          'No queued event here to resend, or its endpoint is switched off',
        );
      }
      await this.audit.record(client, orgId, {
        action: 'integrations.webhook_replayed',
        entityType: 'webhook_event',
        entityId: replayed.id,
        summary: 'A failed webhook was put back in the queue',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return replayed;
    });
    return mapRow(row);
  }

  /**
   * Used by right-to-erasure: a queued event about a lead that has just been
   * deleted must never leave the building. Runs on the erasure transaction.
   */
  async cancelForLead(client: PoolClient, orgId: string, leadId: string): Promise<number> {
    const removed = await client.query(
      'DELETE FROM webhook_outbox WHERE organization_id = $1 AND lead_id = $2 RETURNING id',
      [orgId, leadId],
    );
    return removed.rowCount ?? 0;
  }

  /**
   * Also used by right-to-erasure, for the attempts already logged. The delivery row
   * stays — it is how the workspace proves it told a receiver about an event, and when —
   * but its payload, which carried the lead's name and number, becomes a marker.
   * Runs on the erasure transaction.
   */
  async redactForLead(client: PoolClient, orgId: string, leadId: string): Promise<number> {
    const redacted = await client.query(
      `UPDATE webhook_deliveries
       SET payload = jsonb_build_object(
             'redactedAt', now(),
             'redactedBecause', 'data.erasure_completed',
             'leadId', lead_id::text,
             'eventType', event_type
           )
       WHERE organization_id = $1 AND lead_id = $2 AND NOT payload ? 'redactedAt'
       RETURNING id`,
      [orgId, leadId],
    );
    return redacted.rowCount ?? 0;
  }

  /** How this process schedules its drains; read by the startup log and the tests. */
  schedule(): { autoDrain: boolean; redis: boolean; pollSeconds: number } {
    return {
      autoDrain: this.config.webhookAutoDrain,
      redis: this.config.redisUrl !== '',
      pollSeconds: this.config.webhookPollSeconds,
    };
  }

  private async attempt(
    row: ClaimedRow,
  ): Promise<{ ok: boolean; statusCode: number | null; error: string | null; durationMs: number }> {
    const body = JSON.stringify(row.payload);
    const started = Date.now();
    let secret: string;
    try {
      secret = this.credentials.decryptWebhookSecret(row.organization_id, row.secret);
    } catch {
      // Nothing was sent and nothing about the credential is recorded: the row backs off and
      // eventually dead-letters, which is the loud signal an operator needs.
      return {
        ok: false,
        statusCode: null,
        error: 'credential_unreadable'.slice(0, MAX_WEBHOOK_ERROR_LENGTH),
        durationMs: 0,
      };
    }
    try {
      const response = await fetch(row.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'VaaniCRM-Webhooks/1.0',
          'x-vaani-event': row.event_type,
          'x-vaani-event-id': String(row.payload.id ?? row.id),
          'x-vaani-delivery-id': row.id,
          'x-vaani-attempt': String(row.attempt),
          'x-vaani-signature': `sha256=${signPayload(secret, body)}`,
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.webhookTimeoutMs),
      });
      const statusCode = response.status;
      // Drain the body so the socket returns to the pool; the content is not trusted.
      await response.body?.cancel().catch(() => undefined);
      if (statusCode >= 200 && statusCode < 300) {
        return { ok: true, statusCode, error: null, durationMs: Date.now() - started };
      }
      return {
        ok: false,
        statusCode,
        error: `HTTP ${statusCode}`.slice(0, MAX_WEBHOOK_ERROR_LENGTH),
        durationMs: Date.now() - started,
      };
    } catch (caught) {
      return {
        ok: false,
        statusCode: null,
        error: reasonOf(caught),
        durationMs: Date.now() - started,
      };
    }
  }

  private async settle(
    row: ClaimedRow,
    outcome: { ok: boolean; statusCode: number | null; error: string | null; durationMs: number },
  ): Promise<void> {
    const exhausted = row.attempt >= this.config.webhookMaxAttempts;
    try {
      await this.db.withTenant(row.organization_id, null, async (client) => {
        await client.query(
          `INSERT INTO webhook_deliveries
             (organization_id, endpoint_id, event_type, lead_id, payload, attempt,
              status_code, error, duration_ms)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
          [
            row.organization_id,
            row.endpoint_id,
            row.event_type,
            row.lead_id,
            JSON.stringify(row.payload),
            row.attempt,
            outcome.statusCode,
            outcome.error,
            outcome.durationMs,
          ],
        );

        if (outcome.ok) {
          await client.query('DELETE FROM webhook_outbox WHERE id = $1 AND organization_id = $2', [
            row.id,
            row.organization_id,
          ]);
          await client.query(
            `UPDATE webhook_endpoints
             SET last_success_at = now(), failure_count = 0
             WHERE id = $1 AND organization_id = $2`,
            [row.endpoint_id, row.organization_id],
          );
          return;
        }

        if (exhausted) {
          await client.query(
            `UPDATE webhook_outbox
             SET status = 'dead', last_error = $3, locked_at = NULL, updated_at = now()
             WHERE id = $1 AND organization_id = $2`,
            [row.id, row.organization_id, outcome.error],
          );
        } else {
          await client.query(
            `UPDATE webhook_outbox
             SET status = 'retrying', last_error = $3, locked_at = NULL, updated_at = now(),
                 next_attempt_at = now() + make_interval(secs => $4::int)
             WHERE id = $1 AND organization_id = $2`,
            [
              row.id,
              row.organization_id,
              outcome.error,
              backoffSeconds(this.config.webhookBackoffSeconds, row.attempt),
            ],
          );
        }
        await client.query(
          `UPDATE webhook_endpoints
           SET last_failure_at = now(), failure_count = failure_count + 1
           WHERE id = $1 AND organization_id = $2`,
          [row.endpoint_id, row.organization_id],
        );
      });
    } catch (caught) {
      this.logger.warn({
        event: 'webhook.delivery_not_recorded',
        messageId: row.id,
        message: caught instanceof Error ? caught.name : 'unknown',
      });
    }
  }
}
