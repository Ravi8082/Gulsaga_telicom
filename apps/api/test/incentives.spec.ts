// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  AuthResponse,
  IncentivePreview,
  IncentiveRuleDetail,
  LeadDetail,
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

function patch(jar: CookieAgent, path: string) {
  return jar.patch(path).set('x-csrf-token', csrfOf(jar));
}

/** A YYYY-MM-DD day in the workspace timezone, relative to today. */
function istDay(offsetDays: number): string {
  const istNow = new Date(Date.now() + 5.5 * 3_600_000 + offsetDays * 86_400_000);
  return istNow.toISOString().slice(0, 10);
}

describe('phase 6B: versioned incentive rules', () => {
  const suffix = Date.now().toString(36);
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let agent: { jar: CookieAgent; id: string };
  let connectedRule: IncentiveRuleDetail;
  let wonRule: IncentiveRuleDetail;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Incentive Owner', 'incentive-owner');
    stranger = await createWorkspace(api, 'Incentive Stranger', 'incentive-stranger');

    const email = `incentive.agent.${suffix}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName: 'Floor',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Incentive Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    agent = { jar, id: (accepted.body as AuthResponse).user.id };

    const lead = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Meera Joshi',
      phone: '9876506101',
      ownerUserId: agent.id,
    });
    expect(lead.status).toBe(201);
    const leadId = (lead.body as LeadDetail).id;

    for (let index = 0; index < 2; index += 1) {
      const call = await mutate(agent.jar, '/api/v1/calls').send({
        leadId,
        startedAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
        durationSeconds: 900,
        outcome: 'connected',
      });
      expect(call.status).toBe(201);
    }
    const pipelines = await owner.agent.get('/api/v1/pipelines');
    expect(pipelines.status).toBe(200);
    const wonStage = (pipelines.body as PipelineSummary[])
      .flatMap((pipeline) => pipeline.stages)
      .find((stage) => stage.category === 'won');
    if (!wonStage) throw new Error('the seeded pipeline has no won stage');
    const won = await patch(owner.agent, `/api/v1/leads/${leadId}`).send({
      stageId: wonStage.id,
    });
    expect(won.status).toBe(200);

    connectedRule = await createRule('Floor connect bonus', 'connected_calls', [
      { fromUnits: 0, toUnits: 2, ratePerUnitInr: 100 },
      { fromUnits: 2, toUnits: null, ratePerUnitInr: 150 },
    ]);
    wonRule = await createRule('Closed deal bonus', 'won_leads', [
      { fromUnits: 0, toUnits: null, ratePerUnitInr: 500 },
    ]);
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function createRule(
    name: string,
    metric: 'connected_calls' | 'talk_minutes' | 'won_leads',
    tiers: { fromUnits: number; toUnits: number | null; ratePerUnitInr: number }[],
    capInr: number | null = null,
  ): Promise<IncentiveRuleDetail> {
    const response = await mutate(owner.agent, '/api/v1/incentives/rules').send({
      name,
      metric,
      tiers,
      capInr,
      effectiveFrom: '2020-01-01',
    });
    expect(response.status).toBe(201);
    return response.body as IncentiveRuleDetail;
  }

  it('creates a rule with its first frozen version and audits it', async () => {
    expect(connectedRule.currentVersion).toMatchObject({
      version: 1,
      capInr: null,
      effectiveFrom: '2020-01-01',
    });
    expect(connectedRule.versionCount).toBe(1);
    expect(connectedRule.versions).toHaveLength(1);

    const audit = await adminQuery<{ action: string }>(
      `SELECT action FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2 AND action = 'incentive_rule.created'`,
      [owner.org.id, connectedRule.id],
    );
    expect(audit).toHaveLength(1);
  });

  it('refuses slabs with a gap', async () => {
    const response = await mutate(owner.agent, '/api/v1/incentives/rules').send({
      name: 'Broken slabs',
      metric: 'connected_calls',
      tiers: [
        { fromUnits: 0, toUnits: 10, ratePerUnitInr: 5 },
        { fromUnits: 11, toUnits: null, ratePerUnitInr: 8 },
      ],
      effectiveFrom: '2020-01-01',
    });
    expect(response.status).toBe(422);
  });

  it('keeps rule management away from an agent', async () => {
    const denied = await mutate(agent.jar, '/api/v1/incentives/rules').send({
      name: 'Agent rule',
      metric: 'won_leads',
      tiers: [{ fromUnits: 0, toUnits: null, ratePerUnitInr: 1 }],
      effectiveFrom: '2020-01-01',
    });
    expect(denied.status).toBe(403);
    const listed = await agent.jar.get('/api/v1/incentives/rules');
    expect(listed.status).toBe(200);
    expect((listed.body as IncentiveRuleDetail[]).length).toBe(2);
  });

  it('computes the estimate from calls and won leads', async () => {
    const response = await owner.agent
      .get('/api/v1/incentives/preview')
      .query({ from: istDay(-7), to: istDay(0) });
    expect(response.status).toBe(200);
    const preview = response.body as IncentivePreview;
    expect(preview.rules.map((rule) => rule.ruleId)).toEqual([connectedRule.id, wonRule.id]);

    const agentRow = preview.members.find((member) => member.userId === agent.id);
    expect(agentRow).toMatchObject({
      connectedCalls: 2,
      talkMinutes: 30,
      wonLeads: 1,
      totalInr: 700,
    });
    expect(agentRow?.lines.map((line) => [line.metric, line.units, line.amountInr])).toEqual([
      ['connected_calls', 2, 200],
      ['won_leads', 1, 500],
    ]);
    expect(preview.totalInr).toBe(700);
  });

  it('shows an agent only their own row', async () => {
    const response = await agent.jar
      .get('/api/v1/incentives/preview')
      .query({ from: istDay(-7), to: istDay(0) });
    expect(response.status).toBe(200);
    const preview = response.body as IncentivePreview;
    expect(preview.members.map((member) => member.userId)).toEqual([agent.id]);
  });

  it('uses the version in force for the period, not just the newest row', async () => {
    const versioned = await mutate(
      owner.agent,
      `/api/v1/incentives/rules/${wonRule.id}/versions`,
    ).send({
      tiers: [{ fromUnits: 0, toUnits: null, ratePerUnitInr: 900 }],
      effectiveFrom: istDay(1),
    });
    expect(versioned.status).toBe(201);
    expect((versioned.body as IncentiveRuleDetail).versionCount).toBe(2);

    const before = await owner.agent
      .get('/api/v1/incentives/preview')
      .query({ from: istDay(-7), to: istDay(0) });
    const beforeRule = (before.body as IncentivePreview).rules.find(
      (rule) => rule.ruleId === wonRule.id,
    );
    expect(beforeRule?.version).toBe(1);
    expect(
      (before.body as IncentivePreview).members.find((member) => member.userId === agent.id)
        ?.totalInr,
    ).toBe(700);

    const after = await owner.agent
      .get('/api/v1/incentives/preview')
      .query({ from: istDay(1), to: istDay(2) });
    const afterRule = (after.body as IncentivePreview).rules.find(
      (rule) => rule.ruleId === wonRule.id,
    );
    expect(afterRule?.version).toBe(2);
  });

  it('refuses a version dated on or before the latest one', async () => {
    const backdated = await mutate(
      owner.agent,
      `/api/v1/incentives/rules/${wonRule.id}/versions`,
    ).send({
      tiers: [{ fromUnits: 0, toUnits: null, ratePerUnitInr: 1200 }],
      effectiveFrom: istDay(0),
    });
    expect(backdated.status).toBe(422);

    const sameDay = await mutate(
      owner.agent,
      `/api/v1/incentives/rules/${wonRule.id}/versions`,
    ).send({
      tiers: [{ fromUnits: 0, toUnits: null, ratePerUnitInr: 1200 }],
      effectiveFrom: istDay(1),
    });
    expect(sameDay.status).toBe(422);

    const detail = await owner.agent.get(`/api/v1/incentives/rules/${wonRule.id}`);
    expect((detail.body as IncentiveRuleDetail).versionCount).toBe(2);
  });

  it('drops a paused rule from the estimate but keeps its history', async () => {
    const paused = await patch(owner.agent, `/api/v1/incentives/rules/${connectedRule.id}`).send({
      isActive: false,
    });
    expect(paused.status).toBe(200);
    expect((paused.body as IncentiveRuleDetail).isActive).toBe(false);

    const response = await owner.agent
      .get('/api/v1/incentives/preview')
      .query({ from: istDay(-7), to: istDay(0) });
    const preview = response.body as IncentivePreview;
    expect(preview.rules.map((rule) => rule.ruleId)).toEqual([wonRule.id]);
    expect(preview.members.find((member) => member.userId === agent.id)?.totalInr).toBe(500);

    const resumed = await patch(owner.agent, `/api/v1/incentives/rules/${connectedRule.id}`).send({
      isActive: true,
    });
    expect(resumed.status).toBe(200);
  });

  it('keeps rules inside their workspace', async () => {
    const listed = await stranger.agent.get('/api/v1/incentives/rules');
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([]);

    const byId = await stranger.agent.get(`/api/v1/incentives/rules/${connectedRule.id}`);
    expect(byId.status).toBe(404);
  });

  it('rejects a preview range longer than a year', async () => {
    const response = await owner.agent
      .get('/api/v1/incentives/preview')
      .query({ from: '2020-01-01', to: '2022-01-01' });
    expect(response.status).toBe(422);
  });
});
