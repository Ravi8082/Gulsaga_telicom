// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  AuthResponse,
  LeadBoard,
  LeadCounts,
  LeadDetail,
  LeadRow,
  Paginated,
  PipelineSummary,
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

function patch(agent: CookieAgent, path: string) {
  return agent.patch(path).set('x-csrf-token', csrfOf(agent));
}

describe('leads: create, timeline, board and role scope', () => {
  let api: Api;
  let owner: Workspace;
  let south: Workspace;
  let pipeline: PipelineSummary;
  let wonStageId: string;
  let leadA: LeadDetail;
  let leadB: LeadDetail;
  let leadC: LeadDetail;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Leads Owner', 'leads-owner');
    south = await createWorkspace(api, 'South Owner', 'leads-south');

    const response = await owner.agent.get('/api/v1/pipelines');
    expect(response.status).toBe(200);
    const first = (response.body as PipelineSummary[])[0];
    if (!first) throw new Error('a new workspace should have a default pipeline');
    pipeline = first;
    const won = pipeline.stages.find((stage) => stage.category === 'won');
    if (!won) throw new Error('the default pipeline has no won stage');
    wonStageId = won.id;
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function acceptInvite(
    slug: string,
    roleKey: 'agent' | 'team_lead',
    teamName: string,
    fullName: string,
  ): Promise<{ jar: CookieAgent; id: string }> {
    const email = `${slug}.${Date.now().toString(36)}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey,
      teamName,
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName,
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    return { jar, id: (accepted.body as AuthResponse).user.id };
  }

  it('starts with an empty lead list for a fresh workspace', async () => {
    const response = await owner.agent.get('/api/v1/leads');
    expect(response.status).toBe(200);
    expect((response.body as Paginated<LeadRow>).total).toBe(0);
  });

  it('creates a lead in the first default stage with a system timeline entry', async () => {
    const response = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Ananya Rao',
      phone: '9876543210',
      email: 'ananya@example.com',
      city: 'Pune',
      source: 'manual',
      priority: 'high',
      valuePaise: 250000,
      nextFollowUpAt: new Date().toISOString(),
    });
    expect(response.status).toBe(201);
    leadA = response.body as LeadDetail;
    expect(leadA.status).toBe('open');
    expect(leadA.stageName).toBe('New');
    expect(leadA.phoneE164).toBe('+919876543210');
    expect(leadA.ownerUserId).toBe(owner.auth.user.id);
    expect(leadA.valuePaise).toBe(250000);
    expect(leadA.activities.some((item) => item.summary.startsWith('Lead created'))).toBe(true);
  });

  it('rejects a duplicate phone in the same workspace and a non-Indian number', async () => {
    const duplicate = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Duplicate Person',
      phone: '9876543210',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const foreign = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Foreign Number',
      phone: '+14155552671',
    });
    expect(foreign.status).toBe(422);
    expect(foreign.body.error.details).toHaveProperty('phone');

    const short = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Short Number',
      phone: '12345',
    });
    expect(short.status).toBe(422);
  });

  it('searches by name and filters with the shared query schema', async () => {
    const found = await owner.agent.get(`/api/v1/leads?q=${encodeURIComponent('Ananya')}`);
    expect(found.status).toBe(200);
    const page = found.body as Paginated<LeadRow>;
    expect(page.total).toBe(1);
    expect(page.items[0]?.id).toBe(leadA.id);

    const missing = await owner.agent.get('/api/v1/leads?q=nobody-matches-this');
    expect((missing.body as Paginated<LeadRow>).total).toBe(0);

    const invalid = await owner.agent.get('/api/v1/leads?pageSize=1000');
    expect(invalid.status).toBe(422);
  });

  it('reports open, won, overdue and unassigned counts within scope', async () => {
    const response = await owner.agent.get('/api/v1/leads/counts');
    expect(response.status).toBe(200);
    const counts = response.body as LeadCounts;
    expect(counts.open).toBe(1);
    expect(counts.won).toBe(0);
    expect(counts.lost).toBe(0);
    expect(counts.unassigned).toBe(0);
  });

  it('requires an outcome on a call and updates the last outcome and follow-up', async () => {
    const missing = await mutate(owner.agent, `/api/v1/leads/${leadA.id}/activities`).send({
      kind: 'call',
      summary: 'Tried to call',
    });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details).toHaveProperty('outcome');

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const logged = await mutate(owner.agent, `/api/v1/leads/${leadA.id}/activities`).send({
      kind: 'call',
      outcome: 'connected',
      summary: 'Spoke about a 3BHK in Baner',
      nextFollowUpAt: yesterday,
    });
    expect(logged.status).toBe(200);
    const detail = logged.body as LeadDetail;
    expect(detail.lastOutcome).toBe('connected');
    expect(detail.nextFollowUpAt).toBe(yesterday);
    expect(detail.activities[0]?.kind).toBe('call');
    expect(detail.activities[0]?.outcome).toBe('connected');
    expect(detail.activities[0]?.summary).toBe('Spoke about a 3BHK in Baner');
    expect(detail.activities[0]?.nextFollowUpAt).toBe(yesterday);

    const counts = (await owner.agent.get('/api/v1/leads/counts')).body as LeadCounts;
    expect(counts.open).toBe(1);
    expect(counts.overdue).toBe(1);
  });

  it('moves a lead to a won stage, syncs status and renders the board', async () => {
    const moved = await mutate(owner.agent, `/api/v1/leads/${leadA.id}/stage`).send({
      stageId: wonStageId,
    });
    expect(moved.status).toBe(200);
    const detail = moved.body as LeadDetail;
    expect(detail.status).toBe('won');
    expect(detail.stageName).toBe('Won');
    expect(detail.activities.some((item) => item.summary === 'Stage changed to Won')).toBe(true);

    const won = await owner.agent.get('/api/v1/leads?status=won');
    expect((won.body as Paginated<LeadRow>).total).toBe(1);

    const open = await owner.agent.get('/api/v1/leads?status=open');
    expect((open.body as Paginated<LeadRow>).total).toBe(0);

    const board = await owner.agent.get('/api/v1/leads/board');
    expect(board.status).toBe(200);
    const columns = board.body as LeadBoard;
    expect(columns.stages).toHaveLength(6);
    const wonColumn = columns.stages.find((column) => column.stage.category === 'won');
    expect(wonColumn?.total).toBe(1);
    expect(wonColumn?.leads.map((row) => row.id)).toContain(leadA.id);
  });

  it('archives without deleting, and restores to the stage category', async () => {
    const archived = await patch(owner.agent, `/api/v1/leads/${leadA.id}`).send({ archive: true });
    expect(archived.status).toBe(200);
    expect((archived.body as LeadDetail).status).toBe('archived');

    const defaultList = await owner.agent.get('/api/v1/leads');
    expect((defaultList.body as Paginated<LeadRow>).total).toBe(0);

    const archivedList = await owner.agent.get('/api/v1/leads?status=archived');
    expect((archivedList.body as Paginated<LeadRow>).total).toBe(1);

    const restored = await patch(owner.agent, `/api/v1/leads/${leadA.id}`).send({ archive: false });
    expect(restored.status).toBe(200);
    expect((restored.body as LeadDetail).status).toBe('won');
  });

  it('scopes a sales agent to their own leads and blocks assignment', async () => {
    const agentA = await acceptInvite('agent-a', 'agent', 'Mumbai outbound', 'Agent Asha');
    const agentB = await acceptInvite('agent-b', 'agent', 'Pune inside', 'Agent Bharat');
    const teamLead = await acceptInvite(
      'team-lead',
      'team_lead',
      'Mumbai outbound',
      'Lead Lakshmi',
    );

    const assignedToA = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Rohan Mehta',
      phone: '9876543211',
      ownerUserId: agentA.id,
    });
    expect(assignedToA.status).toBe(201);
    leadB = assignedToA.body as LeadDetail;
    expect(leadB.ownerUserId).toBe(agentA.id);
    expect(leadB.teamName).toBe('Mumbai outbound');

    const assignedToB = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Isha Kulkarni',
      phone: '9876543212',
      ownerUserId: agentB.id,
    });
    expect(assignedToB.status).toBe(201);
    leadC = assignedToB.body as LeadDetail;
    expect(leadC.teamName).toBe('Pune inside');

    const own = await agentA.jar.get('/api/v1/leads');
    expect((own.body as Paginated<LeadRow>).items.map((row) => row.id)).toEqual([leadB.id]);

    const foreign = await agentA.jar.get(`/api/v1/leads/${leadC.id}`);
    expect(foreign.status).toBe(404);

    const ownDetail = await agentA.jar.get(`/api/v1/leads/${leadB.id}`);
    expect(ownDetail.status).toBe(200);

    const reassign = await mutate(agentA.jar, `/api/v1/leads/${leadB.id}/assign`).send({
      ownerUserId: agentB.id,
    });
    expect(reassign.status).toBe(403);
    expect(reassign.body.error.code).toBe('FORBIDDEN');

    const createForOther = await mutate(agentA.jar, '/api/v1/leads').send({
      name: 'Someone Else',
      phone: '9876543213',
      ownerUserId: agentB.id,
    });
    expect(createForOther.status).toBe(403);

    const createOwn = await mutate(agentA.jar, '/api/v1/leads').send({
      name: 'Agent Own Lead',
      phone: '9876543214',
    });
    expect(createOwn.status).toBe(201);
    expect((createOwn.body as LeadDetail).ownerUserId).toBe(agentA.id);

    const teamView = await teamLead.jar.get('/api/v1/leads');
    const teamIds = (teamView.body as Paginated<LeadRow>).items.map((row) => row.id);
    expect(teamIds).toContain(leadB.id);
    expect(teamIds).not.toContain(leadC.id);

    const teamForeign = await teamLead.jar.get(`/api/v1/leads/${leadC.id}`);
    expect(teamForeign.status).toBe(404);

    const ownerView = await owner.agent.get('/api/v1/leads');
    const allIds = (ownerView.body as Paginated<LeadRow>).items.map((row) => row.id);
    expect(allIds).toEqual(expect.arrayContaining([leadA.id, leadB.id, leadC.id]));
  });

  it('keeps another workspace blind to these leads', async () => {
    const list = await south.agent.get('/api/v1/leads');
    expect((list.body as Paginated<LeadRow>).total).toBe(0);

    const detail = await south.agent.get(`/api/v1/leads/${leadB.id}`);
    expect(detail.status).toBe(404);

    const board = await south.agent.get('/api/v1/leads/board');
    const columns = board.body as LeadBoard;
    expect(columns.stages.every((column) => column.total === 0)).toBe(true);
  });

  it('exports the scoped list as CSV, refusing agents and neutralising formulas', async () => {
    const agent = await acceptInvite('export-agent', 'agent', 'Mumbai outbound', 'Agent Esha');

    const denied = await agent.jar.get('/api/v1/leads/export');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const trap = await mutate(owner.agent, '/api/v1/leads').send({
      name: '=HYPERLINK("http://example.test","tap")',
      phone: '9876543215',
      company: 'Rao, "The" Builders',
      city: 'Nashik',
      source: 'manual',
    });
    expect(trap.status).toBe(201);

    const response = await owner.agent.get('/api/v1/leads/export');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="vaani-leads-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(response.headers['cache-control']).toBe('private, no-store');

    const text = response.text;
    expect(text.startsWith('\uFEFFName,Phone,Email,Company,City,')).toBe(true);
    const lines = text.split('\r\n');
    expect(Number(response.headers['x-row-count'])).toBe(lines.length - 1);
    expect(text).toContain('Ananya Rao');

    // A leading = would run as a formula in Excel/Sheets; the apostrophe stops it,
    // and the surrounding quotes are the normal CSV escaping for commas and quotes.
    expect(text).toContain('"\'=HYPERLINK(""http://example.test"",""tap"")"');
    expect(text).toContain('"Rao, ""The"" Builders"');
    expect(text.startsWith('\uFEFF=HYPERLINK')).toBe(false);

    const filtered = await owner.agent.get('/api/v1/leads/export?q=Ananya&sort=name');
    expect(filtered.status).toBe(200);
    const filteredLines = filtered.text.split('\r\n');
    expect(filteredLines).toHaveLength(2);
    expect(filteredLines[1]?.startsWith('Ananya Rao,')).toBe(true);

    const unwanted = await owner.agent.get('/api/v1/leads/export?q=%3CHYPERLINK');
    expect(unwanted.status).toBe(200);
    expect(unwanted.text.split('\r\n')).toHaveLength(1);

    const audits = await adminQuery<{ summary: string }>(
      `SELECT summary FROM audit_logs
       WHERE organization_id = $1 AND action = 'lead.exported'
       ORDER BY id DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audits[0]?.summary).toBe('Exported 0 leads to CSV');
  });
});
