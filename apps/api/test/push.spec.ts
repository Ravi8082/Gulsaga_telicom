// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { generateKeyPairSync } from 'node:crypto';
import type { AuthResponse } from '@vaani/shared';
import { PushService } from '../src/devices/push.service';
import { DbService } from '../src/db/db.service';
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

const PASSWORD = 'MonsoonDrive2026';
const HANDSET_TOKEN = 'handset-token-AAAAAAAAAAAAAAAAAAAA';
const DEAD_TOKEN = 'dead-handset-token-BBBBBBBBBBBBBBBB';
const REMINDER = {
  title: 'Follow-up',
  body: 'Two leads are due today',
  data: { kind: 'reminder' },
};

/**
 * One handset, two agents and a faked FCM endpoint. The interesting behaviour is what
 * happens to the token row: it follows the agent who registered last, Google can retire
 * it, and the raw token never reaches a log line.
 */
describe('phase 4: push token lifecycle and delivery accounting', () => {
  let api: Api;
  let owner: Workspace;
  let realFetch: typeof globalThis.fetch;
  let realWrite: typeof process.stdout.write;
  let agent = { id: '', email: '' };
  let sent: string[];
  let logged: string[];
  let deadToken: string | null = null;
  let oauthBroken = false;

  /** The FCM stand-in: mints a bearer and answers sends per token. */
  async function fakeFetch(input: unknown, init?: RequestInit): Promise<Response> {
    if (String(input).startsWith('https://oauth2.googleapis.com/token')) {
      if (oauthBroken) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ access_token: 'test-bearer', expires_in: 3600 });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { message?: { token?: string } };
    const token = body.message?.token ?? '';
    sent.push(token);
    if (token === deadToken) {
      return Response.json(
        {
          error: { status: 'UNREGISTERED', message: 'The registration token is no longer valid' },
        },
        { status: 403 },
      );
    }
    return Response.json({ name: 'projects/vaani-test/messages/1' });
  }

  async function rows(): Promise<{ userId: string; token: string }[]> {
    const found = await api.app
      .get(DbService)
      .withTenant(owner.org.id, owner.auth.user.id, (client) =>
        client.query<{ user_id: string; token: string }>(
          'SELECT user_id, token FROM device_push_tokens WHERE organization_id = $1 ORDER BY token',
          [owner.org.id],
        ),
      );
    return found.rows.map((row) => ({ userId: row.user_id, token: row.token }));
  }

  async function registerAs(
    email: string,
    token: string,
    jar: CookieAgent = freshAgent(api),
  ): Promise<number> {
    const login = await jar.post('/api/v1/auth/mobile/login').send({ email, password: PASSWORD });
    expect(login.status).toBe(200);
    const bearer = (login.body as { accessToken: string }).accessToken;
    const registered = await jar
      .post('/api/v1/devices/push-token')
      .set('authorization', `Bearer ${bearer}`)
      .send({ token, platform: 'android', deviceLabel: 'Shared handset' });
    return registered.status;
  }

  function send() {
    return api.app.get(PushService).sendToUser(owner.org.id, agent.id, REMINDER);
  }

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Push Owner', 'push-owner');

    const email = `push.agent.${Date.now().toString(36)}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName: 'North',
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName: 'Push Agent',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    agent = { id: (accepted.body as AuthResponse).user.id, email };

    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    api.config.fcmProjectId = 'vaani-test';
    api.config.fcmClientEmail = 'push@vaani-test.iam.gserviceaccount.com';
    api.config.fcmPrivateKey = privateKey;

    realFetch = globalThis.fetch;
    realWrite = process.stdout.write.bind(process.stdout);
    globalThis.fetch = fakeFetch as typeof globalThis.fetch;
    // The test logger writes straight to stdout, so capture it to prove the raw
    // token never reaches a log line.
    process.stdout.write = ((chunk: string | Uint8Array) => {
      logged.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stdout.write;
  }, 120_000);

  afterAll(async () => {
    globalThis.fetch = realFetch;
    process.stdout.write = realWrite;
    await api?.app.close();
  });

  beforeEach(() => {
    sent = [];
    logged = [];
    deadToken = null;
    oauthBroken = false;
  });

  // Declared first because the service caches its bearer for an hour, so this is the
  // only window where a rejected OAuth token is observable.
  it('reports a rejected service account as failures and leaves the rows alone', async () => {
    expect(await registerAs(agent.email, HANDSET_TOKEN)).toBe(200);
    oauthBroken = true;

    const result = await send();

    expect(result).toEqual({ sent: 0, skipped: 0, failed: 1 });
    expect(sent).toEqual([]);
    expect((await rows()).map((row) => row.token)).toEqual([HANDSET_TOKEN]);
    expect(logged.join('')).toContain('push.auth_failed');
    expect(logged.join('')).not.toContain(HANDSET_TOKEN);
  });

  it('moves a shared handset to the agent who registers it last', async () => {
    expect(await registerAs(owner.email, HANDSET_TOKEN)).toBe(200);
    expect(await rows()).toEqual([{ userId: owner.auth.user.id, token: HANDSET_TOKEN }]);

    expect(await registerAs(agent.email, HANDSET_TOKEN)).toBe(200);
    expect(await rows()).toEqual([{ userId: agent.id, token: HANDSET_TOKEN }]);
  });

  it('delivers to the registered handset and never logs the token', async () => {
    const result = await send();

    expect(result).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(sent).toEqual([HANDSET_TOKEN]);
    expect(logged.join('')).not.toContain(HANDSET_TOKEN);
    expect(logged.join('')).toContain('push.dispatch');
  });

  it('prunes a token FCM reports as UNREGISTERED instead of counting it as a failure', async () => {
    expect(await registerAs(agent.email, DEAD_TOKEN)).toBe(200);
    deadToken = DEAD_TOKEN;

    const result = await send();

    // The agent has two rows on this handset: the live one is delivered to, the dead
    // one is counted as skipped and deleted rather than kept for endless retries.
    expect(result).toEqual({ sent: 1, skipped: 1, failed: 0 });
    // The token query has no ordering, so compare the set the handset was sent to.
    expect([...sent].sort()).toEqual([DEAD_TOKEN, HANDSET_TOKEN].sort());
    expect(await rows()).toEqual([{ userId: agent.id, token: HANDSET_TOKEN }]);
    expect(logged.join('')).not.toContain(DEAD_TOKEN);
    expect(logged.join('')).toContain('push.token_unregistered');
  });
});
