// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { prepareDatabase } from './helpers/db';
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
import type { AuthResponse } from '@vaani/shared';

const PASSWORD = 'MonsoonDrive2026';
/** Mirrors CALL_SYNC_LIMIT_PER_MINUTE in calls.controller.ts. */
const SYNC_LIMIT = 15;

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

function entry(clientCallId: string): unknown {
  return {
    clientCallId,
    phone: '9999900011',
    direction: 'outbound',
    startedAt: pastIso(20),
    durationSeconds: 30,
    outcome: 'connected',
  };
}

describe('phase 4A: per-agent rate limits', () => {
  let api: Api;
  let owner: Workspace;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Rate Owner', 'rate-owner');
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function inviteAgent(): Promise<CookieAgent> {
    const email = `agent.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName: 'Rate Team',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Rate Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    expect((accepted.body as AuthResponse).activeOrganization?.roleKey).toBe('agent');
    return jar;
  }

  it('counts call syncs per agent, so one handset cannot spend the office IP’s budget', async () => {
    const first = await inviteAgent();
    const second = await inviteAgent();

    for (let attempt = 0; attempt < SYNC_LIMIT; attempt += 1) {
      const synced = await mutate(first, '/api/v1/calls/sync').send({
        entries: [entry(`rate-${attempt}`)],
      });
      expect(synced.status).toBe(200);
    }

    const blocked = await mutate(first, '/api/v1/calls/sync').send({
      entries: [entry('rate-over')],
    });
    expect(blocked.status).toBe(429);
    expect((blocked.body as { error: { code: string } }).error.code).toBe('RATE_LIMITED');

    // Same process, same source IP, different signed-in agent.
    const untouched = await mutate(second, '/api/v1/calls/sync').send({
      entries: [entry('other-0')],
    });
    expect(untouched.status).toBe(200);
  });

  it('publishes the configured global limit on ordinary requests', async () => {
    const agent = await inviteAgent();
    const listed = await agent.get('/api/v1/calls');
    expect(listed.status).toBe(200);
    expect(listed.headers['x-ratelimit-limit']).toBe(String(api.config.rateLimitPerMinute));
    expect(Number(listed.headers['x-ratelimit-remaining'])).toBe(api.config.rateLimitPerMinute - 1);
  });

  it('keeps sign-in attempts counted by IP because nobody is signed in yet', async () => {
    const email = `slow.${Date.now().toString(36)}@vaani.test`;
    const registered = await mutate(freshAgent(api), '/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      fullName: 'Slow Login',
      acceptTerms: true,
    });
    expect(registered.status).toBe(201);

    // auth.controller.ts allows 8 sign-ins per IP per minute on this route.
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 9; attempt += 1) {
      const response = await freshAgent(api)
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPassword2026' });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 8).some((status) => status === 429)).toBe(false);
    expect(statuses[8]).toBe(429);
  });
});
