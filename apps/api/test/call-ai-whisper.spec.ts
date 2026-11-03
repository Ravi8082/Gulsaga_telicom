// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Logger } from '@nestjs/common';
import { AppError } from '../src/common/app-error';
import {
  CallAiProviders,
  extractiveSummary,
  type CallAiContext,
} from '../src/insights/call-ai.provider';
import { StorageService } from '../src/storage/storage.service';
import { loadConfig } from '../src/config/config';

const secret = 'test-only-secret-not-used-outside-jest-00000000000000000000000';
const BASE_URL = 'http://127.0.0.1:9000';
const API_KEY = 'local-whisper-key-000000000000000000';
let tempDir = '';

function env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    JWT_SECRET: secret,
    CREDENTIAL_ENCRYPTION_KEY: 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function providers(overrides: Record<string, string> = {}) {
  const config = loadConfig(
    env({
      CALL_AI_PROVIDER: 'whisper',
      WHISPER_BASE_URL: BASE_URL,
      RECORDING_DIR: tempDir,
      ...overrides,
    }),
  );
  return { config, providers: new CallAiProviders(config, new StorageService(config)) };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('self-hosted Whisper transcription', () => {
  const audio = Buffer.from('ID3-test-audio-bytes-not-a-real-recording');
  let originalFetch: typeof global.fetch;
  let fetchMock: jest.Mock;
  let loggerSpy: jest.SpyInstance;
  let storage: StorageService;
  let storageKey: string;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaani-whisper-'));
    storage = new StorageService(loadConfig(env({ RECORDING_DIR: tempDir })));
    const saved = await storage.save('org-1', 'call-1', 'mp3', audio, 'audio/mpeg');
    storageKey = saved.key;
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    loggerSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    loggerSpy.mockRestore();
  });

  function context(overrides: Partial<CallAiContext> = {}): CallAiContext {
    return {
      callId: 'call-1',
      leadName: 'Kavya Deshmukh',
      durationSeconds: 214,
      outcome: 'interested',
      disposition: 'Wants a 3BHK brochure',
      notes: 'Asked about parking',
      language: 'en-IN',
      recording: { mimeType: 'audio/mpeg', sizeBytes: audio.length, storageKey },
      ...overrides,
    };
  }

  it('refuses to boot the provider without a server URL, and refuses a non-http one', () => {
    expect(() => loadConfig(env({ CALL_AI_PROVIDER: 'whisper' }))).toThrow(/WHISPER_BASE_URL/);
    expect(() =>
      loadConfig(env({ CALL_AI_PROVIDER: 'whisper', WHISPER_BASE_URL: 'ftp://transcribe.local' })),
    ).toThrow(/http\(s\) URL/);
  });

  it('is configured, needs the recording, and is not marked as a demo', () => {
    const { providers: subject } = providers();
    expect(subject.configured).toBe(true);
    expect(subject.providerName).toBe('whisper');

    const provider = subject.resolve();
    expect(provider.name).toBe('whisper');
    expect(provider.requiresRecording).toBe(true);
  });

  it('transcribes the stored audio over the OpenAI-compatible route', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ text: '  Namaste, parking available hai.  ' }));
    const { providers: subject } = providers();

    const result = await subject.resolve().analyse(context());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/v1/audio/transcriptions`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();

    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('response_format')).toBe('json');
    expect(form.get('language')).toBeNull();
    const sent = form.get('file') as Blob;
    expect(sent.type).toBe('audio/mpeg');
    expect(Buffer.from(await sent.arrayBuffer()).equals(audio)).toBe(true);

    expect(result.transcript).toBe('Namaste, parking available hai.');
    expect(result.summary).toBe('Namaste, parking available hai.');
    expect(result.suggestedDisposition).toBeNull();
    expect(result.score).toBeNull();
    expect(result.sentiment).toBe('positive');
    expect(result.model).toBe('whisper-1');
    expect(result.language).toBe('auto');
  });

  it('sends the bearer key and the language only when they are configured', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ text: 'Haan ji, brochure bhej dijiye.' }));
    const { providers: subject } = providers({ WHISPER_API_KEY: API_KEY, WHISPER_LANGUAGE: 'HI' });

    const result = await subject.resolve().analyse(context());

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${API_KEY}`);
    expect((init.body as FormData).get('language')).toBe('hi');
    expect(result.language).toBe('hi');
  });

  it('fails with a fixed message when the service is unreachable, and logs no secret', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed: ${BASE_URL}`));
    const { providers: subject } = providers({ WHISPER_API_KEY: API_KEY });

    await expect(subject.resolve().analyse(context())).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL',
    });
    try {
      await subject.resolve().analyse(context());
    } catch (error) {
      const message = (error as AppError).message;
      expect(message).toBe('The transcription service could not be reached. Try again later.');
      expect(message).not.toContain(BASE_URL);
    }

    const logged = JSON.stringify(loggerSpy.mock.calls);
    expect(logged).not.toContain(API_KEY);
    expect(logged).not.toContain(BASE_URL);
    expect(logged).not.toContain('Namaste');
  });

  it('maps a rejected request, a timeout and an empty body to 502 without leaking internals', async () => {
    const { providers: subject } = providers();

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'boom' }, 503));
    await expect(subject.resolve().analyse(context())).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL',
    });

    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValueOnce(timeout);
    await expect(subject.resolve().analyse(context())).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL',
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ text: '   ' }));
    await expect(subject.resolve().analyse(context())).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL',
    });

    fetchMock.mockResolvedValueOnce(new Response('<html>not json</html>', { status: 200 }));
    await expect(subject.resolve().analyse(context())).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL',
    });
  });

  it('requires a recording rather than inventing a transcript', async () => {
    const { providers: subject } = providers();

    await expect(subject.resolve().analyse(context({ recording: null }))).rejects.toMatchObject({
      status: 422,
      code: 'RECORDING_REQUIRED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('summarises by quoting whole leading sentences, never by inventing them', () => {
    const short = 'Client ne parking poocha. Brochure chahiye.';
    expect(extractiveSummary(short)).toBe(short);
    expect(extractiveSummary(short, 30)).toBe('Client ne parking poocha. …');

    const long = Array.from(
      { length: 40 },
      (_, index) => `Sentence number ${index + 1} about the office lease.`,
    ).join(' ');
    const summary = extractiveSummary(long, 120);
    expect(summary.length).toBeLessThanOrEqual(122);
    expect(summary.endsWith(' …')).toBe(true);
    for (const sentence of summary.replace(' …', '').split(/(?<=\.)\s+/)) {
      expect(long).toContain(sentence);
    }
  });
});
