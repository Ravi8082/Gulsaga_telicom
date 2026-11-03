// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  AuthResponse,
  CallDetail,
  CallIntelligence,
  LeadDetail,
  QaReviewInput,
} from '@vaani/shared';
import { QA_CHECKLIST_ITEMS } from '@vaani/shared';
import { AppError } from '../src/common/app-error';
import { CallAiProviders } from '../src/insights/call-ai.provider';
import { StorageService } from '../src/storage/storage.service';
import { loadConfig } from '../src/config/config';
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
const secret = 'test-only-secret-not-used-outside-jest-00000000000000000000000';

function env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    JWT_SECRET: secret,
    // Production boots need this since Phase 6D, and the stub-provider refusal is checked last.
    CREDENTIAL_ENCRYPTION_KEY: 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function put(agent: CookieAgent, path: string) {
  return agent.put(path).set('x-csrf-token', csrfOf(agent));
}

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

const CHECKLIST: QaReviewInput['checklist'] = QA_CHECKLIST_ITEMS.map((item) => ({
  key: item.key,
  met: item.key !== 'consent',
}));

describe('phase 4B: call transcripts, insights and QA reviews', () => {
  let api: Api;
  let owner: Workspace;
  let south: Workspace;
  let lead: LeadDetail;
  let call: CallDetail;
  let agent: { jar: CookieAgent; id: string; email: string };
  let qaReviewer: { jar: CookieAgent; id: string; email: string };

  beforeAll(async () => {
    process.env.CALL_AI_PROVIDER = 'stub';
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Insight Owner', 'insights-owner');
    south = await createWorkspace(api, 'Insight South', 'insights-south');
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
    delete process.env.CALL_AI_PROVIDER;
  });

  async function invite(
    roleKey: 'agent' | 'qa_reviewer',
    fullName: string,
  ): Promise<{ jar: CookieAgent; id: string; email: string }> {
    const email = `${roleKey}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey,
      teamName: roleKey === 'agent' ? 'Alpha' : undefined,
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName,
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    return { jar, id: (accepted.body as AuthResponse).user.id, email };
  }

  beforeAll(async () => {
    agent = await invite('agent', 'Agent Anil');
    qaReviewer = await invite('qa_reviewer', 'Reviewer Ritu');

    const created = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Kavya Deshmukh',
      phone: '9876500201',
      ownerUserId: agent.id,
    });
    expect(created.status).toBe(201);
    lead = created.body as LeadDetail;

    const logged = await mutate(agent.jar, '/api/v1/calls').send({
      leadId: lead.id,
      source: 'android_manual',
      clientCallId: 'insight-call-1',
      startedAt: pastIso(45),
      durationSeconds: 214,
      outcome: 'interested',
      disposition: 'Wants a 3BHK brochure',
      notes: 'Asked about parking and possession in March',
    });
    expect(logged.status).toBe(201);
    call = logged.body as CallDetail;
  }, 120_000);

  it('refuses to analyse anything until a provider is configured', () => {
    const config = loadConfig(env());
    const providers = new CallAiProviders(config, new StorageService(config));
    expect(providers.configured).toBe(false);
    expect(providers.providerName).toBeNull();
    expect(() => providers.resolve()).toThrow(AppError);
    try {
      providers.resolve();
    } catch (error) {
      expect((error as AppError).status).toBe(503);
      expect((error as AppError).code).toBe('PROVIDER_NOT_CONFIGURED');
    }
  });

  it('refuses the demo provider in production', () => {
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          WEB_ORIGIN: 'https://crm.example.com',
          COOKIE_SECURE: 'true',
          MAIL_TRANSPORT: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          CALL_AI_PROVIDER: 'stub',
        }),
      ),
    ).toThrow(/demo provider/);
  });

  it('starts empty, then produces a clearly-labelled demo transcript and summary', async () => {
    const before = await owner.agent.get(`/api/v1/calls/${call.id}/intelligence`);
    expect(before.status).toBe(200);
    const empty = before.body as CallIntelligence;
    expect(empty.transcript).toBeNull();
    expect(empty.insight).toBeNull();
    expect(empty.qaReview).toBeNull();
    expect(empty.analysis).toEqual({ configured: true, provider: 'stub', demo: true });

    const analysed = await mutate(owner.agent, `/api/v1/calls/${call.id}/analyse`);
    expect(analysed.status).toBe(200);
    const result = analysed.body as CallIntelligence;
    expect(result.transcript?.provider).toBe('stub');
    expect(result.transcript?.text.startsWith('[Demo transcript')).toBe(true);
    expect(result.insight?.summary).toContain('parking and possession');
    expect(result.insight?.suggestedDisposition).toBe('Wants a 3BHK brochure');
    expect(result.insight?.sentiment).toBe('positive');
    expect(result.insight?.score).toBeNull();

    const audits = await adminQuery<{ action: string; summary: string; metadata: unknown }>(
      `SELECT action, summary, metadata FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2 AND action = 'call.analysed'`,
      [owner.org.id, call.id],
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.summary).toBe('Call analysed with stub');
    expect(audits[0]?.metadata).toEqual({ provider: 'stub' });
    // The transcript itself is customer data and must never leak into the audit trail.
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain('parking');
  });

  it('keeps analysis inside the caller scope and the analyse permission', async () => {
    const agentRead = await agent.jar.get(`/api/v1/calls/${call.id}/intelligence`);
    expect(agentRead.status).toBe(200);

    const agentAnalyse = await mutate(agent.jar, `/api/v1/calls/${call.id}/analyse`);
    expect(agentAnalyse.status).toBe(403);

    const southRead = await south.agent.get(`/api/v1/calls/${call.id}/intelligence`);
    expect(southRead.status).toBe(404);
    const southAnalyse = await mutate(south.agent, `/api/v1/calls/${call.id}/analyse`);
    expect(southAnalyse.status).toBe(404);
  });

  it('lets a QA reviewer score every rubric item, and refuses a partial scorecard', async () => {
    const read = await qaReviewer.jar.get(`/api/v1/calls/${call.id}/intelligence`);
    expect(read.status).toBe(200);

    const scored = await put(qaReviewer.jar, `/api/v1/calls/${call.id}/qa`).send({
      score: 82,
      checklist: CHECKLIST,
      notes: 'Strong discovery; consent step was skipped.',
    });
    expect(scored.status).toBe(200);
    const result = scored.body as CallIntelligence;
    expect(result.qaReview?.score).toBe(82);
    expect(result.qaReview?.reviewerName).toBe('Reviewer Ritu');
    expect(result.qaReview?.checklist).toHaveLength(QA_CHECKLIST_ITEMS.length);
    expect(result.qaReview?.checklist.find((item) => item.key === 'consent')?.met).toBe(false);
    // Scoring does not wipe the generated insight.
    expect(result.insight?.summary).toContain('parking and possession');

    const partial = await put(qaReviewer.jar, `/api/v1/calls/${call.id}/qa`).send({
      score: 60,
      checklist: CHECKLIST.slice(0, 2),
    });
    expect(partial.status).toBe(422);

    const agentAttempt = await put(agent.jar, `/api/v1/calls/${call.id}/qa`).send({
      score: 90,
      checklist: CHECKLIST,
    });
    expect(agentAttempt.status).toBe(403);

    const audits = await adminQuery<{ summary: string; metadata: unknown }>(
      `SELECT summary, metadata FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2 AND action = 'qa.reviewed'`,
      [owner.org.id, call.id],
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.summary).toBe('Call scored 82/100');
  });

  it('re-runs analysis without touching the QA review and keeps one row per call', async () => {
    const again = await mutate(owner.agent, `/api/v1/calls/${call.id}/analyse`);
    expect(again.status).toBe(200);
    const result = again.body as CallIntelligence;
    expect(result.qaReview?.score).toBe(82);
    expect(result.transcript?.text).toContain('[Demo transcript');

    for (const table of ['call_transcripts', 'call_insights', 'qa_reviews'] as const) {
      const rows = await adminQuery<{ count: number }>(
        `SELECT count(*)::int AS count FROM ${table}
         WHERE organization_id = $1 AND call_id = $2`,
        [owner.org.id, call.id],
      );
      expect(rows[0]?.count).toBe(1);
    }
  });

  it('returns 404 for an unknown call', async () => {
    const missing = await owner.agent.get(
      '/api/v1/calls/00000000-0000-4000-8000-000000000000/intelligence',
    );
    expect(missing.status).toBe(404);
  });
});
