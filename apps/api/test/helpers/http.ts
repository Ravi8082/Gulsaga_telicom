// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { CookieAccessInfo } from 'cookiejar';
import { RECORDING_MAX_BYTES, type AuthResponse, type OrganizationDetail } from '@vaani/shared';
import { AppModule } from '../../src/app.module';
import { CSRF_COOKIE } from '../../src/common/cookies';
import { AllExceptionsFilter } from '../../src/common/errors.filter';
import { JsonLogger } from '../../src/common/logger.service';
import { contentSecurityPolicy } from '../../src/common/security-headers';
import { APP_CONFIG, loadConfig, type AppConfig } from '../../src/config/config';

export type CookieAgent = ReturnType<typeof request.agent>;

export interface Api {
  app: INestApplication;
  agent: CookieAgent;
  config: AppConfig;
}

export interface Workspace {
  agent: CookieAgent;
  csrf: string;
  auth: AuthResponse;
  email: string;
  org: OrganizationDetail;
}

const PASSWORD = 'MonsoonDrive2026';

export async function createApi(): Promise<Api> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false, bodyParser: false });
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use('/api/v1/calls', express.raw({ type: 'audio/*', limit: RECORDING_MAX_BYTES }));
  app.use(contentSecurityPolicy(loadConfig()));
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new AllExceptionsFilter(app.get(JsonLogger)));
  await app.init();
  return { app, agent: request.agent(app.getHttpServer()), config: app.get<AppConfig>(APP_CONFIG) };
}

/** The CSRF guard only speaks up once a session cookie is present, which is exactly when a
 *  browser would send the header — so the test client reads the cookie the same way. */
export function csrfOf(agent: CookieAgent): string {
  return agent.jar.getCookie(CSRF_COOKIE, CookieAccessInfo.All)?.value ?? '';
}

export function mutate(agent: CookieAgent, path: string) {
  const requestWithToken = agent.post(path);
  const token = csrfOf(agent);
  return token.length > 0 ? requestWithToken.set('x-csrf-token', token) : requestWithToken;
}

/** A cookie jar of its own, so one test cannot inherit another's session. */
export function freshAgent(api: Api): CookieAgent {
  return request.agent(api.app.getHttpServer());
}

interface Mail {
  to: string;
  purpose: string;
  text: string;
}

export function latestToken(api: Api, to: string, purpose: string): string {
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(api.config.mailboxDir)
      .filter((name) => name.endsWith('.json'))
      .sort();
  } catch {
    files = [];
  }
  for (const name of files.reverse()) {
    const message = JSON.parse(
      fs.readFileSync(path.join(api.config.mailboxDir, name), 'utf8'),
    ) as Mail;
    if (message.to !== to || message.purpose !== purpose) continue;
    const match = /(?:token=|\/invite\/)([A-Za-z0-9_-]{16,})/.exec(message.text);
    if (match?.[1]) return match[1];
  }
  throw new Error(`no "${purpose}" message was written for the test fixture`);
}

/** Register → verify from the file mailbox → create a workspace, on a cookie jar of its own. */
export async function createWorkspace(
  api: Api,
  fullName: string,
  slugHint: string,
): Promise<Workspace> {
  const email = `${slugHint}.${Date.now().toString(36)}@vaani.test`;
  const agent = freshAgent(api);

  const registered = await mutate(agent, '/api/v1/auth/register').send({
    fullName,
    email,
    password: PASSWORD,
    acceptTerms: true,
  });
  if (registered.status !== 201) {
    throw new Error(
      `register failed with ${registered.status}: ${JSON.stringify(registered.body)}`,
    );
  }

  const verified = await mutate(agent, '/api/v1/auth/verify-email').send({
    token: latestToken(api, email, 'email_verification'),
  });
  if (verified.status !== 200) {
    throw new Error(`verify failed with ${verified.status}: ${JSON.stringify(verified.body)}`);
  }

  const created = await mutate(agent, '/api/v1/orgs').send({
    name: `Test ${slugHint}`,
    slug: `t-${slugHint}-${Date.now().toString(36)}`,
    businessType: 'real_estate',
    teamSize: '6_20',
    timezone: 'Asia/Kolkata',
  });
  if (created.status !== 201) {
    throw new Error(`org create failed with ${created.status}: ${JSON.stringify(created.body)}`);
  }

  const detail = await agent.get('/api/v1/orgs/active');
  if (detail.status !== 200) {
    throw new Error(`active org failed with ${detail.status}: ${JSON.stringify(detail.body)}`);
  }

  return {
    agent,
    csrf: csrfOf(agent),
    auth: created.body as AuthResponse,
    email,
    org: detail.body as OrganizationDetail,
  };
}
