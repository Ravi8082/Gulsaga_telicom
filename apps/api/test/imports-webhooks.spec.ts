// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  AuthResponse,
  ImportPreviewResult,
  ImportResult,
  LeadDetail,
  LeadRow,
  Paginated,
  WebhookEndpointRow,
} from '@vaani/shared';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  freshAgent,
  latestToken,
  mutate,
  type Api,
  type Workspace,
} from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

function remove(agent: ReturnType<typeof freshAgent>, path: string) {
  return agent.delete(path).set('x-csrf-token', csrfOf(agent));
}

describe('CSV import and outbound webhook endpoints', () => {
  let api: Api;
  let workspace: Workspace;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    workspace = await createWorkspace(api, 'Import Owner', 'import-owner');
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  it('previews a CSV, separating duplicates and invalid rows from importable ones', async () => {
    const response = await mutate(workspace.agent, '/api/v1/imports/preview').send({
      fileName: 'leads.csv',
      mapping: { name: 'name', phone: 'phone', city: 'city' },
      rows: [
        { name: 'Imported One', phone: '9876500099', city: 'Jaipur' },
        { name: 'Imported Duplicate', phone: '9876500099' },
        { name: 'Bad Phone', phone: '12345' },
      ],
    });
    expect(response.status).toBe(200);
    const preview = response.body as ImportPreviewResult;
    expect(preview.totalRows).toBe(3);
    expect(preview.importable).toBe(1);
    expect(preview.duplicatePhones).toBe(1);
    expect(preview.invalid).toBe(1);
    expect(preview.importId).toMatch(/^[0-9a-f-]{36}$/);
    expect(preview.sample).toEqual([{ name: 'Imported One', phone: '9876500099', city: 'Jaipur' }]);

    const committed = await mutate(
      workspace.agent,
      `/api/v1/imports/${preview.importId}/commit`,
    ).send({});
    expect(committed.status).toBe(200);
    const result = committed.body as ImportResult;
    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(1);

    const imported = await workspace.agent.get('/api/v1/leads?q=Imported');
    const page = imported.body as Paginated<LeadRow>;
    expect(page.total).toBe(1);
    expect(page.items[0]?.source).toBe('csv_import');
    expect(page.items[0]?.ownerUserId).toBe(workspace.auth.user.id);

    const again = await mutate(workspace.agent, `/api/v1/imports/${preview.importId}/commit`).send(
      {},
    );
    expect(again.status).toBe(409);
  });

  it('marks a phone that already exists in the workspace as a duplicate', async () => {
    const response = await mutate(workspace.agent, '/api/v1/imports/preview').send({
      fileName: 'repeat.csv',
      mapping: { name: 'name', phone: 'phone' },
      rows: [{ name: 'Already Here', phone: '9876500099' }],
    });
    expect(response.status).toBe(200);
    const preview = response.body as ImportPreviewResult;
    expect(preview.importable).toBe(0);
    expect(preview.duplicatePhones).toBe(1);
    expect(preview.issues[0]?.message).toMatch(/already exists/i);
  });

  it('stops an agent from importing on behalf of someone else', async () => {
    const email = `import-agent.${Date.now().toString(36)}@vaani.test`;
    const invited = await mutate(workspace.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Import Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    expect((accepted.body as AuthResponse).user.id).toBeTruthy();

    const blocked = await mutate(jar, '/api/v1/imports/preview').send({
      fileName: 'on-behalf.csv',
      mapping: { name: 'name', phone: 'phone' },
      rows: [{ name: 'For The Owner', phone: '9876500101' }],
      assignTo: workspace.auth.user.id,
    });
    expect(blocked.status).toBe(403);

    const own = await mutate(jar, '/api/v1/imports/preview').send({
      fileName: 'own.csv',
      mapping: { name: 'name', phone: 'phone' },
      rows: [{ name: 'Agent Import', phone: '9876500101' }],
    });
    expect(own.status).toBe(200);
    const preview = own.body as ImportPreviewResult;
    const committed = await mutate(jar, `/api/v1/imports/${preview.importId}/commit`).send({});
    expect(committed.status).toBe(200);
    expect((committed.body as ImportResult).imported).toBe(1);

    const mine = await jar.get('/api/v1/leads?q=Agent Import');
    expect((mine.body as Paginated<LeadRow>).items[0]?.name).toBe('Agent Import');
  });

  it('keeps webhook endpoints away from sales agents', async () => {
    const email = `hook-agent.${Date.now().toString(36)}@vaani.test`;
    await mutate(workspace.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
    });
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Hook Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);

    const blocked = await jar.get('/api/v1/webhooks');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
  });

  it('creates a webhook, returns the signing secret once and never lists it', async () => {
    const created = await mutate(workspace.agent, '/api/v1/webhooks').send({
      url: 'https://example.invalid/vaani',
      eventTypes: ['lead.created', 'lead.assigned'],
    });
    expect(created.status).toBe(201);
    const endpoint = created.body as WebhookEndpointRow & { secret: string };
    expect(endpoint.url).toBe('https://example.invalid/vaani');
    expect(endpoint.eventTypes).toEqual(['lead.created', 'lead.assigned']);
    expect(endpoint.secret.length).toBeGreaterThanOrEqual(24);

    const list = await workspace.agent.get('/api/v1/webhooks');
    expect(list.status).toBe(200);
    const rows = list.body as WebhookEndpointRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(endpoint.id);
    expect(rows[0]).not.toHaveProperty('secret');

    const deleted = await remove(workspace.agent, `/api/v1/webhooks/${endpoint.id}`);
    expect(deleted.status).toBe(204);
    const after = await workspace.agent.get('/api/v1/webhooks');
    expect(after.body).toEqual([]);
  });

  it('rotates the signing secret and shows it exactly once', async () => {
    const created = await mutate(workspace.agent, '/api/v1/webhooks').send({
      url: 'https://example.invalid/rotate',
      eventTypes: ['lead.created'],
    });
    expect(created.status).toBe(201);
    const endpoint = created.body as WebhookEndpointRow & { secret: string };

    const rotated = await mutate(
      workspace.agent,
      `/api/v1/webhooks/${endpoint.id}/rotate-secret`,
    ).send({});
    expect(rotated.status).toBe(200);
    const fresh = rotated.body as WebhookEndpointRow & { secret: string };
    expect(fresh.id).toBe(endpoint.id);
    expect(fresh.secret).not.toBe(endpoint.secret);
    expect(fresh.secret.length).toBeGreaterThanOrEqual(24);
    expect(fresh).not.toHaveProperty('secretCiphertext');

    // The database holds ciphertext, never the value the caller was shown.
    const stored = await adminQuery<{ secret: string }>(
      'SELECT secret FROM webhook_endpoints WHERE id = $1',
      [endpoint.id],
    );
    expect(stored[0]?.secret).toMatch(/^v1\./);
    expect(stored[0]?.secret).not.toContain(fresh.secret);

    const audit = await adminQuery<{ action: string }>(
      `SELECT action FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2
         AND action = 'integrations.webhook_secret_rotated'`,
      [workspace.org.id, endpoint.id],
    );
    expect(audit).toHaveLength(1);

    const list = await workspace.agent.get('/api/v1/webhooks');
    expect((list.body as WebhookEndpointRow[])[0]).not.toHaveProperty('secret');

    const deleted = await remove(workspace.agent, `/api/v1/webhooks/${endpoint.id}`);
    expect(deleted.status).toBe(204);
  });

  it('rejects http, IP-literal and localhost webhook URLs', async () => {
    for (const url of [
      'http://example.com/hook',
      'https://127.0.0.1/hook',
      'https://localhost/hook',
      'https://internal.local/hook',
    ]) {
      const response = await mutate(workspace.agent, '/api/v1/webhooks').send({
        url,
        eventTypes: ['lead.created'],
      });
      expect(response.status).toBe(422);
    }
  });
});
