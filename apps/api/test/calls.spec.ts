// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import request from 'supertest';
import { Buffer } from 'node:buffer';
import type {
  AuthResponse,
  CallDetail,
  CallLogSyncResult,
  CallRow,
  LeadDetail,
  MobileAuthResponse,
  MyDayDashboard,
  OperationsDashboard,
  Paginated,
  TeamDashboard,
} from '@vaani/shared';
import { prepareDatabase } from './helpers/db';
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
const MOBILE_LOGIN = '/api/v1/auth/mobile/login';

function put(agent: CookieAgent, path: string) {
  return agent.put(path).set('x-csrf-token', csrfOf(agent));
}

function patch(agent: CookieAgent, path: string) {
  return agent.patch(path).set('x-csrf-token', csrfOf(agent));
}

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

function futureIso(minutesAhead: number): string {
  return new Date(Date.now() + minutesAhead * 60_000).toISOString();
}

/** The five buckets are disjoint, so they always add back up to what was sent. */
function expectBalanced(result: CallLogSyncResult): void {
  expect(
    result.matched + result.discarded + result.duplicates + result.invalid + result.failed,
  ).toBe(result.received);
}

describe('phase 3: mobile auth, calls, sync, recordings and dashboards', () => {
  let api: Api;
  let owner: Workspace;
  let south: Workspace;
  let ownerLead: LeadDetail;
  let agentLead: LeadDetail;
  let agentCall: CallDetail;
  let agentA: Teammate;
  let agentB: Teammate;
  let teamLead: Teammate;

  interface Teammate {
    jar: CookieAgent;
    id: string;
    email: string;
  }

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Calls Owner', 'calls-owner');
    south = await createWorkspace(api, 'South Owner', 'calls-south');
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function invite(
    roleKey: 'agent' | 'team_lead' | 'manager',
    teamName: string,
    fullName: string,
  ): Promise<{ jar: CookieAgent; id: string; email: string }> {
    const email = `${roleKey}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}@vaani.test`;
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
    return { jar, id: (accepted.body as AuthResponse).user.id, email };
  }

  it('signs the Android app in with bearer tokens and rotates them on refresh', async () => {
    const login = await request(api.app.getHttpServer())
      .post(MOBILE_LOGIN)
      .send({ email: owner.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.headers['cache-control']).toBe('no-store');
    const first = login.body as MobileAuthResponse;
    expect(first.accessToken.length).toBeGreaterThan(20);
    expect(first.refreshToken.length).toBeGreaterThan(20);
    expect(first.me.user.email).toBe(owner.email);
    expect(first.me.activeOrganization?.id).toBe(owner.org.id);

    const me = await request(api.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', `Bearer ${first.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.headers['set-cookie']).toBeUndefined();

    const refreshed = await request(api.app.getHttpServer())
      .post('/api/v1/auth/mobile/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(refreshed.status).toBe(200);
    const second = refreshed.body as MobileAuthResponse;
    expect(second.accessToken).not.toBe(first.accessToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);

    const loggedOut = await request(api.app.getHttpServer())
      .post('/api/v1/auth/mobile/logout')
      .set('authorization', `Bearer ${second.accessToken}`)
      .send({ refreshToken: second.refreshToken });
    expect(loggedOut.status).toBe(204);

    const afterLogout = await request(api.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', `Bearer ${second.accessToken}`);
    expect(afterLogout.status).toBe(401);

    // Presenting the rotated-away refresh token is treated as theft and the whole
    // session family is revoked.
    const reuse = await request(api.app.getHttpServer())
      .post('/api/v1/auth/mobile/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(reuse.status).toBe(401);
  });

  it('bears no CSRF requirement on bearer requests, but still blocks a bad token', async () => {
    const login = await request(api.app.getHttpServer())
      .post(MOBILE_LOGIN)
      .send({ email: owner.email, password: PASSWORD });
    const tokens = login.body as MobileAuthResponse;

    const lead = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Owner Lead',
      phone: '9876500101',
      nextFollowUpAt: pastIso(24 * 60),
    });
    expect(lead.status).toBe(201);
    ownerLead = lead.body as LeadDetail;

    const withoutCsrf = await request(api.app.getHttpServer())
      .post('/api/v1/calls')
      .set('authorization', `Bearer ${tokens.accessToken}`)
      .send({
        leadId: ownerLead.id,
        source: 'android_manual',
        startedAt: pastIso(10),
        durationSeconds: 120,
        outcome: 'connected',
        notes: 'Called from the app',
      });
    expect(withoutCsrf.status).toBe(201);
    expect((withoutCsrf.body as CallDetail).source).toBe('android_manual');

    const invalid = await request(api.app.getHttpServer())
      .get('/api/v1/leads')
      .set('authorization', 'Bearer not-a-real-token');
    expect(invalid.status).toBe(401);

    // An invalid bearer must not fall back to any cookie that happens to be present.
    const both = await request(api.app.getHttpServer())
      .get('/api/v1/leads')
      .set('cookie', `vaani_at=${encodeURIComponent('garbage')}`)
      .set('authorization', 'Bearer garbage');
    expect(both.status).toBe(401);
  });

  it('logs a wrap-up idempotently and enforces own-call scope', async () => {
    agentA = await invite('agent', 'Alpha', 'Agent Asha');
    agentB = await invite('agent', 'Beta', 'Agent Bharat');
    teamLead = await invite('team_lead', 'Alpha', 'Lead Lakshmi');

    const created = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Ravi Kulkarni',
      phone: '9876500102',
      ownerUserId: agentA.id,
      nextFollowUpAt: pastIso(24 * 60),
    });
    expect(created.status).toBe(201);
    agentLead = created.body as LeadDetail;
    expect(agentLead.ownerUserId).toBe(agentA.id);

    const other = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Meera Bhandari',
      phone: '9876500103',
      ownerUserId: agentB.id,
    });
    expect(other.status).toBe(201);

    const payload = {
      leadId: agentLead.id,
      source: 'android_manual',
      clientCallId: 'device-call-1',
      startedAt: pastIso(30),
      durationSeconds: 95,
      outcome: 'interested',
      disposition: 'Wants a site visit',
      notes: 'Asked for Saturday morning',
    };
    const first = await mutate(agentA.jar, '/api/v1/calls').send(payload);
    expect(first.status).toBe(201);
    agentCall = first.body as CallDetail;
    expect(agentCall.durationSeconds).toBe(95);
    expect(agentCall.leadPhoneE164).toBe('+919876500102');

    const retried = await mutate(agentA.jar, '/api/v1/calls').send(payload);
    expect(retried.status).toBe(201);
    expect((retried.body as CallDetail).id).toBe(agentCall.id);

    const list = await agentA.jar.get(`/api/v1/calls?leadId=${agentLead.id}`);
    expect(list.status).toBe(200);
    expect((list.body as Paginated<CallRow>).total).toBe(1);

    const detail = await agentA.jar.get(`/api/v1/leads/${agentLead.id}`);
    expect((detail.body as LeadDetail).lastOutcome).toBe('interested');

    // Notes stand in for the timeline summary, and a null follow-up clears the stale date.
    const noteOnly = await mutate(agentA.jar, '/api/v1/calls').send({
      leadId: agentLead.id,
      source: 'android_manual',
      clientCallId: 'device-call-notes',
      startedAt: pastIso(20),
      durationSeconds: 60,
      outcome: 'connected',
      notes: 'Asked for the east-facing brochure',
      nextFollowUpAt: null,
    });
    expect(noteOnly.status).toBe(201);
    const afterNote = await agentA.jar.get(`/api/v1/leads/${agentLead.id}`);
    const noteLead = afterNote.body as LeadDetail;
    expect(noteLead.nextFollowUpAt).toBeNull();
    expect(
      noteLead.activities.some(
        (activity) =>
          activity.kind === 'call' && activity.summary === 'Asked for the east-facing brochure',
      ),
    ).toBe(true);

    const foreign = await agentB.jar.get(`/api/v1/calls/${agentCall.id}`);
    expect(foreign.status).toBe(404);

    const foreignLog = await mutate(agentB.jar, '/api/v1/calls').send({
      ...payload,
      clientCallId: 'device-call-b',
    });
    expect(foreignLog.status).toBe(404);

    const future = await mutate(agentA.jar, '/api/v1/calls').send({
      ...payload,
      clientCallId: 'device-call-future',
      startedAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
    expect(future.status).toBe(422);

    const missingOutcome = await mutate(agentA.jar, '/api/v1/calls').send({
      leadId: agentLead.id,
      startedAt: pastIso(5),
    });
    expect(missingOutcome.status).toBe(422);

    const updated = await patch(agentA.jar, `/api/v1/calls/${agentCall.id}`).send({
      disposition: 'Site visit booked',
      notes: 'Saturday 11 am',
      nextFollowUpAt: null,
    });
    expect(updated.status).toBe(200);
    expect((updated.body as CallDetail).disposition).toBe('Site visit booked');
    expect((updated.body as CallDetail).notes).toBe('Saturday 11 am');

    const foreignUpdate = await patch(agentB.jar, `/api/v1/calls/${agentCall.id}`).send({
      notes: 'Not mine',
    });
    expect(foreignUpdate.status).toBe(404);

    // A blank field in a partial update clears it; a missing one is left alone.
    const cleared = await patch(agentA.jar, `/api/v1/calls/${agentCall.id}`).send({
      notes: '   ',
    });
    expect(cleared.status).toBe(200);
    expect((cleared.body as CallDetail).notes).toBeNull();
    expect((cleared.body as CallDetail).disposition).toBe('Site visit booked');

    const untouched = await patch(agentA.jar, `/api/v1/calls/${agentCall.id}`).send({
      outcome: 'callback',
    });
    expect(untouched.status).toBe(200);
    expect((untouched.body as CallDetail).disposition).toBe('Site visit booked');
  });

  it('syncs only numbers that belong to the caller’s leads and never stores the rest', async () => {
    const entries = [
      {
        clientCallId: 'sync-1',
        phone: '9876500102',
        direction: 'outbound',
        startedAt: pastIso(20),
        durationSeconds: 45,
        outcome: 'connected',
      },
      {
        clientCallId: 'sync-personal',
        phone: '9999999999',
        direction: 'inbound',
        startedAt: pastIso(15),
        durationSeconds: 30,
        outcome: 'connected',
      },
      {
        clientCallId: 'sync-malformed',
        phone: '12345',
        direction: 'outbound',
        startedAt: pastIso(10),
        durationSeconds: 0,
        outcome: 'no_answer',
      },
      {
        clientCallId: 'sync-1',
        phone: '9876500102',
        direction: 'outbound',
        startedAt: pastIso(20),
        durationSeconds: 45,
        outcome: 'connected',
      },
      {
        clientCallId: 'sync-future',
        phone: '9876500102',
        direction: 'outbound',
        startedAt: futureIso(20),
        durationSeconds: 12,
        outcome: 'connected',
      },
      {
        clientCallId: 'sync-stale',
        phone: '9876500102',
        direction: 'inbound',
        startedAt: pastIso(91 * 24 * 60),
        durationSeconds: 60,
        outcome: 'connected',
      },
    ];

    const synced = await mutate(agentA.jar, '/api/v1/calls/sync').send({ entries });
    expect(synced.status).toBe(200);
    const result = synced.body as CallLogSyncResult;
    expect(result.received).toBe(6);
    expect(result.matched).toBe(1);
    expect(result.discarded).toBe(1);
    expect(result.duplicates).toBe(1);
    expect(result.invalid).toBe(2);
    expect(result.failed).toBe(1);
    expectBalanced(result);
    expect(result.items.map((item) => item.status)).toEqual([
      'created',
      'discarded',
      'failed',
      'duplicate',
      'invalid',
      'invalid',
    ]);
    expect(result.items[4]?.reason).toBe('time_future');
    expect(result.items[5]?.reason).toBe('time_too_old');

    const replay = await mutate(agentA.jar, '/api/v1/calls/sync').send({ entries });
    expect(replay.status).toBe(200);
    const replayResult = replay.body as CallLogSyncResult;
    expect(replayResult.duplicates).toBe(2);
    expect(replayResult.matched).toBe(0);
    expect(replayResult.discarded).toBe(1);
    expectBalanced(replayResult);

    const list = await agentA.jar.get('/api/v1/calls?pageSize=100');
    const rows = (list.body as Paginated<CallRow>).items;
    expect(rows.some((row) => row.leadPhoneE164 === '+919876500102')).toBe(true);
    expect(rows.some((row) => row.leadPhoneE164 === '+919999999999')).toBe(false);
    expect(rows.filter((row) => row.source === 'android_call_log')).toHaveLength(1);

    const foreign = await agentB.jar.get('/api/v1/calls?pageSize=100');
    expect((foreign.body as Paginated<CallRow>).total).toBe(0);

    const invalid = await mutate(agentA.jar, '/api/v1/calls/sync').send({ entries: [] });
    expect(invalid.status).toBe(422);
  });

  it('attaches a recording only with consent, streams it privately, and deletes it', async () => {
    const agentA = await invite('agent', 'Alpha', 'Agent Anjali');
    const agentB = await invite('agent', 'Beta', 'Agent Bala');

    const lead = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Recording Lead',
      phone: '9876500104',
      ownerUserId: agentA.id,
    });
    expect(lead.status).toBe(201);
    const leadRow = lead.body as LeadDetail;

    const call = await mutate(agentA.jar, '/api/v1/calls').send({
      leadId: leadRow.id,
      source: 'android_manual',
      startedAt: pastIso(15),
      durationSeconds: 40,
      outcome: 'callback',
    });
    expect(call.status).toBe(201);
    const callRow = call.body as CallDetail;

    const audio = Buffer.from('ID3-test-audio-bytes-not-a-real-recording');
    const noConsent = await put(agentA.jar, `/api/v1/calls/${callRow.id}/recording`)
      .set('content-type', 'audio/mpeg')
      .send(audio);
    expect(noConsent.status).toBe(422);
    expect(noConsent.body.error.code).toBe('CONSENT_REQUIRED');

    const badMime = await put(agentA.jar, `/api/v1/calls/${callRow.id}/recording`)
      .set('content-type', 'audio/flac')
      .set('x-recording-consent', 'confirmed')
      .send(audio);
    expect(badMime.status).toBe(422);

    const empty = await put(agentA.jar, `/api/v1/calls/${callRow.id}/recording`)
      .set('content-type', 'audio/mpeg')
      .set('x-recording-consent', 'confirmed')
      .send(Buffer.alloc(0));
    expect(empty.status).toBe(422);

    const uploaded = await put(agentA.jar, `/api/v1/calls/${callRow.id}/recording`)
      .set('content-type', 'audio/mpeg')
      .set('x-recording-consent', 'confirmed')
      .send(audio);
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.mimeType).toBe('audio/mpeg');
    expect(uploaded.body.sizeBytes).toBe(audio.length);

    const withRecording = await agentA.jar.get(`/api/v1/calls/${callRow.id}`);
    const recorded = withRecording.body as CallDetail;
    expect(recorded.recordingStatus).toBe('available');
    expect(recorded.recording?.mimeType).toBe('audio/mpeg');

    const download = await agentA.jar.get(`/api/v1/calls/${callRow.id}/recording`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toBe('audio/mpeg');
    expect(download.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(download.body as Buffer).equals(audio)).toBe(true);

    const foreignDownload = await agentB.jar.get(`/api/v1/calls/${callRow.id}/recording`);
    expect(foreignDownload.status).toBe(404);

    const removed = await agentA.jar
      .delete(`/api/v1/calls/${callRow.id}/recording`)
      .set('x-csrf-token', csrfOf(agentA.jar));
    expect(removed.status).toBe(204);

    const gone = await agentA.jar.get(`/api/v1/calls/${callRow.id}/recording`);
    expect(gone.status).toBe(404);

    const withoutRecording = await agentA.jar.get(`/api/v1/calls/${callRow.id}`);
    expect((withoutRecording.body as CallDetail).recording).toBeNull();
    expect((withoutRecording.body as CallDetail).recordingStatus).toBe('none');
  });

  it('registers and removes a device push token for the signed-in agent', async () => {
    const agentA = await invite('agent', 'Alpha', 'Agent Pushpa');
    const token = `fcm-token-${'x'.repeat(24)}`;

    const registered = await mutate(agentA.jar, '/api/v1/devices/push-token').send({
      token,
      platform: 'android',
      deviceLabel: 'Pixel test device',
    });
    expect(registered.status).toBe(200);
    expect(registered.body.registered).toBe(true);

    const removed = await mutate(agentA.jar, '/api/v1/devices/push-token/remove').send({ token });
    expect(removed.status).toBe(204);

    const removedAgain = await mutate(agentA.jar, '/api/v1/devices/push-token/remove').send({
      token,
    });
    expect(removedAgain.status).toBe(404);
  });

  it('shows My Day only to the agent, and team and operations only to their scopes', async () => {
    const agentA = await invite('agent', 'Alpha', 'Agent Daya');
    const agentB = await invite('agent', 'Beta', 'Agent Dev');
    const teamLead = await invite('team_lead', 'Alpha', 'Lead Lata');

    const overdueLead = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Overdue Lead',
      phone: '9876500105',
      ownerUserId: agentA.id,
      nextFollowUpAt: pastIso(24 * 60),
      priority: 'high',
    });
    expect(overdueLead.status).toBe(201);

    const todayCall = await mutate(agentA.jar, '/api/v1/calls').send({
      leadId: (overdueLead.body as LeadDetail).id,
      startedAt: pastIso(5),
      durationSeconds: 180,
      outcome: 'connected',
    });
    expect(todayCall.status).toBe(201);

    const myDay = await agentA.jar.get('/api/v1/dashboards/my-day');
    expect(myDay.status).toBe(200);
    const dashboard = myDay.body as MyDayDashboard;
    expect(dashboard.timezone).toBe('Asia/Kolkata');
    const queued = dashboard.queue.find(
      (item) => item.leadId === (overdueLead.body as LeadDetail).id,
    );
    expect(queued?.bucket).toBe('overdue');
    expect(queued?.daysOverdue).toBeGreaterThanOrEqual(1);
    expect(dashboard.followUps.overdue).toBeGreaterThanOrEqual(1);
    expect(dashboard.today.calls).toBeGreaterThanOrEqual(1);
    expect(dashboard.today.talkTimeSeconds).toBeGreaterThanOrEqual(180);

    const agentBDay = await agentB.jar.get('/api/v1/dashboards/my-day');
    expect(agentBDay.status).toBe(200);
    expect((agentBDay.body as MyDayDashboard).today.calls).toBe(0);
    expect((agentBDay.body as MyDayDashboard).lastCallSyncAt).toBeNull();

    const agentTeam = await agentA.jar.get('/api/v1/dashboards/team');
    expect(agentTeam.status).toBe(403);

    const team = await teamLead.jar.get('/api/v1/dashboards/team');
    expect(team.status).toBe(200);
    const teamView = team.body as TeamDashboard;
    const memberIds = teamView.members.map((member) => member.userId);
    expect(memberIds).toContain(agentA.id);
    expect(memberIds).not.toContain(agentB.id);
    const member = teamView.members.find((row) => row.userId === agentA.id);
    expect(member?.calls).toBeGreaterThanOrEqual(1);
    expect(member?.overdueFollowUps).toBeGreaterThanOrEqual(1);
    expect(teamView.totals.calls).toBeGreaterThanOrEqual(1);

    const agentOps = await agentA.jar.get('/api/v1/dashboards/operations');
    expect(agentOps.status).toBe(403);

    const operations = await owner.agent.get('/api/v1/dashboards/operations');
    expect(operations.status).toBe(200);
    const ops = operations.body as OperationsDashboard;
    expect(ops.timezone).toBe('Asia/Kolkata');
    expect(ops.funnel).toHaveLength(6);
    expect(ops.kpis.calls).toBeGreaterThanOrEqual(1);
    expect(ops.kpis.leadsCreated).toBeGreaterThanOrEqual(1);
    expect(ops.sources.some((row) => row.source === 'manual')).toBe(true);
    expect(ops.agents.length).toBeGreaterThanOrEqual(2);
    expect(ops.daily).toHaveLength(30);
    // The daily series must add up to the period KPIs it is derived from.
    expect(ops.daily.reduce((sum, day) => sum + day.leadsCreated, 0)).toBe(ops.kpis.leadsCreated);
    expect(ops.daily.reduce((sum, day) => sum + day.wonLeads, 0)).toBe(ops.kpis.wonLeads);
    expect(ops.daily.reduce((sum, day) => sum + day.calls, 0)).toBe(ops.kpis.calls);
    expect(ops.daily.reduce((sum, day) => sum + day.connected, 0)).toBe(ops.kpis.connected);
    expect(ops.funnel.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1, 2);

    const badRange = await owner.agent.get(
      '/api/v1/dashboards/operations?from=2026-10-10&to=2026-10-01',
    );
    expect(badRange.status).toBe(422);

    const southDay = await south.agent.get('/api/v1/dashboards/my-day');
    expect((southDay.body as MyDayDashboard).queue).toHaveLength(0);
    const southCalls = await south.agent.get('/api/v1/calls');
    expect((southCalls.body as Paginated<CallRow>).total).toBe(0);
    const southDetail = await south.agent.get(`/api/v1/calls/${agentCall.id}`);
    expect(southDetail.status).toBe(404);
  });

  it('keeps the call list filters and pagination honest', async () => {
    const all = await owner.agent.get('/api/v1/calls?pageSize=2&sort=recent');
    expect(all.status).toBe(200);
    const page = all.body as Paginated<CallRow>;
    expect(page.pageSize).toBe(2);
    expect(page.items.length).toBeLessThanOrEqual(2);
    const [first, second] = page.items;
    expect(first).toBeDefined();
    if (first && second) expect(first.startedAt >= second.startedAt).toBe(true);

    const byOutcome = await owner.agent.get('/api/v1/calls?outcome=interested');
    expect(byOutcome.status).toBe(200);
    expect(
      (byOutcome.body as Paginated<CallRow>).items.every((row) => row.outcome === 'interested'),
    ).toBe(true);

    const leadOnly = await owner.agent.get(`/api/v1/calls?leadId=${ownerLead.id}`);
    expect(
      (leadOnly.body as Paginated<CallRow>).items.every((row) => row.leadId === ownerLead.id),
    ).toBe(true);

    const invalid = await owner.agent.get('/api/v1/calls?pageSize=1000');
    expect(invalid.status).toBe(422);
  });
});
