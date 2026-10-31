// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Buffer } from 'node:buffer';
import { loadConfig } from '../src/config/config';
import { LocalDriver } from '../src/storage/local-driver';
import { S3Driver } from '../src/storage/s3-driver';

const bucket = new Map<string, { body: Buffer; contentType: string }>();
const seen: string[] = [];
let server: http.Server;
let endpoint = '';

const baseEnv = {
  DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
  AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
  JWT_SECRET: 'test-only-secret-not-used-outside-jest-0000000000000000000000000000',
  NODE_ENV: 'test',
} as const;

function s3Env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...baseEnv, STORAGE_DRIVER: 's3', ...overrides } as NodeJS.ProcessEnv;
}

describe('recording storage drivers', () => {
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const path = (req.url ?? '').split('?')[0] ?? '/';
        seen.push(`${req.method} ${path}`);
        if (req.method === 'PUT') {
          bucket.set(path, {
            body,
            contentType: String(req.headers['content-type'] ?? ''),
          });
          res.setHeader('ETag', '"test"');
          res.writeHead(200);
          res.end();
          return;
        }
        if (req.method === 'GET') {
          const stored = bucket.get(path);
          if (!stored) {
            res.writeHead(404);
            res.end('missing');
            return;
          }
          res.setHeader('Content-Type', stored.contentType);
          res.setHeader('Content-Length', String(stored.body.length));
          res.end(stored.body);
          return;
        }
        if (req.method === 'DELETE') {
          bucket.delete(path);
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(405);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  beforeEach(() => {
    bucket.clear();
    seen.length = 0;
  });

  function driver(): S3Driver {
    return new S3Driver({
      bucket: 'vaani-recordings',
      region: 'ap-south-1',
      endpoint,
      accessKeyId: 'test-access-key',
      secretAccessKey: 'test-secret-key',
    });
  }

  it('requires the bucket, region and credentials before it will run in s3 mode', () => {
    expect(() => loadConfig(s3Env())).toThrow(
      /S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/,
    );
    expect(() =>
      loadConfig(
        s3Env({
          S3_BUCKET: 'b',
          S3_REGION: 'ap-south-1',
          S3_ACCESS_KEY_ID: 'k',
          S3_SECRET_ACCESS_KEY: 's',
          S3_ENDPOINT: 'not-a-url',
        }),
      ),
    ).toThrow(/S3_ENDPOINT/);
    expect(
      loadConfig(
        s3Env({
          S3_BUCKET: 'b',
          S3_REGION: 'ap-south-1',
          S3_ACCESS_KEY_ID: 'k',
          S3_SECRET_ACCESS_KEY: 's',
        }),
      ).storageDriver,
    ).toBe('s3');
  });

  it('defaults to local disk so an unconfigured deploy still records', () => {
    const config = loadConfig({ ...baseEnv } as NodeJS.ProcessEnv);
    expect(config.storageDriver).toBe('local');
    expect(config.recordingUrlTtlSeconds).toBe(300);
  });

  it('puts, reads and deletes path-style objects and keeps the checksum', async () => {
    const subject = driver();
    const audio = Buffer.from('ID3-object-storage-test-bytes');

    const saved = await subject.save('org-1', 'call-1', 'mp3', audio, 'audio/mpeg');

    expect(saved.key).toMatch(/^org-1\/call-1-[0-9a-f-]{36}\.mp3$/);
    expect(saved.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(seen[0]).toBe(`PUT /vaani-recordings/${saved.key}`);
    expect(bucket.get(`/vaani-recordings/${saved.key}`)?.contentType).toBe('audio/mpeg');

    const opened = await subject.open(saved.key);
    const read = Buffer.concat(
      await (async () => {
        const parts: Buffer[] = [];
        for await (const chunk of opened.stream) parts.push(chunk as Buffer);
        return parts;
      })(),
    );
    expect(opened.size).toBe(audio.length);
    expect(read.equals(audio)).toBe(true);

    await subject.remove(saved.key);
    expect(seen.at(-1)).toBe(`DELETE /vaani-recordings/${saved.key}`);
    expect(bucket.has(`/vaani-recordings/${saved.key}`)).toBe(false);
  });

  it('signs a playback link locally, with the expiry it was given', async () => {
    const url = await driver().playbackUrl('org-1/call-1-abc.mp3', 45);
    const parsed = new URL(url);

    expect(parsed.origin).toBe(new URL(endpoint).origin);
    expect(parsed.pathname).toBe('/vaani-recordings/org-1/call-1-abc.mp3');
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('45');
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.searchParams.get('X-Amz-Credential')).toContain('ap-south-1');
    // Signing is pure crypto; nothing above should have reached the fake server.
    expect(seen).toEqual([]);
  });

  it('refuses a storage key that escapes the recording directory', async () => {
    const subject = new LocalDriver(process.cwd());
    await expect(subject.open('../../etc/passwd')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
    });
    await expect(subject.remove('../outside.mpeg')).resolves.toBeUndefined();
  });
});
