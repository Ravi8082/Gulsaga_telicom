// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { AuthResponse, OnboardingStep, OrganizationDetail } from '@vaani/shared';
import { prepareDatabase } from './helpers/db';
import { createApi, freshAgent, latestToken, mutate, type Api } from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

describe('authentication flow', () => {
  let api: Api;
  let email: string;
  let agent: Api['agent'];

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    agent = api.agent;
    email = `flow.${Date.now().toString(36)}@vaani.test`;
  });

  afterAll(async () => {
    await api?.app.close();
  });

  it('registers without echoing the password back', async () => {
    const response = await mutate(agent, '/api/v1/auth/register').send({
      fullName: 'Asha Verma',
      email,
      password: PASSWORD,
      acceptTerms: true,
    });

    expect(response.status).toBe(201);
    expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
    expect(response.body).toEqual({ message: expect.any(String) });
  });

  it('answers an existing address exactly like a new one', async () => {
    const fresh = freshAgent(api);
    const newEmail = `untaken.${Date.now().toString(36)}@vaani.test`;
    const untouched = await mutate(fresh, '/api/v1/auth/register').send({
      fullName: 'Nobody Here',
      email: newEmail,
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(untouched.status).toBe(201);

    const response = await mutate(agent, '/api/v1/auth/register').send({
      fullName: 'Asha Verma',
      email,
      password: PASSWORD,
      acceptTerms: true,
    });

    expect(response.status).toBe(untouched.status);
    expect(response.body).toEqual(untouched.body);
    expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
  });

  it('refuses to sign an unverified address in', async () => {
    const response = await mutate(agent, '/api/v1/auth/login').send({ email, password: PASSWORD });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('rejects a wrong password as a plain 401', async () => {
    const response = await mutate(agent, '/api/v1/auth/login').send({
      email,
      password: 'WrongButLongEnough1',
    });

    expect(response.status).toBe(401);
    expect(JSON.stringify(response.body)).not.toContain('WrongButLongEnough1');
  });

  it('signs in once the mailed token is used', async () => {
    const token = latestToken(api, email, 'email_verification');
    const response = await mutate(agent, '/api/v1/auth/verify-email').send({ token });

    expect(response.status).toBe(200);
    const body = response.body as AuthResponse;
    expect(body.user.emailVerified).toBe(true);
    expect(body.activeOrganization).toBeNull();
    expect(body.csrfToken.length).toBeGreaterThan(16);
    expect(token.length).toBeGreaterThan(32);
  });

  it('will not let the same verification token work twice', async () => {
    const token = latestToken(api, email, 'email_verification');
    const response = await mutate(agent, '/api/v1/auth/verify-email').send({ token });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });

  it('reads the session back from the access cookie alone', async () => {
    const response = await agent.get('/api/v1/auth/me');

    expect(response.status).toBe(200);
    const body = response.body as AuthResponse;
    expect(body.user.email).toBe(email);
    expect(body.activeOrganization).toBeNull();
    // permissions come from the organization role, so an account with no workspace has none yet
    expect(body.permissions).toEqual([]);
  });

  it('blocks sign-in for an address that has not been verified', async () => {
    const lonely = freshAgent(api);
    const unverifiedEmail = `blocked.${Date.now().toString(36)}@vaani.test`;
    const registered = await mutate(lonely, '/api/v1/auth/register').send({
      fullName: 'Blocked Person',
      email: unverifiedEmail,
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(registered.status).toBe(201);

    const signedIn = await mutate(lonely, '/api/v1/auth/login').send({
      email: unverifiedEmail,
      password: PASSWORD,
    });
    expect(signedIn.status).toBe(403);
    expect(signedIn.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('creates a workspace, runs onboarding and writes the audit trail', async () => {
    const session = await mutate(agent, '/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(session.status).toBe(200);
    expect((session.body as AuthResponse).csrfToken.length).toBeGreaterThan(16);

    const created = await mutate(agent, '/api/v1/orgs').send({
      name: 'Flow Estates',
      slug: `flow-${Date.now().toString(36)}`,
      businessType: 'real_estate',
      teamSize: '6_20',
      timezone: 'Asia/Kolkata',
    });
    expect(created.status).toBe(201);
    expect((created.body as AuthResponse).activeOrganization?.roleKey).toBe('owner');
    expect((created.body as AuthResponse).permissions).toContain('org.view');
    expect((created.body as AuthResponse).permissions).toContain('data.delete');

    const detail = await agent.get('/api/v1/orgs/active');
    expect((detail.body as OrganizationDetail).onboarding.completed.length).toBeGreaterThanOrEqual(
      2,
    );

    const step = await mutate(agent, '/api/v1/orgs/active/onboarding').send({
      step: 'pipeline' satisfies OnboardingStep,
      action: 'complete',
      data: { stages: ['New', 'Contacted', 'Site visit'] },
    });
    expect(step.status).toBe(200);
    expect((step.body as OrganizationDetail).onboarding.completed).toContain('pipeline');

    const audit = await agent.get('/api/v1/orgs/audit?page=1');
    expect(audit.status).toBe(200);
    const actions = (audit.body as { items: Array<{ action: string }> }).items.map(
      (row) => row.action,
    );
    expect(actions).toContain('onboarding.complete');
    expect(actions).toContain('organization.created');
  });

  it('renews the session through the refresh cookie', async () => {
    const refreshed = await mutate(agent, '/api/v1/auth/refresh');
    expect(refreshed.status).toBe(200);

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect((me.body as AuthResponse).user.email).toBe(email);
  });

  it('drops the session on logout', async () => {
    const loggedOut = await mutate(agent, '/api/v1/auth/logout');
    expect(loggedOut.status).toBe(204);

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(401);
  });
});
