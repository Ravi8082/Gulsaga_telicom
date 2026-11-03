// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import request from 'supertest';
import {
  type CreatedApiKey,
  type ErasureRequestRow,
  type LeadDetail,
  type WebhookEndpointRow,
  type WebhookOutboxList,
  type WebhookOutboxRow,
} from '@vaani/shared';
import { WebhookQueue } from '../src/queue/webhook.queue';
import { CredentialsService } from '../src/security/credentials.service';
import { WebhookOutboxService, backoffSeconds } from '../src/webhooks/webhook-outbox.service';
import { signPayload } from '../src/webhooks/webhooks.service';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  mutate,
  type Api,
  type Workspace,
} from './helpers/http';

interface CapturedPost {
  url: string;
  body: string;
  headers: Record<string, string>;
}

type Receiver = 'accept' | 'reject' | 'throw';

describe('phase 5D: durable webhook delivery', () => {
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let outbox: WebhookOutboxService;
  let endpoint: WebhookEndpointRow & { secret: string };
  let posted: CapturedPost[] = [];
  let receiver: Receiver = 'accept';
  let realFetch: typeof globalThis.fetch;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Queue Owner', 'queue-owner');
    stranger = await createWorkspace(api, 'Queue Stranger', 'queue-stranger');
    outbox = api.app.get(WebhookOutboxService);

    const created = await mutate(owner.agent, '/api/v1/webhooks').send({
      url: 'https://hooks.vaani.test/outbox',
      eventTypes: ['lead.created', 'lead.stage_changed', 'lead.assigned'],
    });
    expect(created.status).toBe(201);
    endpoint = created.body as WebhookEndpointRow & { secret: string };
    expect(endpoint.secret.length).toBeGreaterThan(20);

    realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: unknown) => {
      const options = (init ?? {}) as { body?: string; headers?: Record<string, string> };
      posted.push({
        url: String(input),
        body: options.body ?? '',
        headers: options.headers ?? {},
      });
      if (receiver === 'throw') throw new Error('receiver unreachable');
      return new Response(null, { status: receiver === 'accept' ? 200 : 500 });
    }) as typeof globalThis.fetch;
  }, 180_000);

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await api?.app.close();
  });

  async function createLead(name: string, phone: string): Promise<LeadDetail> {
    const response = await mutate(owner.agent, '/api/v1/leads').send({
      name,
      phone,
      city: 'Nagpur',
      source: 'manual',
    });
    expect(response.status).toBe(201);
    return response.body as LeadDetail;
  }

  async function queue(): Promise<WebhookOutboxList> {
    const response = await owner.agent.get('/api/v1/webhooks/outbox');
    expect(response.status).toBe(200);
    return response.body as WebhookOutboxList;
  }

  async function rowFor(leadId: string): Promise<WebhookOutboxRow | undefined> {
    return (await queue()).items.find((item) => item.leadId === leadId);
  }

  /** Puts every waiting row back in the drain’s reach, as if time had passed. */
  async function makeDue(): Promise<void> {
    await adminQuery(
      `UPDATE webhook_outbox SET next_attempt_at = now() - interval '1 minute'
       WHERE status IN ('pending', 'retrying')`,
    );
  }

  beforeEach(async () => {
    posted = [];
    receiver = 'accept';
    await makeDue();
    await outbox.drainOnce();
    posted = [];
  });

  it('queues on the lead transaction and delivers on the next drain', async () => {
    expect(api.app.get(WebhookQueue).status().driver).toBe('off');

    const lead = await createLead('Queued Kamath', '9876505101');
    const waiting = await rowFor(lead.id);
    expect(waiting).toMatchObject({
      eventType: 'lead.created',
      status: 'pending',
      attempts: 0,
      url: 'https://hooks.vaani.test/outbox',
    });
    // Nothing leaves the building until a drain runs.
    expect(posted).toEqual([]);

    const report = await outbox.drainOnce();
    expect(report).toMatchObject({ claimed: 1, delivered: 1, retrying: 0, dead: 0 });

    const sent = posted[0];
    expect(sent?.url).toBe('https://hooks.vaani.test/outbox');
    expect(sent?.headers['x-vaani-event']).toBe('lead.created');
    expect(sent?.headers['x-vaani-attempt']).toBe('1');
    expect(sent?.headers['x-vaani-delivery-id']).toBe(waiting?.id);
    const eventId = sent?.headers['x-vaani-event-id'];
    expect(eventId).toMatch(/^[0-9a-f-]{36}$/);

    const body = JSON.parse(sent?.body ?? '{}') as {
      id: string;
      event: string;
      occurredAt: string;
      data: { lead: { id: string; name: string; phoneE164: string } };
    };
    expect(body.id).toBe(eventId);
    expect(body.event).toBe('lead.created');
    expect(Number.isNaN(Date.parse(body.occurredAt))).toBe(false);
    expect(body.data.lead).toMatchObject({ id: lead.id, name: 'Queued Kamath' });
    expect(sent?.headers['x-vaani-signature']).toBe(
      `sha256=${signPayload(endpoint.secret, sent?.body ?? '')}`,
    );

    expect(await rowFor(lead.id)).toBeUndefined();
    const logged = await adminQuery<{
      attempt: number;
      status_code: number | null;
      error: string;
      lead_id: string;
    }>(
      `SELECT attempt, status_code, error, lead_id FROM webhook_deliveries
       WHERE organization_id = $1 AND endpoint_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id, endpoint.id],
    );
    expect(logged[0]).toMatchObject({
      attempt: 1,
      status_code: 200,
      error: null,
      lead_id: lead.id,
    });

    const refreshed = await owner.agent.get('/api/v1/webhooks');
    const rows = refreshed.body as WebhookEndpointRow[];
    expect(rows[0]).toMatchObject({ failureCount: 0 });
    expect(rows[0]?.lastSuccessAt).not.toBeNull();
  });

  it('queues nothing when the lead transaction rolls back', async () => {
    const lead = await createLead('Rolled Back Rana', '9876505102');
    const before = await queue();

    const duplicate = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Rolled Back Rana',
      phone: '9876505102',
      source: 'manual',
    });
    expect(duplicate.status).toBe(409);

    const after = await queue();
    expect(after.items.length).toBe(before.items.length);
    expect(after.items.some((item) => item.leadId === duplicate.body?.id)).toBe(false);
  });

  it('backs off and retries a receiver that answers 500', async () => {
    const lead = await createLead('Retried Shetty', '9876505103');
    receiver = 'reject';

    const first = await outbox.drainOnce();
    expect(first).toMatchObject({ claimed: 1, delivered: 0, retrying: 1, dead: 0 });

    const waiting = await rowFor(lead.id);
    expect(waiting).toMatchObject({ status: 'retrying', attempts: 1, lastError: 'HTTP 500' });
    expect(new Date(waiting?.nextAttemptAt ?? 0).getTime()).toBeGreaterThan(Date.now() + 15_000);

    // Still not due: the drain must leave it alone rather than hammer the receiver.
    posted = [];
    expect(await outbox.drainOnce()).toMatchObject({ claimed: 0 });
    expect(posted).toEqual([]);

    await makeDue();
    receiver = 'accept';
    const second = await outbox.drainOnce();
    expect(second).toMatchObject({ claimed: 1, delivered: 1 });

    expect(await rowFor(lead.id)).toBeUndefined();
    const logged = await adminQuery<{ attempt: number; error: string | null }>(
      `SELECT attempt, error FROM webhook_deliveries
       WHERE organization_id = $1 AND endpoint_id = $2 AND event_type = 'lead.created'
         AND payload->'data'->'lead'->>'id' = $3
       ORDER BY attempt`,
      [owner.org.id, endpoint.id, lead.id],
    );
    expect(logged).toEqual([
      { attempt: 1, error: 'HTTP 500' },
      { attempt: 2, error: null },
    ]);

    const refreshed = await owner.agent.get('/api/v1/webhooks');
    expect((refreshed.body as WebhookEndpointRow[])[0]).toMatchObject({ failureCount: 0 });
  });

  it('dead-letters after the last attempt and resends on an operator’s order', async () => {
    const ceiling = api.config.webhookMaxAttempts;
    api.config.webhookMaxAttempts = 2;
    try {
      const lead = await createLead('Deadletter Dubey', '9876505104');
      receiver = 'reject';

      expect(await outbox.drainOnce()).toMatchObject({ retrying: 1, dead: 0 });
      await makeDue();
      expect(await outbox.drainOnce()).toMatchObject({ claimed: 1, retrying: 0, dead: 1 });

      const dead = await rowFor(lead.id);
      expect(dead).toMatchObject({ status: 'dead', attempts: 2, lastError: 'HTTP 500' });

      const replay = await mutate(
        owner.agent,
        `/api/v1/webhooks/outbox/${dead?.id ?? 'missing'}/replay`,
      );
      expect(replay.status).toBe(200);
      expect(replay.body as WebhookOutboxRow).toMatchObject({ status: 'pending', attempts: 0 });

      posted = [];
      receiver = 'accept';
      expect(await outbox.drainOnce()).toMatchObject({ delivered: 1 });
      expect(JSON.parse(posted[0]?.body ?? '{}')).toMatchObject({
        data: { lead: { id: lead.id } },
      });
      expect(await rowFor(lead.id)).toBeUndefined();

      const audited = await adminQuery<{ action: string }>(
        `SELECT action FROM audit_logs WHERE organization_id = $1
         AND action = 'integrations.webhook_replayed' LIMIT 1`,
        [owner.org.id],
      );
      expect(audited[0]?.action).toBe('integrations.webhook_replayed');

      const missing = await mutate(
        owner.agent,
        '/api/v1/webhooks/outbox/00000000-0000-4000-8000-000000000000/replay',
      );
      expect(missing.status).toBe(404);
    } finally {
      api.config.webhookMaxAttempts = ceiling;
    }
  });

  it('reclaims the lease of a worker that died mid-delivery', async () => {
    const lead = await createLead('Crashed Joshi', '9876505105');
    await adminQuery(
      `UPDATE webhook_outbox SET status = 'delivering', locked_at = now() - interval '2 hours'
       WHERE organization_id = $1 AND lead_id = $2`,
      [owner.org.id, lead.id],
    );

    receiver = 'accept';
    expect(await outbox.drainOnce()).toMatchObject({ claimed: 1, delivered: 1 });
    expect(await rowFor(lead.id)).toBeUndefined();
    expect(posted[0]?.headers['x-vaani-attempt']).toBe('1');
  });

  it('waits rather than burning attempts while an endpoint is switched off', async () => {
    const lead = await createLead('Paused Pillai', '9876505106');
    await adminQuery('UPDATE webhook_endpoints SET is_active = false WHERE id = $1', [endpoint.id]);
    try {
      expect(await outbox.drainOnce()).toMatchObject({ claimed: 0 });
      expect(posted).toEqual([]);
      expect(await rowFor(lead.id)).toMatchObject({ status: 'pending', attempts: 0 });

      await adminQuery('UPDATE webhook_endpoints SET is_active = true WHERE id = $1', [
        endpoint.id,
      ]);
      expect(await outbox.drainOnce()).toMatchObject({ claimed: 1, delivered: 1 });
      expect(await rowFor(lead.id)).toBeUndefined();
    } finally {
      await adminQuery('UPDATE webhook_endpoints SET is_active = true WHERE id = $1', [
        endpoint.id,
      ]);
    }
  });

  it('fails a delivery closed when the stored secret cannot be opened', async () => {
    // A second endpoint, then its row is resealed under another workspace's context — the
    // exact shape of a row copied across tenants, which the AAD makes undecryptable.
    const created = await mutate(owner.agent, '/api/v1/webhooks').send({
      url: 'https://hooks.vaani.test/copied-row',
      eventTypes: ['lead.created'],
    });
    expect(created.status).toBe(201);
    const copied = created.body as WebhookEndpointRow & { secret: string };
    await adminQuery('UPDATE webhook_endpoints SET secret = $2 WHERE id = $1', [
      copied.id,
      api.app.get(CredentialsService).encryptWebhookSecret(stranger.org.id, copied.secret),
    ]);

    try {
      const lead = await createLead('Unreadable Bhat', '9876505111');
      receiver = 'accept';
      posted = [];

      const report = await outbox.drainOnce();
      // Both endpoints wanted the event; only the one whose secret opens was called.
      expect(report).toMatchObject({ claimed: 2, delivered: 1, retrying: 1 });
      expect(posted.map((sent) => sent.url)).toEqual(['https://hooks.vaani.test/outbox']);

      const logged = await adminQuery<{ status_code: number | null; error: string }>(
        `SELECT status_code, error FROM webhook_deliveries
         WHERE organization_id = $1 AND endpoint_id = $2 ORDER BY created_at DESC LIMIT 1`,
        [owner.org.id, copied.id],
      );
      expect(logged[0]).toEqual({ status_code: null, error: 'credential_unreadable' });

      const queued = await adminQuery<{ status: string; last_error: string }>(
        `SELECT status, last_error FROM webhook_outbox
         WHERE organization_id = $1 AND endpoint_id = $2 AND lead_id = $3`,
        [owner.org.id, copied.id, lead.id],
      );
      expect(queued[0]).toMatchObject({
        status: 'retrying',
        last_error: 'credential_unreadable',
      });
    } finally {
      const removed = await owner.agent
        .delete(`/api/v1/webhooks/${copied.id}`)
        .set('x-csrf-token', csrfOf(owner.agent));
      expect(removed.status).toBe(204);
    }
  });

  it('refuses to let an erased lead leave through the queue', async () => {
    const lead = await createLead('Erased Before Send', '9876505107');
    const raised = await mutate(owner.agent, '/api/v1/data/erasure-requests').send({
      leadId: lead.id,
      reason: 'The customer withdrew consent and asked to be forgotten.',
    });
    expect(raised.status).toBe(201);
    const requestRow = raised.body as ErasureRequestRow;

    expect(await rowFor(lead.id)).toMatchObject({ status: 'pending' });

    const approved = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${requestRow.id}/approve`,
    );
    expect(approved.status).toBe(200);

    receiver = 'accept';
    posted = [];
    expect(await outbox.drainOnce()).toMatchObject({ claimed: 0 });
    expect(posted).toEqual([]);

    const left = await adminQuery<{ total: string }>(
      'SELECT count(*)::text AS total FROM webhook_outbox WHERE lead_id = $1',
      [lead.id],
    );
    expect(left[0]?.total).toBe('0');

    const audited = await adminQuery<{ metadata: { queuedEventsCancelled?: number } }>(
      `SELECT metadata FROM audit_logs WHERE organization_id = $1
       AND action = 'data.erasure_completed' ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audited[0]?.metadata.queuedEventsCancelled).toBeGreaterThanOrEqual(1);
  });

  it('keeps the attempt record but redacts a logged payload once the lead is erased', async () => {
    const lead = await createLead('Redacted Ranganathan', '9876505110');

    receiver = 'reject';
    expect(await outbox.drainOnce()).toMatchObject({ claimed: 1, retrying: 1 });
    await makeDue();
    receiver = 'accept';
    expect(await outbox.drainOnce()).toMatchObject({ claimed: 1, delivered: 1 });

    const deliveries = async () =>
      adminQuery<{
        id: string;
        attempt: number;
        status_code: number | null;
        error: string | null;
        payload: Record<string, unknown>;
      }>(
        `SELECT id, attempt, status_code, error, payload FROM webhook_deliveries
         WHERE organization_id = $1 AND lead_id = $2 ORDER BY attempt`,
        [owner.org.id, lead.id],
      );

    const before = await deliveries();
    expect(before.map((row) => [row.attempt, row.status_code, row.error])).toEqual([
      [1, 500, 'HTTP 500'],
      [2, 200, null],
    ]);
    expect(JSON.stringify(before[0]?.payload)).toContain('Redacted Ranganathan');

    const raised = await mutate(owner.agent, '/api/v1/data/erasure-requests').send({
      leadId: lead.id,
      reason: 'The customer asked to be forgotten, after the events had already been sent.',
    });
    expect(raised.status).toBe(201);

    const approved = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${(raised.body as ErasureRequestRow).id}/approve`,
    );
    expect(approved.status).toBe(200);

    const after = await deliveries();
    expect(after).toHaveLength(2);
    expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());

    // Same rows, same attempt facts, no copy of the person left inside them.
    expect(after.map((row) => [row.attempt, row.status_code, row.error])).toEqual([
      [1, 500, 'HTTP 500'],
      [2, 200, null],
    ]);
    const kept = JSON.stringify(after.map((row) => row.payload));
    expect(kept).not.toContain('Redacted Ranganathan');
    expect(kept).not.toContain('9876505110');
    expect(after[0]?.payload).toMatchObject({
      redactedBecause: 'data.erasure_completed',
      leadId: lead.id,
      eventType: 'lead.created',
    });
    expect(Date.parse(String(after[0]?.payload.redactedAt ?? ''))).not.toBeNaN();

    const audited = await adminQuery<{ metadata: { deliveryLogsRedacted?: number } }>(
      `SELECT metadata FROM audit_logs WHERE organization_id = $1
       AND action = 'data.erasure_completed' ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audited[0]?.metadata.deliveryLogsRedacted).toBe(2);

    // Rows already carrying a marker are left alone, so a repeated erasure cannot
    // rewrite history or double-count the redaction.
    const stillOpen = await adminQuery<{ id: string }>(
      `SELECT id FROM webhook_deliveries
       WHERE organization_id = $1 AND lead_id = $2 AND NOT payload ? 'redactedAt'`,
      [owner.org.id, lead.id],
    );
    expect(stillOpen).toEqual([]);
  });

  it('keeps the queue inside its workspace and away from API keys', async () => {
    await createLead('Owner Only Menon', '9876505108');

    const foreign = await stranger.agent.get('/api/v1/webhooks/outbox');
    expect(foreign.status).toBe(200);
    expect(foreign.body as WebhookOutboxList).toMatchObject({ items: [], counts: {} });

    const issued = await mutate(owner.agent, '/api/v1/api-keys').send({
      name: 'Queue probe',
      scopes: ['leads:read'],
      expiresInDays: 30,
    });
    expect(issued.status).toBe(201);
    const token = (issued.body as CreatedApiKey).token;
    const withKey = await request(api.app.getHttpServer())
      .get('/api/v1/webhooks/outbox')
      .set('authorization', `Bearer ${token}`);
    expect(withKey.status).toBe(403);

    const listed = await queue();
    expect(listed.items.every((item) => item.url === 'https://hooks.vaani.test/outbox')).toBe(true);
    expect(listed.items.every((item) => !JSON.stringify(item).includes(endpoint.secret))).toBe(
      true,
    );
  });

  it('doubles the backoff and never past an hour', () => {
    expect(backoffSeconds(30, 1)).toBe(30);
    expect(backoffSeconds(30, 2)).toBe(60);
    expect(backoffSeconds(30, 5)).toBe(480);
    expect(backoffSeconds(30, 8)).toBe(3600);
    expect(backoffSeconds(30, 40)).toBe(3600);
  });
});
