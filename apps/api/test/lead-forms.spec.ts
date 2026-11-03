// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type {
  ErasureResult,
  LeadDetail,
  LeadFormDetail,
  LeadFormRow,
  Paginated,
  PipelineSummary,
  PublicLeadForm,
  PublicLeadFormResult,
} from '@vaani/shared';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  mutate,
  type Api,
  type CookieAgent,
  type Workspace,
} from './helpers/http';

function patch(agent: CookieAgent, path: string) {
  return agent.patch(path).set('x-csrf-token', csrfOf(agent));
}

describe('phase 6A: embeddable lead forms', () => {
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let openStageId: string;
  let wonStageId: string;
  let form: LeadFormRow;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Forms Owner', 'forms-owner');
    stranger = await createWorkspace(api, 'Forms Stranger', 'forms-stranger');

    const response = await owner.agent.get('/api/v1/pipelines');
    expect(response.status).toBe(200);
    const pipeline = (response.body as PipelineSummary[])[0];
    if (!pipeline) throw new Error('a new workspace should have a default pipeline');
    const open = pipeline.stages.find((stage) => stage.category === 'open');
    const won = pipeline.stages.find((stage) => stage.category === 'won');
    if (!open || !won) throw new Error('the default pipeline needs open and won stages');
    openStageId = open.id;
    wonStageId = won.id;
  }, 180_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function submit(token: string, body: Record<string, unknown>, origin?: string) {
    const call = api.agent.post(`/api/v1/public/lead-forms/${token}/submissions`);
    if (origin) call.set('Origin', origin);
    return call.send(body);
  }

  it('creates a form whose token is the only thing a website needs', async () => {
    const response = await mutate(owner.agent, '/api/v1/lead-forms').send({
      name: 'Diwali landing page',
      headline: 'Get a callback in 10 minutes',
      description: 'Tell us where to reach you.',
      successMessage: 'Thank you. We will call you shortly.',
      stageId: openStageId,
    });
    expect(response.status).toBe(201);
    form = response.body as LeadFormRow;
    expect(form.token).toMatch(/^lf_[A-Za-z0-9_-]{32}$/);
    expect(form.stageId).toBe(openStageId);
    expect(form.ownerUserId).toBe(owner.auth.user.id);
    expect(form.accepting).toBe(true);
    expect(form.submissionCount).toBe(0);
  });

  it('refuses a stage from another workspace and a closed stage', async () => {
    const otherPipeline = await stranger.agent.get('/api/v1/pipelines');
    const otherStage = (otherPipeline.body as PipelineSummary[])[0]?.stages[0];
    if (!otherStage) throw new Error('stranger workspace has no stage');

    const foreign = await mutate(owner.agent, '/api/v1/lead-forms').send({
      name: 'Foreign stage',
      stageId: otherStage.id,
    });
    expect(foreign.status).toBe(422);

    const closed = await mutate(owner.agent, '/api/v1/lead-forms').send({
      name: 'Closed stage',
      stageId: wonStageId,
    });
    expect(closed.status).toBe(422);
    expect(
      (closed.body as { error: { details: Record<string, string[]> } }).error.details.stageId,
    ).toBeDefined();
  });

  it('never shows one workspace’s form to another', async () => {
    const list = await stranger.agent.get('/api/v1/lead-forms');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);

    const detail = await stranger.agent.get(`/api/v1/lead-forms/${form.id}`);
    expect(detail.status).toBe(404);
  });

  it('renders a public form without owner or token details', async () => {
    const response = await api.agent.get(`/api/v1/public/lead-forms/${form.token}`);
    expect(response.status).toBe(200);
    const body = response.body as PublicLeadForm;
    expect(body.organizationName).toBe(owner.org.name);
    expect(body.headline).toBe('Get a callback in 10 minutes');
    expect(body.askEmail).toBe(true);
    expect(body).not.toHaveProperty('ownerUserId');
    expect(body).not.toHaveProperty('token');

    const missing = await api.agent.get('/api/v1/public/lead-forms/lf_missing');
    expect(missing.status).toBe(404);
  });

  it('turns a submission from another origin into a lead', async () => {
    const response = await submit(
      form.token,
      {
        name: 'Rukmini Iyer',
        phone: '98765 06001',
        email: 'Rukmini.Iyer@Example.test',
        company: 'Iyer Textiles',
        city: 'Coimbatore',
        message: 'Please call after 6pm',
      },
      'https://shop.example',
    );
    expect(response.status).toBe(201);
    expect((response.body as PublicLeadFormResult).message).toBe(
      'Thank you. We will call you shortly.',
    );

    const leads = await owner.agent.get('/api/v1/leads?q=Rukmini');
    expect(leads.status).toBe(200);
    const listed = (leads.body as Paginated<{ id: string }>).items[0];
    if (!listed) throw new Error('the submission should have created a lead');
    const detail = await owner.agent.get(`/api/v1/leads/${listed.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body as LeadDetail).toMatchObject({
      name: 'Rukmini Iyer',
      phoneE164: '+919876506001',
      email: 'rukmini.iyer@example.test',
      company: 'Iyer Textiles',
      city: 'Coimbatore',
      source: 'website_form',
      sourceDetail: 'Diwali landing page',
      ownerUserId: owner.auth.user.id,
      stageId: openStageId,
    });
    expect((detail.body as LeadDetail).notes).toBe('Please call after 6pm');

    const shown = await owner.agent.get(`/api/v1/lead-forms/${form.id}`);
    expect(shown.status).toBe(200);
    const formDetail = shown.body as LeadFormDetail;
    expect(formDetail.submissionCount).toBe(1);
    expect(formDetail.lastSubmittedAt).not.toBeNull();
    expect(formDetail.recentSubmissions[0]).toMatchObject({
      outcome: 'created',
      name: 'Rukmini Iyer',
      phoneE164: '+919876506001',
    });
  });

  it('answers a repeat phone number the same way and logs the duplicate', async () => {
    const response = await submit(form.token, { name: 'Rukmini Again', phone: '9876506001' });
    expect(response.status).toBe(201);

    const detail = await owner.agent.get(`/api/v1/lead-forms/${form.id}`);
    const shown = detail.body as LeadFormDetail;
    expect(shown.submissionCount).toBe(2);
    expect(shown.recentSubmissions[0]).toMatchObject({
      outcome: 'duplicate',
      detail: 'A lead with this phone number already exists',
      leadId: null,
    });

    const leads = await owner.agent.get('/api/v1/leads?q=Rukmini');
    expect((leads.body as Paginated<LeadDetail>).items).toHaveLength(1);
  });

  it('drops a hidden field and a filled honeypot', async () => {
    const updated = await patch(owner.agent, `/api/v1/lead-forms/${form.id}`).send({
      askEmail: false,
    });
    expect(updated.status).toBe(200);
    expect((updated.body as LeadFormRow).askEmail).toBe(false);

    const hidden = await submit(form.token, {
      name: 'Anand Kulkarni',
      phone: '9876506002',
      email: 'should-not-be-saved@example.test',
    });
    expect(hidden.status).toBe(201);
    const saved = await adminQuery<{ email: string | null }>(
      'SELECT email::text AS email FROM leads WHERE organization_id = $1 AND phone_e164 = $2',
      [owner.org.id, '+919876506002'],
    );
    expect(saved[0]?.email).toBeNull();

    const bot = await submit(form.token, {
      name: 'Spam Bot',
      phone: '9876506003',
      website: 'https://spam.example',
    });
    expect(bot.status).toBe(201);
    const spamLead = await adminQuery(
      'SELECT id FROM leads WHERE organization_id = $1 AND phone_e164 = $2',
      [owner.org.id, '+919876506003'],
    );
    expect(spamLead).toHaveLength(0);
    const submissions = await adminQuery<{ count: string }>(
      'SELECT count(*)::text AS count FROM lead_form_submissions WHERE organization_id = $1',
      [owner.org.id],
    );
    expect(submissions[0]?.count).toBe('3');
  });

  it('validates the phone number like the rest of the product', async () => {
    const response = await submit(form.token, { name: 'Bad Number', phone: '12345' });
    expect(response.status).toBe(422);
    expect(
      (response.body as { error: { details: Record<string, string[]> } }).error.details.phone,
    ).toBeDefined();
  });

  it('stops accepting submissions the moment the form is paused', async () => {
    const paused = await patch(owner.agent, `/api/v1/lead-forms/${form.id}`).send({
      isActive: false,
    });
    expect(paused.status).toBe(200);
    expect((paused.body as LeadFormRow).accepting).toBe(false);

    const page = await api.agent.get(`/api/v1/public/lead-forms/${form.token}`);
    expect(page.status).toBe(404);

    const submission = await submit(form.token, { name: 'Too Late', phone: '9876506004' });
    expect(submission.status).toBe(404);

    const resumed = await patch(owner.agent, `/api/v1/lead-forms/${form.id}`).send({
      isActive: true,
    });
    expect(resumed.status).toBe(200);
  });

  it('scrubs the visitor copy of the name and number when the lead is erased', async () => {
    const submitted = await submit(form.token, { name: 'Erasure Mehta', phone: '9876506005' });
    expect(submitted.status).toBe(201);
    const leads = await adminQuery<{ id: string }>(
      'SELECT id FROM leads WHERE organization_id = $1 AND phone_e164 = $2',
      [owner.org.id, '+919876506005'],
    );
    const leadId = leads[0]?.id;
    if (!leadId) throw new Error('the submission should have created a lead');

    const requested = await mutate(owner.agent, '/api/v1/data/erasure-requests').send({
      leadId,
      reason: 'Customer asked us to forget their enquiry',
    });
    expect(requested.status).toBe(201);
    const requestId = (requested.body as { id: string }).id;

    const approved = await mutate(
      owner.agent,
      `/api/v1/data/erasure-requests/${requestId}/approve`,
    ).send({});
    expect(approved.status).toBe(200);
    expect((approved.body as ErasureResult).removed.formSubmissions).toBe(1);

    const rows = await adminQuery<{ name: string | null; phone_e164: string | null }>(
      `SELECT name, phone_e164 FROM lead_form_submissions
       WHERE organization_id = $1 AND form_id = $2
       ORDER BY created_at DESC`,
      [owner.org.id, form.id],
    );
    expect(rows[0]).toEqual({ name: null, phone_e164: null });
    // The row survives as evidence the form received somebody; only the person is gone.
    expect(rows).toHaveLength(4);
  });

  it('deletes a form and its submissions on request', async () => {
    const removed = await owner.agent
      .delete(`/api/v1/lead-forms/${form.id}`)
      .set('x-csrf-token', csrfOf(owner.agent));
    expect(removed.status).toBe(204);

    const list = await owner.agent.get('/api/v1/lead-forms');
    expect(list.body).toEqual([]);
    const rows = await adminQuery(
      'SELECT id FROM lead_form_submissions WHERE organization_id = $1',
      [owner.org.id],
    );
    expect(rows).toHaveLength(0);
  });
});
