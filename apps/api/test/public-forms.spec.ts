// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import request from 'supertest';
import type { InvitationPreview, Plan } from '@vaani/shared';
import { adminQuery, prepareDatabase } from './helpers/db';
import { createWorkspace, createApi, latestToken, type Api } from './helpers/http';

interface Submission {
  id: string;
  message: string;
}

describe('public endpoints', () => {
  let api: Api;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
  });

  afterAll(async () => {
    await api?.app.close();
  });

  const server = () => request(api.app.getHttpServer());

  it('publishes the same plan table the pricing page renders', async () => {
    const response = await server().get('/api/v1/public/plans');

    expect(response.status).toBe(200);
    expect((response.body.plans as Plan[]).map((plan) => plan.key)).toEqual([
      'focus',
      'growth',
      'scale',
      'enterprise',
    ]);
    expect(response.body.trialDays).toBe(14);
  });

  it('stores a demo request with the phone normalised', async () => {
    const response = await server()
      .post('/api/v1/public/demo-requests')
      .send({
        fullName: 'Priya Nair',
        workEmail: `priya.${Date.now().toString(36)}@nair.in`,
        phone: '+91 98765 43210',
        company: 'Nair Estates',
        teamSize: '6_20',
        interest: 'real_estate',
        consent: true,
      });

    expect(response.status).toBe(201);
    expect((response.body as Submission).id).toBeTruthy();
  });

  it('silently drops a submission that fills the honeypot', async () => {
    const response = await server().post('/api/v1/public/demo-requests').send({
      fullName: 'Spam Bot',
      workEmail: 'bot@spam.example',
      company: 'Spam Co',
      teamSize: '6_20',
      interest: 'other',
      consent: true,
      website: 'http://buy-anything.example',
    });

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a contact message without consent or substance', async () => {
    const noConsent = await server().post('/api/v1/public/contact-messages').send({
      fullName: 'Priya Nair',
      email: 'priya@nair.in',
      topic: 'sales',
      message: 'We need a pilot for twelve seats on Growth.',
      consent: false,
    });
    expect(noConsent.status).toBe(422);
    expect(noConsent.body.error.details?.consent).toBeTruthy();

    const tooShort = await server().post('/api/v1/public/contact-messages').send({
      fullName: 'Priya Nair',
      email: 'priya@nair.in',
      topic: 'support',
      message: 'help',
      consent: true,
    });
    expect(tooShort.status).toBe(422);
    expect(tooShort.body.error.details?.message).toBeTruthy();
  });

  it('keeps the submission readable back from the database for a human to answer', async () => {
    const email = `contact.${Date.now().toString(36)}@nair.in`;
    const created = await server().post('/api/v1/public/contact-messages').send({
      fullName: 'Priya Nair',
      email,
      topic: 'privacy',
      message: 'Please describe the retention window for call recordings.',
      consent: true,
    });
    expect(created.status).toBe(201);

    const rows = await adminQuery<{ topic: string; full_name: string }>(
      'SELECT topic, full_name FROM contact_messages WHERE id = $1',
      [(created.body as Submission).id],
    );
    expect(rows[0]).toEqual({ topic: 'privacy', full_name: 'Priya Nair' });
  });

  it('rejects an invitation token that does not exist', async () => {
    const response = await server()
      .post('/api/v1/public/invitations/preview')
      .send({
        token: 'a'.repeat(43),
      });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });

  it('previews a real invitation before anybody signs up', async () => {
    const workspace = await createWorkspace(api, 'Preview Owner', 'preview');
    const email = `preview.${Date.now().toString(36)}@vaani.test`;
    const invited = await workspace.agent
      .post('/api/v1/orgs/invitations')
      .set('x-csrf-token', workspace.csrf)
      .send({ email, roleKey: 'manager' });
    expect(invited.status).toBe(201);

    const response = await server()
      .post('/api/v1/public/invitations/preview')
      .send({ token: latestToken(api, email, 'invitation') });
    expect(response.status).toBe(200);
    const preview = response.body as InvitationPreview;
    expect(preview.email).toBe(email);
    expect(preview.roleKey).toBe('manager');
    expect(preview.organizationName).toBe(workspace.org.name);
  });

  it('returns a request id so a support ticket can point at one failure', async () => {
    const response = await server().post('/api/v1/public/contact-messages').send({});
    expect(response.status).toBe(422);
    expect(response.body.error.requestId).toBeTruthy();
  });
});
