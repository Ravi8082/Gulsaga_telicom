// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import express from 'express';
import request from 'supertest';
import { apiCors } from '../src/common/cors';
import { loadConfig } from '../src/config/config';

/**
 * CORS is what actually decides whether a customer's website may call the embed
 * endpoint, so it is tested without the database in the way.
 */
describe('CORS: the app and the embeddable form use different policies', () => {
  const config = loadConfig();
  const app = express();
  app.use(apiCors(config));
  app.get('/api/v1/public/lead-forms/:token', (_req, res) => {
    res.json({ ok: true });
  });
  app.post('/api/v1/public/lead-forms/:token/submissions', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/v1/leads', (_req, res) => {
    res.json({ ok: true });
  });

  it('reflects any origin for the form, and never offers credentials', async () => {
    const page = await request(app)
      .get('/api/v1/public/lead-forms/lf_test')
      .set('Origin', 'https://shop.example');
    expect(page.status).toBe(200);
    expect(page.headers['access-control-allow-origin']).toBe('https://shop.example');
    expect(page.headers['access-control-allow-credentials']).toBeUndefined();

    const preflight = await request(app)
      .options('/api/v1/public/lead-forms/lf_test/submissions')
      .set('Origin', 'https://shop.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://shop.example');
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');
    expect(preflight.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('keeps every other route on the configured web origin with cookies', async () => {
    const foreign = await request(app).get('/api/v1/leads').set('Origin', 'https://evil.example');
    expect(foreign.headers['access-control-allow-origin']).toBe(config.webOrigin);
    expect(foreign.headers['access-control-allow-credentials']).toBe('true');

    const own = await request(app).get('/api/v1/leads').set('Origin', config.webOrigin);
    expect(own.headers['access-control-allow-origin']).toBe(config.webOrigin);
  });
});
