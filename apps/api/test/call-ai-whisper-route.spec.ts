// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CallDetail, CallIntelligence, LeadDetail } from '@vaani/shared';
import { Logger } from '@nestjs/common';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  mutate,
  type Api,
  type Workspace,
} from './helpers/http';

const BASE_URL = 'http://127.0.0.1:9000';
const API_KEY = 'local-whisper-key-000000000000000000';
const AUDIO = Buffer.from('ID3-test-audio-bytes-not-a-real-recording');

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

describe('whisper transcription through the analyse route', () => {
  let api: Api;
  let owner: Workspace;
  let callId: string;
  let tempDir: string;
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;
  let loggerSpy: jest.SpyInstance;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaani-whisper-route-'));
    process.env.CALL_AI_PROVIDER = 'whisper';
    process.env.WHISPER_BASE_URL = BASE_URL;
    process.env.WHISPER_API_KEY = API_KEY;
    process.env.RECORDING_DIR = tempDir;

    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Whisper Owner', 'whisper-route');

    const lead = await mutate(owner.agent, '/api/v1/leads').send({
      name: 'Meera Iyer',
      phone: '9876500301',
    });
    expect(lead.status).toBe(201);

    const logged = await mutate(owner.agent, '/api/v1/calls').send({
      leadId: (lead.body as LeadDetail).id,
      source: 'android_manual',
      clientCallId: 'whisper-route-call',
      startedAt: pastIso(30),
      durationSeconds: 95,
      outcome: 'interested',
    });
    expect(logged.status).toBe(201);
    callId = (logged.body as CallDetail).id;
  }, 180_000);

  afterAll(async () => {
    await api?.app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
    delete process.env.CALL_AI_PROVIDER;
    delete process.env.WHISPER_BASE_URL;
    delete process.env.WHISPER_API_KEY;
    delete process.env.RECORDING_DIR;
  });

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    loggerSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    loggerSpy.mockRestore();
  });

  it('refuses to analyse a call with no recording, then transcribes the uploaded one', async () => {
    const early = await mutate(owner.agent, `/api/v1/calls/${callId}/analyse`);
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('RECORDING_REQUIRED');
    expect(fetchMock).not.toHaveBeenCalled();

    const uploaded = await owner.agent
      .put(`/api/v1/calls/${callId}/recording`)
      .set('x-csrf-token', csrfOf(owner.agent))
      .set('content-type', 'audio/mpeg')
      .set('x-recording-consent', 'confirmed')
      .send(AUDIO);
    expect(uploaded.status).toBe(200);

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ text: 'Client ko 3BHK chahiye, March possession.' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const analysed = await mutate(owner.agent, `/api/v1/calls/${callId}/analyse`);
    expect(analysed.status).toBe(200);
    const result = analysed.body as CallIntelligence;

    expect(result.analysis).toEqual({ configured: true, provider: 'whisper', demo: false });
    expect(result.transcript?.provider).toBe('whisper');
    expect(result.transcript?.text).toBe('Client ko 3BHK chahiye, March possession.');
    expect(result.insight?.model).toBe('whisper-1');
    expect(result.insight?.summary).toBe('Client ko 3BHK chahiye, March possession.');
    expect(result.insight?.suggestedDisposition).toBeNull();

    // The stored bytes reached the transcriber unchanged.
    const sent = (fetchMock.mock.calls[0]?.[1] as RequestInit).body as FormData;
    expect(Buffer.from(await (sent.get('file') as Blob).arrayBuffer()).equals(AUDIO)).toBe(true);
    const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${API_KEY}`);

    const transcripts = await adminQuery<{ provider: string; text: string }>(
      'SELECT provider, transcript AS text FROM call_transcripts WHERE call_id = $1',
      [callId],
    );
    expect(transcripts).toEqual([
      { provider: 'whisper', text: 'Client ko 3BHK chahiye, March possession.' },
    ]);

    const audits = await adminQuery<{ metadata: unknown }>(
      `SELECT metadata FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2 AND action = 'call.analysed'`,
      [owner.org.id, callId],
    );
    expect(audits[0]?.metadata).toEqual({ provider: 'whisper' });
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain('3BHK');
  });
});
