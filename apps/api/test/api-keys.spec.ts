// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash } from 'node:crypto';
import request from 'supertest';
import type {
  ApiKeyRow,
  ApiKeyScope,
  AuthResponse,
  CreatedApiKey,
  LeadDetail,
  Paginated,
  TaskRow,
} from '@vaani/shared';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  freshAgent,
  latestToken,
  mutate,
  type Api,
  type CookieAgent,
  type Workspace,
} from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function inHours(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

describe('phase 5B: tenant API keys', () => {
  const suffix = Date.now().toString(36);
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let agent: { jar: CookieAgent; id: string };
  let lead: LeadDetail;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Key Owner', 'key-owner');
    stranger = await createWorkspace(api, 'Key Stranger', 'key-stranger');

    const email = `key-agent.${suffix}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName: 'North',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Key Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    agent = { jar, id: (accepted.body as AuthResponse).user.id };

    const created = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Key Test Lead',
      phone: '9876503101',
      ownerUserId: agent.id,
    });
    expect(created.status).toBe(201);
    lead = created.body as LeadDetail;
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function issueKey(
    scopes: ApiKeyScope[],
    name = 'Integration',
    from: Workspace = owner,
  ): Promise<CreatedApiKey> {
    const response = await mutate(from.agent, '/api/v1/api-keys').send({
      name,
      scopes,
      expiresInDays: 30,
    });
    expect(response.status).toBe(201);
    return response.body as CreatedApiKey;
  }

  function using(token: string) {
    const server = api.app.getHttpServer();
    const auth = (req: request.Test) => req.set('authorization', `Bearer ${token}`);
    return {
      get: (path: string) => auth(request(server).get(path)),
      post: (path: string) => auth(request(server).post(path)),
      patch: (path: string) => auth(request(server).patch(path)),
    };
  }

  it('issues a key once, stores only its hash and audits it', async () => {
    const denied = await mutate(agent.jar, '/api/v1/api-keys').send({
      name: 'Agents cannot do this',
      scopes: ['leads:read'],
    });
    expect(denied.status).toBe(403);

    const issued = await issueKey(['leads:read', 'tasks:read'], 'Zapier sync');
    expect(issued.token.startsWith('vka_')).toBe(true);
    expect(issued.token.length).toBeGreaterThan(40);
    expect(issued.key.prefix).toBe(issued.token.slice(0, issued.key.prefix.length));
    expect(issued.key).toMatchObject({
      name: 'Zapier sync',
      scopes: ['leads:read', 'tasks:read'],
      revokedAt: null,
      createdByName: 'Key Owner',
    });

    const stored = (
      await adminQuery<{ key_hash: string; key_prefix: string; scopes: string[] }>(
        'SELECT key_hash, key_prefix, scopes FROM api_keys WHERE id = $1',
        [issued.key.id],
      )
    )[0];
    expect(stored?.key_hash).toBe(sha256Hex(issued.token));
    expect(stored?.key_hash).not.toContain(issued.token);
    expect(stored?.key_prefix).toBe(issued.token.slice('vka_'.length, 'vka_'.length + 8));
    expect(stored?.scopes).toEqual(['leads:read', 'tasks:read']);

    const list = await owner.agent.get('/api/v1/api-keys');
    expect(list.status).toBe(200);
    const rows = list.body as ApiKeyRow[];
    expect(rows.some((row) => row.id === issued.key.id)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(issued.token);
    expect(rows[0]).not.toHaveProperty('keyHash');

    const audit = await adminQuery<{ action: string; metadata: unknown }>(
      `SELECT action, metadata FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id, issued.key.id],
    );
    expect(audit[0]?.action).toBe('api_key.created');
    expect(JSON.stringify(audit[0]?.metadata)).not.toContain(issued.token);

    const noScopes = await mutate(owner.agent, '/api/v1/api-keys').send({
      name: 'Nothing allowed',
      scopes: [],
    });
    expect(noScopes.status).toBe(422);
    const badScope = await mutate(owner.agent, '/api/v1/api-keys').send({
      name: 'Made up',
      scopes: ['leads:delete'],
    });
    expect(badScope.status).toBe(422);
  });

  it('uses the key as a bearer identity and keeps every other route closed', async () => {
    const issued = await issueKey(['leads:read'], 'Read-only');
    const client = using(issued.token);

    const list = await client.get('/api/v1/leads');
    expect(list.status).toBe(200);
    const page = list.body as Paginated<LeadDetail>;
    expect(page.items.some((row) => row.id === lead.id)).toBe(true);

    const detail = await client.get(`/api/v1/leads/${lead.id}`);
    expect(detail.status).toBe(200);

    const tasks = await client.get('/api/v1/tasks');
    expect(tasks.status).toBe(403);
    expect(tasks.body.error.code).toBe('FORBIDDEN');

    const createLead = await client.post('/api/v1/leads').send({
      name: 'No write scope',
      phone: '9876503102',
    });
    expect(createLead.status).toBe(403);

    const reports = await client.get('/api/v1/dashboards/operations');
    expect(reports.status).toBe(403);

    const managesKeys = await client.get('/api/v1/api-keys');
    expect(managesKeys.status).toBe(403);

    const me = await client.get('/api/v1/auth/me');
    expect(me.status).toBe(403);

    const unknown = await using('vka_not-a-real-key').get('/api/v1/leads');
    expect(unknown.status).toBe(401);

    const used = (
      await adminQuery<{ last_used_at: Date | null }>(
        'SELECT last_used_at FROM api_keys WHERE id = $1',
        [issued.key.id],
      )
    )[0];
    expect(used?.last_used_at).not.toBeNull();
  });

  it('lets a write-scoped key create leads and tasks as its creator', async () => {
    const issued = await issueKey(['leads:read', 'leads:write', 'tasks:write'], 'Inbound sync');
    const client = using(issued.token);

    const created = await client.post('/api/v1/leads').send({
      name: 'Inbound From Key',
      phone: '9876503103',
    });
    expect(created.status).toBe(201);
    expect((created.body as LeadDetail).name).toBe('Inbound From Key');

    const task = await client.post('/api/v1/tasks').send({
      title: 'Call the inbound lead',
      dueAt: inHours(24),
    });
    expect(task.status).toBe(201);
    expect((task.body as TaskRow).assignedUserId).toBe(owner.auth.user.id);

    const view = await client.get('/api/v1/tasks');
    expect(view.status).toBe(403);

    const audit = await adminQuery<{ actor_email: string }>(
      `SELECT actor_email FROM audit_logs
       WHERE organization_id = $1 AND action = 'task.created' AND entity_id = $2`,
      [owner.org.id, (task.body as TaskRow).id],
    );
    expect(audit[0]?.actor_email).toBe(owner.email);
  });

  it('stops revoked, expired and cross-tenant keys', async () => {
    const issued = await issueKey(['leads:read'], 'Short lived');

    const revoked = await mutate(owner.agent, `/api/v1/api-keys/${issued.key.id}/revoke`);
    expect(revoked.status).toBe(200);
    expect((revoked.body as ApiKeyRow).revokedAt).not.toBeNull();
    expect((await using(issued.token).get('/api/v1/leads')).status).toBe(401);

    const again = await mutate(owner.agent, `/api/v1/api-keys/${issued.key.id}/revoke`);
    expect(again.status).toBe(200);

    const expired = await issueKey(['leads:read'], 'Already expired');
    await adminQuery(`UPDATE api_keys SET expires_at = now() - interval '1 day' WHERE id = $1`, [
      expired.key.id,
    ]);
    expect((await using(expired.token).get('/api/v1/leads')).status).toBe(401);

    const crossTenant = await mutate(stranger.agent, `/api/v1/api-keys/${expired.key.id}/revoke`);
    expect(crossTenant.status).toBe(404);

    const strangerLead = await mutate(stranger.agent, '/api/v1/leads').send({
      name: 'Stranger Lead',
      phone: '9876503104',
    });
    expect(strangerLead.status).toBe(201);
    const strangerKey = await issueKey(['leads:read'], 'Stranger key', stranger);
    const strangerList = await using(strangerKey.token).get('/api/v1/leads');
    expect(strangerList.status).toBe(200);
    const strangerPage = strangerList.body as Paginated<LeadDetail>;
    expect(strangerPage.items.map((row) => row.id)).toEqual([(strangerLead.body as LeadDetail).id]);

    const ownerList = await using(issued.token).get('/api/v1/leads');
    expect(ownerList.status).toBe(401);
  });

  it('suspends a member’s keys the moment their membership stops', async () => {
    const issued = await issueKey(['leads:read'], 'Before suspension');
    expect((await using(issued.token).get('/api/v1/leads')).status).toBe(200);

    await adminQuery(
      `UPDATE organization_members SET status = 'suspended'
       WHERE organization_id = $1 AND user_id = $2`,
      [owner.org.id, owner.auth.user.id],
    );
    expect((await using(issued.token).get('/api/v1/leads')).status).toBe(401);
  });
});
