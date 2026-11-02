// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import type { CallDetail, LeadDetail } from '@vaani/shared';
import { DbService } from '../src/db/db.service';
import { RecordingRetentionService } from '../src/storage/retention.service';
import { prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  mutate,
  type Api,
  type Workspace,
} from './helpers/http';

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

function put(agent: Workspace['agent'], path: string) {
  return agent.put(path).set('x-csrf-token', csrfOf(agent));
}

describe('phase 4: recording retention', () => {
  let api: Api;
  let owner: Workspace;
  let db: DbService;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    db = api.app.get(DbService);
    owner = await createWorkspace(api, 'Retention Owner', 'retention');
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  const audio = Buffer.from('ID3-retention-test-audio-bytes');

  async function recordedCall(label: string, phone: string): Promise<string> {
    const lead = await mutate(owner.agent, '/api/v1/leads').send({
      name: label,
      phone,
      ownerUserId: owner.auth.user.id,
    });
    expect(lead.status).toBe(201);

    const call = await mutate(owner.agent, '/api/v1/calls').send({
      leadId: (lead.body as LeadDetail).id,
      source: 'web_manual',
      startedAt: pastIso(30),
      durationSeconds: 25,
      outcome: 'connected',
    });
    expect(call.status).toBe(201);
    const callId = (call.body as CallDetail).id;

    const uploaded = await put(owner.agent, `/api/v1/calls/${callId}/recording`)
      .set('content-type', 'audio/mpeg')
      .set('x-recording-consent', 'confirmed')
      .send(audio);
    expect(uploaded.status).toBe(200);
    return callId;
  }

  async function storageKey(callId: string): Promise<string> {
    return db.withTenant(owner.org.id, owner.auth.user.id, async (client) => {
      const row = await client.query<{ storage_key: string }>(
        'SELECT storage_key FROM call_recordings WHERE call_id = $1',
        [callId],
      );
      return row.rows[0]?.storage_key ?? '';
    });
  }

  async function backdate(callId: string, days: number): Promise<void> {
    await db.withTenant(owner.org.id, owner.auth.user.id, (client) =>
      client.query(
        'UPDATE call_recordings SET created_at = now() - make_interval(days => $2) WHERE call_id = $1',
        [callId, days],
      ),
    );
  }

  async function analysedCall(callId: string, daysAgo: number): Promise<void> {
    await db.withTenant(owner.org.id, owner.auth.user.id, async (client) => {
      await client.query(
        `INSERT INTO call_transcripts
           (organization_id, call_id, provider, transcript, created_at, updated_at)
         VALUES ($1, $2, 'stub', '[Demo transcript — no audio was processed]',
                 now() - make_interval(days => $3), now())`,
        [owner.org.id, callId, daysAgo],
      );
      await client.query(
        `INSERT INTO call_insights
           (organization_id, call_id, provider, model, summary, sentiment, created_at, updated_at)
         VALUES ($1, $2, 'stub', 'stub-v1', 'Demo call summary', 'neutral',
                 now() - make_interval(days => $3), now())`,
        [owner.org.id, callId, daysAgo],
      );
    });
  }

  async function intelligenceState(
    callId: string,
  ): Promise<{ transcripts: number; insights: number }> {
    return db.withTenant(owner.org.id, owner.auth.user.id, async (client) => {
      const transcripts = await client.query('SELECT 1 FROM call_transcripts WHERE call_id = $1', [
        callId,
      ]);
      const insights = await client.query('SELECT 1 FROM call_insights WHERE call_id = $1', [
        callId,
      ]);
      return {
        transcripts: transcripts.rowCount ?? 0,
        insights: insights.rowCount ?? 0,
      };
    });
  }

  async function recordingState(callId: string): Promise<{ count: number; status: string }> {
    return db.withTenant(owner.org.id, owner.auth.user.id, async (client) => {
      const recordings = await client.query('SELECT 1 FROM call_recordings WHERE call_id = $1', [
        callId,
      ]);
      const call = await client.query<{ recording_status: string }>(
        'SELECT recording_status FROM calls WHERE id = $1',
        [callId],
      );
      return { count: recordings.rowCount ?? 0, status: call.rows[0]?.recording_status ?? 'gone' };
    });
  }

  it('deletes expired recordings and their files, and leaves fresh ones alone', async () => {
    const oldCallId = await recordedCall('Retention Old', '9876500401');
    const freshCallId = await recordedCall('Retention Fresh', '9876500402');
    const oldKey = await storageKey(oldCallId);
    const filePath = path.join(api.config.recordingDir, oldKey);
    expect(fs.existsSync(filePath)).toBe(true);

    await backdate(oldCallId, 120);

    const report = await api.app.get(RecordingRetentionService).run(50);
    expect(report.driver).toBe('local');
    expect(report.recordingsRemoved).toBeGreaterThanOrEqual(1);
    expect(report.organizations).toBeGreaterThanOrEqual(1);

    expect(await recordingState(oldCallId)).toEqual({ count: 0, status: 'none' });
    expect(fs.existsSync(filePath)).toBe(false);
    expect(await recordingState(freshCallId)).toMatchObject({ count: 1, status: 'available' });

    const audits = await db.withTenant(owner.org.id, owner.auth.user.id, (client) =>
      client.query<{ summary: string }>(
        "SELECT summary FROM audit_logs WHERE action = 'call.recording_retention_swept' ORDER BY id DESC LIMIT 1",
      ),
    );
    expect(audits.rows[0]?.summary).toMatch(/recording\(s\) past the retention window/);
  });

  it('deletes transcripts and their derived insights past transcript_days, and leaves fresh ones', async () => {
    const expiredCallId = await recordedCall('Transcript Expired', '9876500403');
    const freshCallId = await recordedCall('Transcript Fresh', '9876500404');
    await analysedCall(expiredCallId, 400);
    await analysedCall(freshCallId, 10);
    expect(await intelligenceState(expiredCallId)).toEqual({ transcripts: 1, insights: 1 });

    const report = await api.app.get(RecordingRetentionService).run(50);
    expect(report.transcriptsRemoved).toBeGreaterThanOrEqual(1);

    expect(await intelligenceState(expiredCallId)).toEqual({ transcripts: 0, insights: 0 });
    expect(await intelligenceState(freshCallId)).toEqual({ transcripts: 1, insights: 1 });

    const audits = await db.withTenant(owner.org.id, owner.auth.user.id, (client) =>
      client.query<{ summary: string }>(
        "SELECT summary FROM audit_logs WHERE action = 'call.transcript_retention_swept' ORDER BY id DESC LIMIT 1",
      ),
    );
    expect(audits.rows[0]?.summary).toMatch(/transcript\(s\) past the retention window/);
  });

  it('treats a zero batch size as a no-op rather than sweeping the table', async () => {
    await expect(api.app.get(RecordingRetentionService).run(0)).resolves.toMatchObject({
      recordingsRemoved: 0,
      transcriptsRemoved: 0,
    });
  });
});
