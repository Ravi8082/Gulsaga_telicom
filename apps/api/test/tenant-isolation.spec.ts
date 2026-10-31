// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { AuthResponse, InvitationRow, MemberRow, Paginated } from '@vaani/shared';
import { prepareDatabase, tenantQuery } from './helpers/db';
import {
  createApi,
  createWorkspace,
  freshAgent,
  latestToken,
  mutate,
  type Api,
  type Workspace,
} from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

describe('tenant isolation and role guards', () => {
  let api: Api;
  let north: Workspace;
  let south: Workspace;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    north = await createWorkspace(api, 'North Owner', 'north');
    south = await createWorkspace(api, 'South Owner', 'south');
  }, 90_000);

  afterAll(async () => {
    await api?.app.close();
  });

  it('keeps one workspace blind to another invitation', async () => {
    const invited = `agent.${Date.now().toString(36)}@vaani.test`;
    const created = await mutate(north.agent, '/api/v1/orgs/invitations').send({
      email: invited,
      roleKey: 'agent',
      teamName: 'Mumbai outbound',
    });
    expect(created.status).toBe(201);

    const ownList = await north.agent.get('/api/v1/orgs/invitations');
    expect(ownList.status).toBe(200);
    expect((ownList.body as InvitationRow[]).map((row) => row.email)).toContain(invited);

    const otherList = await south.agent.get('/api/v1/orgs/invitations');
    expect(otherList.status).toBe(200);
    expect((otherList.body as InvitationRow[]).map((row) => row.email)).not.toContain(invited);

    const rows = await tenantQuery<{ count: string }>(
      south.org.id,
      south.auth.user.id,
      'SELECT count(*)::text FROM invitations',
    );
    expect(rows[0]?.count).toBe('0');
  });

  it('does not leak the other workspace through the audit trail or member list', async () => {
    const audit = await south.agent.get('/api/v1/orgs/audit');
    expect(audit.status).toBe(200);
    const summaries = (audit.body as Paginated<{ summary: string }>).items
      .map((row) => row.summary)
      .join(' ');
    expect(summaries).not.toContain('North Owner');
    expect(summaries).toContain('Test south');

    const members = await south.agent.get('/api/v1/orgs/members');
    const emails = (members.body as MemberRow[]).map((row) => row.email);
    expect(emails).toContain(south.email);
    expect(emails).not.toContain(north.email);
  });

  it('hides organization management from a sales agent', async () => {
    const invited = `qa.${Date.now().toString(36)}@vaani.test`;
    const invite = await mutate(north.agent, '/api/v1/orgs/invitations').send({
      email: invited,
      roleKey: 'agent',
    });
    expect(invite.status).toBe(201);

    const agent = freshAgent(api);
    const accepted = await mutate(agent, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, invited, 'invitation'),
      fullName: 'Agent Anil',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    const auth = accepted.body as AuthResponse & { organizationName: string };
    expect(auth.activeOrganization?.roleKey).toBe('agent');
    expect(auth.user.emailVerified).toBe(true);
    expect(auth.permissions).not.toContain('members.invite');

    for (const path of [
      '/api/v1/orgs/members',
      '/api/v1/orgs/invitations',
      '/api/v1/orgs/audit',
      '/api/v1/orgs/active/plan',
    ]) {
      const blocked = await agent.get(path);
      expect(blocked.status).toBe(403);
      expect(blocked.body.error.code).toBe('FORBIDDEN');
    }

    const writeAttempt = await mutate(agent, '/api/v1/orgs/invitations').send({
      email: 'someone@vaani.test',
      roleKey: 'agent',
    });
    expect(writeAttempt.status).toBe(403);

    const profile = await agent.get('/api/v1/auth/me');
    expect(profile.status).toBe(200);
  });

  it('refuses to switch a user into a workspace they do not belong to', async () => {
    const agent = freshAgent(api);
    const invited = `switch.${Date.now().toString(36)}@vaani.test`;
    const invite = await mutate(north.agent, '/api/v1/orgs/invitations').send({
      email: invited,
      roleKey: 'team_lead',
    });
    expect(invite.status).toBe(201);

    const accepted = await mutate(agent, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, invited, 'invitation'),
      fullName: 'Leena Das',
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);

    const jump = await mutate(agent, '/api/v1/auth/switch-org').send({ orgId: south.org.id });
    expect(jump.status).toBe(403);

    const own = await mutate(agent, '/api/v1/auth/switch-org').send({ orgId: north.org.id });
    expect(own.status).toBe(200);
    expect((own.body as AuthResponse).activeOrganization?.roleKey).toBe('team_lead');
  });

  it('demands the double-submit CSRF token on a cookie-authenticated write', async () => {
    const missing = await north.agent.post('/api/v1/orgs/active/onboarding').send({
      step: 'pipeline',
      action: 'complete',
      data: { stages: ['New', 'Contacted'] },
    });
    expect(missing.status).toBe(403);
    expect(missing.body.error.message).toMatch(/security check/i);

    const withToken = await mutate(north.agent, '/api/v1/orgs/active/onboarding').send({
      step: 'pipeline',
      action: 'complete',
      data: { stages: ['New', 'Contacted'] },
    });
    expect(withToken.status).toBe(200);
  });

  it('rejects a foreign Origin header from a signed-in browser', async () => {
    // CsrfGuard runs after AuthGuard, so this only reaches the origin check with a session cookie.
    const response = await north.agent
      .post('/api/v1/orgs/active/onboarding')
      .set('Origin', 'https://evil-crm.example')
      .set('x-csrf-token', north.csrf)
      .send({ step: 'lead_source', action: 'skip' });

    expect(response.status).toBe(403);
    expect(response.body.error.message).toMatch(/origin/i);
  });

  it('rejects a foreign Origin on a public endpoint too', async () => {
    const response = await freshAgent(api)
      .post('/api/v1/public/contact-messages')
      .set('Origin', 'https://evil-crm.example')
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error.message).toMatch(/origin/i);
  });

  it('tells an account with no workspace to create one first', async () => {
    const lonely = freshAgent(api);
    const email = `lonely.${Date.now().toString(36)}@vaani.test`;
    const registered = await mutate(lonely, '/api/v1/auth/register').send({
      fullName: 'Lonely Owner',
      email,
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(registered.status).toBe(201);
    const verified = await mutate(lonely, '/api/v1/auth/verify-email').send({
      token: latestToken(api, email, 'email_verification'),
    });
    expect(verified.status).toBe(200);

    const response = await lonely.get('/api/v1/orgs/active');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('NO_ACTIVE_ORG');
  });

  it('enforces RLS even when a session forgets to set the organization', async () => {
    const rows = await tenantQuery<{ count: string }>(
      null,
      null,
      'SELECT count(*)::text FROM invitations',
    );
    expect(rows[0]?.count).toBe('0');

    const asOwner = await tenantQuery<{ count: string }>(
      north.org.id,
      north.auth.user.id,
      'SELECT count(*)::text FROM invitations',
    );
    expect(Number(asOwner[0]?.count ?? '0')).toBeGreaterThan(0);
  });
});
