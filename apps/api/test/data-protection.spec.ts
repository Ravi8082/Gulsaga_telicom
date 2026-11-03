// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import {
  type AuthResponse,
  type CallDetail,
  type CreatedApiKey,
  type ErasureRequestRow,
  type ErasureResult,
  type LeadDetail,
  type OrganizationDataExport,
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
  type CookieAgent,
  type Workspace,
} from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

interface Teammate {
  jar: CookieAgent;
  id: string;
}

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

describe('phase 5C: data export and right-to-erasure', () => {
  const suffix = Date.now().toString(36);
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let agent: Teammate;
  let exportLead: LeadDetail;
  let eraseLead: LeadDetail;
  let rejectLead: LeadDetail;
  let eraseRecordingKey: string | null = null;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Data Owner', 'data-owner');
    stranger = await createWorkspace(api, 'Data Stranger', 'data-stranger');

    const email = `data-agent.${suffix}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName: 'North',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Asha Verma',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    agent = { jar, id: (accepted.body as AuthResponse).user.id };

    exportLead = await createLead('Exportable Sharma', '9876504101', {
      email: 'exportable@vaani.test',
      city: 'Pune',
      ownerUserId: agent.id,
    });
    eraseLead = await createLead('Erased Iyer', '9876504102', {
      email: 'erased.iyer@vaani.test',
      city: 'Chennai',
      ownerUserId: agent.id,
    });
    rejectLead = await createLead('Rejected Dutta', '9876504103', {
      city: 'Kolkata',
      ownerUserId: agent.id,
    });

    const activity = await mutate(agent.jar, `/api/v1/leads/${eraseLead.id}/activities`).send({
      kind: 'note',
      summary: 'Customer asked us to forget them',
    });
    expect(activity.status).toBe(200);

    const task = await mutate(owner.agent, '/api/v1/tasks').send({
      title: 'Delete the paper file',
      dueAt: pastIso(60),
      leadId: eraseLead.id,
    });
    expect(task.status).toBe(201);

    const call = await mutate(agent.jar, '/api/v1/calls').send({
      leadId: eraseLead.id,
      direction: 'outbound',
      startedAt: pastIso(30),
      endedAt: pastIso(28),
      durationSeconds: 120,
      outcome: 'interested',
    });
    expect(call.status).toBe(201);
    const callId = (call.body as CallDetail).id;

    const message = await mutate(agent.jar, '/api/v1/follow-ups').send({
      leadId: eraseLead.id,
      channel: 'email',
      subject: 'Following up',
      body: 'Thanks for your time today.',
    });
    expect(message.status).toBe(201);

    const uploaded = await agent.jar
      .put(`/api/v1/calls/${callId}/recording`)
      .set('x-csrf-token', csrfOf(agent.jar))
      .set('content-type', 'audio/mpeg')
      .set('x-recording-consent', 'confirmed')
      .send(Buffer.from('ID3-test-audio-bytes-not-a-real-recording'));
    expect(uploaded.status).toBe(200);
    const stored = await adminQuery<{ storage_key: string }>(
      'SELECT storage_key FROM call_recordings WHERE call_id = $1',
      [callId],
    );
    eraseRecordingKey = stored[0]?.storage_key ?? null;
    expect(eraseRecordingKey).not.toBeNull();
    if (eraseRecordingKey) {
      const file = await fs.stat(path.join(api.config.recordingDir, eraseRecordingKey));
      expect(file.isFile()).toBe(true);
    }

    const webhook = await mutate(owner.agent, '/api/v1/webhooks').send({
      url: 'https://hooks.vaani.test/crm',
      eventTypes: ['lead.created'],
    });
    expect(webhook.status).toBe(201);
  }, 180_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function createLead(
    name: string,
    phone: string,
    extra: Record<string, unknown>,
  ): Promise<LeadDetail> {
    const response = await mutate(owner.agent, '/api/v1/leads').send({ name, phone, ...extra });
    expect(response.status).toBe(201);
    return response.body as LeadDetail;
  }

  async function issueKey(): Promise<CreatedApiKey> {
    const response = await mutate(owner.agent, '/api/v1/api-keys').send({
      name: 'Export probe',
      scopes: ['leads:read', 'reports:read'],
      expiresInDays: 30,
    });
    expect(response.status).toBe(201);
    return response.body as CreatedApiKey;
  }

  it('exports the workspace as a JSON download without any credentials', async () => {
    const issued = await issueKey();

    const response = await owner.agent.get('/api/v1/data/export');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="vaani-export-.*\.json"$/,
    );
    expect(response.headers['cache-control']).toBe('private, no-store');

    const bundle = response.body as OrganizationDataExport;
    expect(bundle.meta.version).toBe(2);
    expect(bundle.meta.organizationId).toBe(owner.org.id);
    expect(bundle.meta.truncated).toEqual([]);
    expect(bundle.organization).toMatchObject({ id: owner.org.id });

    const names = bundle.leads.map((lead) => lead.name);
    expect(names).toContain('Exportable Sharma');
    expect(bundle.teams.map((team) => team.name)).toContain('North');
    expect(bundle.members.map((member) => member.full_name)).toContain('Asha Verma');
    expect(bundle.members.length).toBeGreaterThanOrEqual(2);
    expect(bundle.pipelines.length).toBeGreaterThan(0);
    expect(bundle.stages.length).toBeGreaterThan(0);
    expect(typeof bundle.retention?.recording_days).toBe('number');

    const exportedLead = bundle.leads.find((lead) => lead.name === 'Exportable Sharma');
    expect(exportedLead).toMatchObject({ phone: '9876504101', city: 'Pune' });
    expect(bundle.auditLogs.length).toBeGreaterThan(0);

    // Secrets and internal object paths never enter the bundle.
    const text = JSON.stringify(bundle);
    expect(text).not.toContain('password_hash');
    expect(text).not.toContain('key_hash');
    expect(text).not.toContain('storage_key');
    expect(text).not.toContain('"secret"');
    expect(text).not.toContain(issued.token);
    expect(bundle.apiKeys[0]).toMatchObject({ name: 'Export probe' });
    expect(bundle.webhooks[0]).toMatchObject({ url: 'https://hooks.vaani.test/crm' });

    // Hosted forms are exported for continuity, but the public token is a credential.
    for (const form of bundle.leadForms) expect(form).not.toHaveProperty('token');
    for (const submission of bundle.leadFormSubmissions) {
      expect(submission).not.toHaveProperty('token');
    }

    const audit = await adminQuery<{ metadata: { rows: number; truncated: unknown[] } }>(
      `SELECT metadata FROM audit_logs WHERE organization_id = $1 AND action = 'data.exported'
       ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audit[0]?.metadata.truncated).toEqual([]);
    expect(audit[0]?.metadata.rows).toBeGreaterThan(0);
  });

  it('refuses the export to a caller without data.export', async () => {
    const denied = await agent.jar.get('/api/v1/data/export');
    expect(denied.status).toBe(403);

    const issued = await issueKey();
    const withKey = await request(api.app.getHttpServer())
      .get('/api/v1/data/export')
      .set('authorization', `Bearer ${issued.token}`);
    expect(withKey.status).toBe(403);
  });

  it('lets a member raise an erasure request and keeps one open request per lead', async () => {
    const raised = await mutate(agent.jar, '/api/v1/data/erasure-requests').send({
      leadId: eraseLead.id,
      reason: 'The customer withdrew consent and asked to be forgotten.',
    });
    expect(raised.status).toBe(201);
    const erasure = raised.body as ErasureRequestRow;
    expect(erasure).toMatchObject({
      leadId: eraseLead.id,
      leadName: 'Erased Iyer',
      status: 'pending',
      requestedByName: 'Asha Verma',
      decidedByName: null,
      completedAt: null,
    });

    const duplicate = await mutate(agent.jar, '/api/v1/data/erasure-requests').send({
      leadId: eraseLead.id,
      reason: 'Asked a second time through a different channel.',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('ERASURE_PENDING');

    const tooShort = await mutate(agent.jar, '/api/v1/data/erasure-requests').send({
      leadId: rejectLead.id,
      reason: 'abc',
    });
    expect(tooShort.status).toBe(422);

    const foreign = await mutate(stranger.agent, '/api/v1/data/erasure-requests').send({
      leadId: eraseLead.id,
      reason: 'Someone from another company tries here.',
    });
    expect(foreign.status).toBe(404);

    const queueDenied = await agent.jar.get('/api/v1/data/erasure-requests');
    expect(queueDenied.status).toBe(403);

    const queue = await owner.agent.get('/api/v1/data/erasure-requests');
    expect(queue.status).toBe(200);
    const rows = queue.body as ErasureRequestRow[];
    expect(rows.map((row) => row.id)).toContain(erasure.id);
    expect(rows[0]?.status).toBe('pending');
  });

  it('erases the lead and every record hanging off it when an owner approves', async () => {
    const listed = await owner.agent.get('/api/v1/data/erasure-requests');
    const pending = (listed.body as ErasureRequestRow[]).find(
      (row) => row.status === 'pending' && row.leadId === eraseLead.id,
    );
    if (!pending) throw new Error('the pending erasure request is missing');

    // system (lead created), note, call and the follow-up email.
    const kinds = await adminQuery<{ kind: string }>(
      'SELECT kind FROM lead_activities WHERE lead_id = $1 ORDER BY kind',
      [eraseLead.id],
    );
    expect(kinds.map((row) => row.kind)).toEqual(['call', 'email', 'note', 'system']);

    const approved = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${pending.id}/approve`,
    );
    expect(approved.status).toBe(200);
    const result = approved.body as ErasureResult;
    expect(result.request).toMatchObject({
      id: pending.id,
      status: 'completed',
      leadName: null,
      decidedByName: 'Data Owner',
      completedAt: expect.any(String),
    });
    expect(result.removed).toMatchObject({
      activities: kinds.length,
      calls: 1,
      recordings: 1,
      followUps: 1,
      tasks: 1,
      campaignLinks: 0,
    });

    const gone = await agent.jar.get(`/api/v1/leads/${eraseLead.id}`);
    expect(gone.status).toBe(404);

    const left = await adminQuery<{ remaining: string }>(
      `SELECT (
         (SELECT count(*) FROM lead_activities WHERE lead_id = $1) +
         (SELECT count(*) FROM calls WHERE lead_id = $1) +
         (SELECT count(*) FROM call_recordings WHERE organization_id = $2) +
         (SELECT count(*) FROM follow_up_messages WHERE lead_id = $1) +
         (SELECT count(*) FROM tasks WHERE lead_id = $1)
       )::text AS remaining`,
      [eraseLead.id, owner.org.id],
    );
    expect(left[0]?.remaining).toBe('0');

    if (eraseRecordingKey) {
      await expect(
        fs.stat(path.join(api.config.recordingDir, eraseRecordingKey)),
      ).rejects.toThrow();
    }

    const secondDecision = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${pending.id}/reject`,
    ).send({ note: 'Too late.' });
    expect(secondDecision.status).toBe(409);

    const outsider = await mutate(
      stranger.agent,
      `/api/v1/data/erasure-requests/${pending.id}/approve`,
    );
    expect(outsider.status).toBe(404);

    const audit = await adminQuery<{ action: string }>(
      `SELECT action FROM audit_logs WHERE organization_id = $1
       AND action IN ('data.erasure_requested','data.erasure_completed')`,
      [owner.org.id],
    );
    expect(audit.map((row) => row.action).sort()).toEqual([
      'data.erasure_completed',
      'data.erasure_requested',
    ]);
    const withNames = await adminQuery<{ id: string }>(
      `SELECT id FROM audit_logs WHERE organization_id = $1
       AND action = 'data.erasure_completed' AND metadata->>'leadName' IS NOT NULL`,
      [owner.org.id],
    );
    expect(withNames).toEqual([]);
  });

  it('rejects a request without touching the lead and allows a fresh request', async () => {
    const raised = await mutate(owner.agent, '/api/v1/data/erasure-requests').send({
      leadId: rejectLead.id,
      reason: 'Marketing wants this lead deleted immediately.',
    });
    expect(raised.status).toBe(201);
    const erasure = raised.body as ErasureRequestRow;

    const rejected = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${erasure.id}/reject`,
    ).send({ note: 'The lead is still under an active contract.' });
    expect(rejected.status).toBe(200);
    expect(rejected.body as ErasureRequestRow).toMatchObject({
      id: erasure.id,
      status: 'rejected',
      leadName: 'Rejected Dutta',
      decisionNote: 'The lead is still under an active contract.',
      decidedByName: 'Data Owner',
      completedAt: null,
    });

    const stillThere = await owner.agent.get(`/api/v1/leads/${rejectLead.id}`);
    expect(stillThere.status).toBe(200);

    const again = await mutate(owner.agent, '/api/v1/data/erasure-requests').send({
      leadId: rejectLead.id,
      reason: 'The contract ended, please erase this customer now.',
    });
    expect(again.status).toBe(201);

    const unknown = await mutate(owner.agent, '/api/v1/data/erasure-requests/nope/approve');
    expect(unknown.status).toBe(400);
  });

  it('keeps the queue and the export scoped to one workspace', async () => {
    const foreignQueue = await stranger.agent.get('/api/v1/data/erasure-requests');
    expect(foreignQueue.status).toBe(200);
    expect(foreignQueue.body).toEqual([]);

    const foreignExport = await stranger.agent.get('/api/v1/data/export');
    expect(foreignExport.status).toBe(200);
    const bundle = foreignExport.body as OrganizationDataExport;
    expect(bundle.leads).toEqual([]);
    expect(bundle.meta.organizationId).toBe(stranger.org.id);
  });
});
