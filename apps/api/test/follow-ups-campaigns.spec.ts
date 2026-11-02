// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import type {
  AuthResponse,
  CampaignDetail,
  CampaignRow,
  FollowUpMessageRow,
  LeadDetail,
  MyDayDashboard,
  Paginated,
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

interface Teammate {
  jar: CookieAgent;
  id: string;
}

function mailboxMessages(api: Api, to: string, purpose: string) {
  let files: string[] = [];
  try {
    files = fs.readdirSync(api.config.mailboxDir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return files.flatMap((name) => {
    const parsed = JSON.parse(fs.readFileSync(path.join(api.config.mailboxDir, name), 'utf8')) as {
      to: string;
      purpose: string;
      subject: string;
      text: string;
    };
    return parsed.to === to && parsed.purpose === purpose ? [parsed] : [];
  });
}

describe('phase 4D: follow-up messages and dialler campaigns', () => {
  const suffix = Date.now().toString(36);
  const emailA = `ananya.${suffix}@example.test`;
  const emailB = `bharat.${suffix}@example.test`;
  let api: Api;
  let owner: Workspace;
  let south: Workspace;
  let agentA: Teammate;
  let agentB: Teammate;
  let leadA: LeadDetail;
  let leadB: LeadDetail;
  let noEmailLead: LeadDetail;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Outreach Owner', 'outreach-owner');
    south = await createWorkspace(api, 'Outreach South', 'outreach-south');

    agentA = await acceptInvite('north-a', 'North', 'Asha Verma');
    agentB = await acceptInvite('north-b', 'North', 'Bilal Khan');

    leadA = await createLead({
      name: 'Ananya Rao',
      phone: '9876501101',
      email: emailA,
      priority: 'normal',
    });
    leadB = await createLead({
      name: 'Bharat Menon',
      phone: '9876501102',
      email: emailB,
      priority: 'normal',
    });
    noEmailLead = await createLead({ name: 'Chetan No Mail', phone: '9876501103' });
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function acceptInvite(slug: string, teamName: string, fullName: string): Promise<Teammate> {
    const email = `${slug}.${Date.now().toString(36)}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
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

  async function createLead(input: {
    name: string;
    phone: string;
    email?: string;
    priority?: 'low' | 'normal' | 'high';
    source?: string;
    ownerUserId?: string | null;
  }): Promise<LeadDetail> {
    const response = await mutate(owner.agent, '/api/v1/leads').send({
      ...input,
      ...(input.ownerUserId === undefined ? {} : { ownerUserId: input.ownerUserId }),
    });
    expect(response.status).toBe(201);
    return response.body as LeadDetail;
  }

  // ----------------------------------------------------------- follow-ups

  it('sends a follow-up email, records it and updates the lead timeline', async () => {
    const sent = await mutate(owner.agent, '/api/v1/follow-ups').send({
      leadId: leadA.id,
      channel: 'email',
      subject: 'Your site visit',
      body: 'Hello Ananya, confirming Saturday at 11am.',
    });
    expect(sent.status).toBe(201);
    const message = sent.body as FollowUpMessageRow;
    expect(message.status).toBe('sent');
    expect(message.provider).toBe('file');
    expect(message.recipient).toBe(emailA);
    expect(message.leadName).toBe('Ananya Rao');
    expect(message.sentAt).not.toBeNull();

    const mails = mailboxMessages(api, emailA, 'follow_up');
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      subject: 'Your site visit',
      text: 'Hello Ananya, confirming Saturday at 11am.',
    });

    const detail = await owner.agent.get(`/api/v1/leads/${leadA.id}`);
    const activities = (detail.body as LeadDetail).activities;
    expect(activities.some((item) => item.summary === 'Email sent: Your site visit')).toBe(true);

    const audit = await adminQuery<{ summary: string; metadata: unknown }>(
      `SELECT summary, metadata FROM audit_logs
       WHERE organization_id = $1 AND action = 'follow_up.sent'
       ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audit[0]?.summary).toBe('Follow-up email sent');
    expect(JSON.stringify(audit[0]?.metadata)).not.toContain(emailA);
  });

  it('refuses channels with no provider and leads without an address', async () => {
    const whatsapp = await mutate(owner.agent, '/api/v1/follow-ups').send({
      leadId: leadA.id,
      channel: 'whatsapp',
      body: 'Hello from WhatsApp',
    });
    expect(whatsapp.status).toBe(503);
    expect(whatsapp.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');

    const sms = await mutate(owner.agent, '/api/v1/follow-ups').send({
      leadId: leadA.id,
      channel: 'sms',
      body: 'Hello by SMS',
    });
    expect(sms.status).toBe(503);

    const withoutAddress = await mutate(owner.agent, '/api/v1/follow-ups').send({
      leadId: noEmailLead.id,
      channel: 'email',
      subject: 'Hello',
      body: 'This lead has no address',
    });
    expect(withoutAddress.status).toBe(422);

    const outbox = await owner.agent.get(`/api/v1/follow-ups?leadId=${leadA.id}`);
    expect((outbox.body as Paginated<FollowUpMessageRow>).total).toBe(1);
  });

  it('scopes the outbox and sending to the caller’s lead access', async () => {
    const otherLead = await mutate(agentB.jar, `/api/v1/leads/${leadA.id}`);
    expect(otherLead.status).toBe(404);

    const denied = await mutate(agentA.jar, '/api/v1/follow-ups').send({
      leadId: leadA.id,
      channel: 'email',
      subject: 'Not mine',
      body: 'Should not send',
    });
    expect(denied.status).toBe(404);

    const assigned = await mutate(owner.agent, `/api/v1/leads/${leadB.id}/assign`).send({
      ownerUserId: agentA.id,
    });
    expect(assigned.status).toBe(200);

    const allowed = await mutate(agentA.jar, '/api/v1/follow-ups').send({
      leadId: leadB.id,
      channel: 'email',
      subject: 'Your quote',
      body: 'Bharat, the quote is attached in the portal.',
    });
    expect(allowed.status).toBe(201);

    const [ownA, ownB, all] = await Promise.all([
      agentA.jar.get('/api/v1/follow-ups'),
      agentB.jar.get('/api/v1/follow-ups'),
      owner.agent.get('/api/v1/follow-ups'),
    ]);
    expect((ownA.body as Paginated<FollowUpMessageRow>).items.map((item) => item.leadId)).toEqual([
      leadB.id,
    ]);
    expect((ownB.body as Paginated<FollowUpMessageRow>).total).toBe(0);
    expect((all.body as Paginated<FollowUpMessageRow>).total).toBe(2);
  });

  // ------------------------------------------------------------ campaigns

  it('keeps campaign management away from agents and validates the audience', async () => {
    const denied = await mutate(agentA.jar, '/api/v1/campaigns').send({
      name: 'Agents cannot start this',
      agentIds: [agentA.id],
    });
    expect(denied.status).toBe(403);

    const unknownAgent = await mutate(owner.agent, '/api/v1/campaigns').send({
      name: 'Nobody',
      agentIds: ['00000000-0000-4000-8000-000000000000'],
    });
    expect(unknownAgent.status).toBe(422);
    expect(unknownAgent.body.error.details.agentIds).toBeTruthy();
  });

  it('starts a round-robin campaign, surfaces the leads and measures calls', async () => {
    const highLeads = [
      await createLead({
        name: 'High One',
        phone: '9876501201',
        priority: 'high',
        ownerUserId: null,
      }),
      await createLead({
        name: 'High Two',
        phone: '9876501202',
        priority: 'high',
        ownerUserId: null,
      }),
      await createLead({
        name: 'High Three',
        phone: '9876501203',
        priority: 'high',
        ownerUserId: null,
      }),
    ];

    const created = await mutate(owner.agent, '/api/v1/campaigns').send({
      name: 'November high-priority push',
      assignmentMode: 'round_robin',
      priority: 'high',
      maxLeads: 3,
      agentIds: [agentA.id, agentB.id],
    });
    expect(created.status).toBe(201);
    const campaign = created.body as CampaignDetail;
    expect(campaign.status).toBe('draft');
    expect(campaign.agents).toHaveLength(2);
    expect(campaign.metrics).toEqual({ assigned: 0, called: 0, connected: 0, remaining: 0 });

    const started = await mutate(owner.agent, `/api/v1/campaigns/${campaign.id}/action`).send({
      action: 'start',
    });
    expect(started.status).toBe(200);
    const running = started.body as CampaignDetail;
    expect(running.status).toBe('running');
    expect(running.metrics.assigned).toBe(3);
    expect(running.leads).toHaveLength(3);
    expect(running.leads.map((lead) => lead.leadId).sort()).toEqual(
      highLeads.map((lead) => lead.id).sort(),
    );
    const byAgent = running.leads.reduce<Record<string, number>>((counts, lead) => {
      const key = lead.assignedUserId ?? 'none';
      counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    }, {});
    expect(byAgent[agentA.id]).toBe(2);
    expect(byAgent[agentB.id]).toBe(1);

    const myDay = await agentA.jar.get('/api/v1/dashboards/my-day');
    expect(myDay.status).toBe(200);
    const queue = (myDay.body as MyDayDashboard).queue.map((item) => item.leadId);
    const assignedToAIds = running.leads
      .filter((lead) => lead.assignedUserId === agentA.id)
      .map((lead) => lead.leadId);
    expect(assignedToAIds).toHaveLength(2);
    expect(queue).toEqual(expect.arrayContaining(assignedToAIds));

    const assignedToA = running.leads.find((lead) => lead.assignedUserId === agentA.id);
    if (!assignedToA) throw new Error('round robin should assign at least one lead to agent A');
    const call = await mutate(agentA.jar, '/api/v1/calls').send({
      leadId: assignedToA.leadId,
      source: 'web_manual',
      startedAt: new Date().toISOString(),
      durationSeconds: 95,
      outcome: 'connected',
    });
    expect(call.status).toBe(201);

    const metered = await owner.agent.get(`/api/v1/campaigns/${campaign.id}`);
    expect((metered.body as CampaignDetail).metrics).toEqual({
      assigned: 3,
      called: 1,
      connected: 1,
      remaining: 2,
    });

    const twice = await mutate(owner.agent, `/api/v1/campaigns/${campaign.id}/action`).send({
      action: 'start',
    });
    expect(twice.status).toBe(409);

    const paused = await mutate(owner.agent, `/api/v1/campaigns/${campaign.id}/action`).send({
      action: 'pause',
    });
    expect((paused.body as CampaignDetail).status).toBe('paused');
    const resumed = await mutate(owner.agent, `/api/v1/campaigns/${campaign.id}/action`).send({
      action: 'resume',
    });
    expect((resumed.body as CampaignDetail).status).toBe('running');
    const completed = await mutate(owner.agent, `/api/v1/campaigns/${campaign.id}/action`).send({
      action: 'complete',
    });
    expect((completed.body as CampaignDetail).status).toBe('completed');
    expect((completed.body as CampaignDetail).completedAt).not.toBeNull();

    const list = await owner.agent.get('/api/v1/campaigns');
    expect((list.body as CampaignRow[]).map((row) => row.id)).toContain(campaign.id);
  });

  it('keeps an existing owner in keep-owner mode and assigns the rest', async () => {
    const owned = await createLead({
      name: 'Owned Lead',
      phone: '9876501301',
      source: 'website_form',
      ownerUserId: agentA.id,
    });
    const unowned = await createLead({
      name: 'Unowned Lead',
      phone: '9876501302',
      source: 'website_form',
      ownerUserId: null,
    });

    const created = await mutate(owner.agent, '/api/v1/campaigns').send({
      name: 'Keep owners',
      assignmentMode: 'keep_owner',
      source: 'website_form',
      maxLeads: 10,
      agentIds: [agentB.id],
    });
    expect(created.status).toBe(201);
    const started = await mutate(
      owner.agent,
      `/api/v1/campaigns/${(created.body as CampaignDetail).id}/action`,
    ).send({ action: 'start' });
    expect(started.status).toBe(200);
    const detail = started.body as CampaignDetail;
    expect(detail.metrics.assigned).toBe(2);
    const ownedRow = detail.leads.find((lead) => lead.leadId === owned.id);
    const unownedRow = detail.leads.find((lead) => lead.leadId === unowned.id);
    expect(ownedRow?.assignedUserId).toBe(agentA.id);
    expect(unownedRow?.assignedUserId).toBe(agentB.id);
  });

  it('keeps another workspace blind to campaigns and messages', async () => {
    const campaigns = await south.agent.get('/api/v1/campaigns');
    expect(campaigns.status).toBe(200);
    expect(campaigns.body as CampaignRow[]).toEqual([]);

    const list = await owner.agent.get('/api/v1/campaigns');
    const first = (list.body as CampaignRow[])[0];
    if (!first) throw new Error('the owner should have at least one campaign');
    const detail = await south.agent.get(`/api/v1/campaigns/${first.id}`);
    expect(detail.status).toBe(404);

    const outbox = await south.agent.get('/api/v1/follow-ups');
    expect((outbox.body as Paginated<FollowUpMessageRow>).total).toBe(0);
  });
});
