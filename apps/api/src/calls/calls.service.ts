// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  callLogEntrySchema,
  CALL_LOG_SYNC_MAX_AGE_DAYS,
  RECORDING_MAX_BYTES,
  RECORDING_MIME_TYPES,
  toIndianE164,
  type CallDetail,
  type CallListQuery,
  type CallLogSyncResult,
  type CallLogEntryInput,
  type CallLogSyncItem,
  type CallRecordingInfo,
  type CallRow,
  type CreateCallInput,
  type LeadOutcome,
  type Paginated,
  type RecordingMimeType,
  type UpdateCallInput,
} from '@vaani/shared';
import type { Readable } from 'node:stream';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { leadScopeFilter, requireOrg, resolveLeadScope } from '../leads/lead-access';
import { StorageService } from '../storage/storage.service';
import { callScopeFilter, requireCallLogPermission, resolveCallScope } from './call-access';

interface CallDbRow {
  id: string;
  lead_id: string;
  lead_name: string;
  lead_phone_e164: string;
  agent_user_id: string;
  agent_name: string;
  direction: CallRow['direction'];
  source: CallRow['source'];
  started_at: Date;
  ended_at: Date | null;
  duration_seconds: number;
  outcome: LeadOutcome;
  disposition: string | null;
  notes: string | null;
  recording_status: CallRow['recordingStatus'];
  next_follow_up_at: Date | null;
  created_at: Date;
  updated_at: Date;
  recording_id: string | null;
  recording_mime_type: RecordingMimeType | null;
  recording_size_bytes: string | null;
  recording_consent_at: Date | null;
  recording_created_at: Date | null;
}

interface RecordingMeta {
  key: string;
  mimeType: RecordingMimeType;
  callId: string;
}

const CALL_COLUMNS = `
  c.id, c.lead_id, l.name AS lead_name, l.phone_e164 AS lead_phone_e164,
  c.agent_user_id, u.full_name AS agent_name, c.direction, c.source,
  c.started_at, c.ended_at, c.duration_seconds, c.outcome, c.disposition, c.notes,
  c.recording_status, c.next_follow_up_at, c.created_at, c.updated_at,
  r.id AS recording_id, r.mime_type AS recording_mime_type,
  r.size_bytes AS recording_size_bytes, r.consent_confirmed_at AS recording_consent_at,
  r.created_at AS recording_created_at`;

const CALL_FROM = `
  FROM calls c
  JOIN leads l ON l.id = c.lead_id AND l.organization_id = c.organization_id
  JOIN users u ON u.id = c.agent_user_id
  LEFT JOIN call_recordings r ON r.call_id = c.id`;

const SORT_SQL: Record<CallListQuery['sort'], string> = {
  recent: 'c.started_at DESC, c.id DESC',
  oldest: 'c.started_at ASC, c.id ASC',
};

const RECORDING_EXTENSION: Record<RecordingMimeType, string> = {
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/3gpp': '3gp',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
};

function mapCall(row: CallDbRow): CallRow {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    leadPhoneE164: row.lead_phone_e164,
    agentUserId: row.agent_user_id,
    agentName: row.agent_name,
    direction: row.direction,
    source: row.source,
    startedAt: row.started_at.toISOString(),
    endedAt: row.ended_at?.toISOString() ?? null,
    durationSeconds: row.duration_seconds,
    outcome: row.outcome,
    disposition: row.disposition,
    notes: row.notes,
    recordingStatus: row.recording_status,
    nextFollowUpAt: row.next_follow_up_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function recordingInfo(row: CallDbRow): CallRecordingInfo | null {
  if (!row.recording_id || !row.recording_mime_type || !row.recording_consent_at) return null;
  return {
    id: row.recording_id,
    mimeType: row.recording_mime_type,
    sizeBytes: Number(row.recording_size_bytes ?? 0),
    consentConfirmedAt: row.recording_consent_at.toISOString(),
    createdAt: (row.recording_created_at ?? row.created_at).toISOString(),
  };
}

function summaryForCall(
  outcome: LeadOutcome,
  disposition: string | null | undefined,
  notes: string | null | undefined,
): string {
  return (disposition?.trim() || notes?.trim() || outcome.replace(/_/g, ' ')).slice(0, 300);
}

function isRecordingMime(value: string): value is RecordingMimeType {
  return (RECORDING_MIME_TYPES as readonly string[]).includes(value);
}

function assertRecentCall(startedAt: Date): void {
  const now = Date.now();
  const oldest = now - CALL_LOG_SYNC_MAX_AGE_DAYS * 86_400_000;
  if (startedAt.getTime() > now + 5 * 60_000) {
    throw new AppError(422, 'VALIDATION_FAILED', 'A call cannot start in the future', {
      startedAt: ['A call cannot start in the future'],
    });
  }
  if (startedAt.getTime() < oldest) {
    throw new AppError(422, 'VALIDATION_FAILED', 'Calls older than 90 days are not accepted', {
      startedAt: ['Calls older than 90 days are not accepted'],
    });
  }
}

@Injectable()
export class CallsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ------------------------------------------------------------------ reads

  async list(auth: AuthContext, query: CallListQuery): Promise<Paginated<CallRow>> {
    const orgId = requireOrg(auth);
    const scope = callScopeFilter(auth, resolveCallScope(auth));
    const conditions = [scope.where];
    const params = [...scope.params];

    if (query.leadId) {
      params.push(query.leadId);
      conditions.push(`c.lead_id = $${params.length}`);
    }
    if (query.agentUserId) {
      params.push(query.agentUserId);
      conditions.push(`c.agent_user_id = $${params.length}`);
    }
    if (query.outcome) {
      params.push(query.outcome);
      conditions.push(`c.outcome = $${params.length}`);
    }
    if (query.from) {
      params.push(query.from);
      conditions.push(`c.started_at >= $${params.length}::timestamptz`);
    }
    if (query.to) {
      params.push(query.to);
      conditions.push(`c.started_at <= $${params.length}::timestamptz`);
    }

    const whereSql = conditions.join(' AND ');
    const offset = (query.page - 1) * query.pageSize;

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const total = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM calls c WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query<CallDbRow>(
        `SELECT ${CALL_COLUMNS} ${CALL_FROM}
         WHERE ${whereSql}
         ORDER BY ${SORT_SQL[query.sort]}
         LIMIT ${query.pageSize} OFFSET ${offset}`,
        params,
      );
      return {
        items: rows.rows.map(mapCall),
        total: total.rows[0]?.count ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  async getDetail(auth: AuthContext, callId: string): Promise<CallDetail> {
    const orgId = requireOrg(auth);
    const scope = callScopeFilter(auth, resolveCallScope(auth));
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const row = await this.readCallRow(client, callId, scope);
      return { ...mapCall(row), recording: recordingInfo(row) };
    });
  }

  // ----------------------------------------------------------------- writes

  async create(
    auth: AuthContext,
    input: CreateCallInput,
    req?: AuthedRequest,
  ): Promise<CallDetail> {
    requireCallLogPermission(auth);
    const orgId = requireOrg(auth);
    const leadScope = leadScopeFilter(auth, resolveLeadScope(auth));
    const startedAt = new Date(input.startedAt);
    assertRecentCall(startedAt);
    const endedAt = input.endedAt ? new Date(input.endedAt) : null;
    const hasFollowUp = Object.prototype.hasOwnProperty.call(input, 'nextFollowUpAt');

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const lead = await client.query<{ id: string }>(
        `SELECT l.id FROM leads l
         WHERE ${leadScope.where} AND l.id = $${leadScope.params.length + 1}
           AND l.status <> 'archived'`,
        [...leadScope.params, input.leadId],
      );
      if (lead.rowCount === 0) {
        throw new AppError(404, 'NOT_FOUND', 'Lead not found');
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO calls (
           organization_id, lead_id, agent_user_id, direction, source, client_call_id,
           started_at, ended_at, duration_seconds, outcome, disposition, notes, next_follow_up_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (organization_id, agent_user_id, client_call_id)
           WHERE client_call_id IS NOT NULL
         DO NOTHING
         RETURNING id`,
        [
          orgId,
          input.leadId,
          auth.userId,
          input.direction,
          input.source,
          input.clientCallId ?? null,
          startedAt,
          endedAt,
          input.durationSeconds,
          input.outcome,
          input.disposition ?? null,
          input.notes ?? null,
          input.nextFollowUpAt ?? null,
        ],
      );

      let callId = inserted.rows[0]?.id;
      if (!callId && input.clientCallId) {
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM calls
           WHERE organization_id = $1 AND agent_user_id = $2 AND client_call_id = $3`,
          [orgId, auth.userId, input.clientCallId],
        );
        callId = existing.rows[0]?.id;
      }
      if (!callId) throw new AppError(500, 'INTERNAL', 'The call could not be recorded');

      if (inserted.rowCount) {
        await this.insertActivity(
          client,
          orgId,
          input.leadId,
          auth.userId,
          input.outcome,
          summaryForCall(input.outcome, input.disposition, input.notes),
          input.nextFollowUpAt ?? null,
        );
        await client.query(
          `UPDATE leads SET
             last_activity_at = GREATEST(COALESCE(last_activity_at, $3), $3),
             last_outcome = $4,
             next_follow_up_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE next_follow_up_at END
           WHERE id = $1 AND organization_id = $2`,
          [
            input.leadId,
            orgId,
            startedAt,
            input.outcome,
            hasFollowUp,
            input.nextFollowUpAt ?? null,
          ],
        );
        await this.audit.record(client, orgId, {
          action: 'call.logged',
          entityType: 'call',
          entityId: callId,
          summary: 'Call logged',
          actorUserId: auth.userId,
          actorEmail: auth.email,
          ...auditRequestMeta(req),
        });
      }

      const row = await this.readCallRow(client, callId, {
        where: 'c.organization_id = $1',
        params: [orgId],
      });
      return { ...mapCall(row), recording: recordingInfo(row) };
    });
  }

  async update(
    auth: AuthContext,
    callId: string,
    input: UpdateCallInput,
    req?: AuthedRequest,
  ): Promise<CallDetail> {
    requireCallLogPermission(auth);
    const orgId = requireOrg(auth);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const own = await client.query<{ id: string; lead_id: string }>(
        `SELECT c.id, c.lead_id FROM calls c
         WHERE c.organization_id = $1 AND c.agent_user_id = $2 AND c.id = $3`,
        [orgId, auth.userId, callId],
      );
      if (own.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Call not found');

      const sets: string[] = [];
      const params: unknown[] = [callId, orgId];
      const set = (sql: string, value: unknown): void => {
        params.push(value);
        sets.push(sql.replace('?', `$${params.length}`));
      };

      if (input.outcome !== undefined) set('outcome = ?', input.outcome);
      if (input.disposition !== undefined) set('disposition = ?', input.disposition ?? null);
      if (input.notes !== undefined) set('notes = ?', input.notes ?? null);
      if (input.nextFollowUpAt !== undefined)
        set('next_follow_up_at = ?', input.nextFollowUpAt ?? null);

      if (sets.length === 0) {
        const row = await this.readCallRow(client, callId, {
          where: 'c.organization_id = $1',
          params: [orgId],
        });
        return { ...mapCall(row), recording: recordingInfo(row) };
      }

      await client.query(
        `UPDATE calls SET ${sets.join(', ')} WHERE id = $1 AND organization_id = $2`,
        params,
      );
      if (input.outcome !== undefined) {
        await client.query(
          `UPDATE leads SET last_outcome = $2 WHERE id = $1 AND organization_id = $3`,
          [own.rows[0]?.lead_id, input.outcome, orgId],
        );
      }
      await this.audit.record(client, orgId, {
        action: 'call.updated',
        entityType: 'call',
        entityId: callId,
        summary: 'Call wrap-up updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      const row = await this.readCallRow(client, callId, {
        where: 'c.organization_id = $1',
        params: [orgId],
      });
      return { ...mapCall(row), recording: recordingInfo(row) };
    });
  }

  /**
   * Device call-log sync. The client matches numbers locally; this endpoint checks
   * each number against the caller's own leads again. Anything else is counted as
   * discarded and is never written to a table, a log line or an audit row.
   */
  async syncCallLog(
    auth: AuthContext,
    entries: unknown[],
    req?: AuthedRequest,
  ): Promise<CallLogSyncResult> {
    requireCallLogPermission(auth);
    const orgId = requireOrg(auth);

    const valid: { index: number; data: CallLogEntryInput; startedAt: Date; phone: string }[] = [];
    const items: CallLogSyncItem[] = [];
    let matched = 0;
    let discarded = 0;
    let duplicates = 0;
    let invalid = 0;

    // Every entry lands in exactly one bucket, so the caller can always add the
    // counters back up to `received`. Entries outside the time window used to be
    // dropped without a count.
    entries.forEach((entry, index) => {
      const parsed = callLogEntrySchema.safeParse(entry);
      const phone = parsed.success ? toIndianE164(parsed.data.phone) : null;
      if (!parsed.success || !phone) {
        items.push({ index, status: 'failed' });
        return;
      }
      const startedAt = new Date(parsed.data.startedAt);
      if (startedAt.getTime() > Date.now() + 5 * 60_000) {
        invalid += 1;
        items.push({ index, status: 'invalid', reason: 'time_future' });
        return;
      }
      if (startedAt.getTime() < Date.now() - CALL_LOG_SYNC_MAX_AGE_DAYS * 86_400_000) {
        invalid += 1;
        items.push({ index, status: 'invalid', reason: 'time_too_old' });
        return;
      }
      valid.push({ index, data: parsed.data, startedAt, phone });
    });

    await this.db.withTenant(orgId, auth.userId, async (client) => {
      const phones = [...new Set(valid.map((entry) => entry.phone))];
      const leads = await client.query<{ id: string; phone_e164: string }>(
        `SELECT id, phone_e164 FROM leads
         WHERE organization_id = $1 AND owner_user_id = $2
           AND status <> 'archived' AND phone_e164 = ANY($3::text[])`,
        [orgId, auth.userId, phones],
      );
      const leadByPhone = new Map(leads.rows.map((row) => [row.phone_e164, row.id]));

      for (const entry of valid) {
        const leadId = leadByPhone.get(entry.phone);
        if (!leadId) {
          discarded += 1;
          items.push({ index: entry.index, status: 'discarded' });
          continue;
        }
        await client.query('SAVEPOINT call_sync_entry');
        try {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO calls (
               organization_id, lead_id, agent_user_id, direction, source, client_call_id,
               started_at, duration_seconds, outcome
             ) VALUES ($1,$2,$3,$4,'android_call_log',$5,$6,$7,$8)
             ON CONFLICT (organization_id, agent_user_id, client_call_id)
               WHERE client_call_id IS NOT NULL
             DO NOTHING
             RETURNING id`,
            [
              orgId,
              leadId,
              auth.userId,
              entry.data.direction,
              entry.data.clientCallId,
              entry.startedAt,
              entry.data.durationSeconds,
              entry.data.outcome,
            ],
          );
          const callId = inserted.rows[0]?.id;
          if (!callId) {
            duplicates += 1;
            items.push({ index: entry.index, status: 'duplicate', leadId });
          } else {
            matched += 1;
            await this.insertActivity(
              client,
              orgId,
              leadId,
              auth.userId,
              entry.data.outcome,
              'Call synced from the device',
              null,
            );
            await client.query(
              `UPDATE leads SET
                 last_outcome = CASE
                   WHEN COALESCE(last_activity_at, 'epoch'::timestamptz) <= $3 THEN $4
                   ELSE last_outcome
                 END,
                 last_activity_at = GREATEST(COALESCE(last_activity_at, $3), $3)
               WHERE id = $1 AND organization_id = $2`,
              [leadId, orgId, entry.startedAt, entry.data.outcome],
            );
            items.push({ index: entry.index, status: 'created', callId, leadId });
          }
          await client.query('RELEASE SAVEPOINT call_sync_entry');
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT call_sync_entry');
          items.push({ index: entry.index, status: 'failed' });
        }
      }

      await this.audit.record(client, orgId, {
        action: 'call.sync_run',
        entityType: 'call',
        entityId: null,
        summary: `Device call log synced: ${matched} recorded, ${discarded} discarded`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: {
          received: entries.length,
          matched,
          discarded,
          duplicates,
          invalid,
          failed: items.filter((item) => item.status === 'failed').length,
        },
        ...auditRequestMeta(req),
      });
    });

    items.sort((a, b) => a.index - b.index);
    return {
      received: entries.length,
      matched,
      discarded,
      duplicates,
      invalid,
      failed: items.filter((item) => item.status === 'failed').length,
      items,
    };
  }

  // -------------------------------------------------------------- recordings

  async uploadRecording(
    auth: AuthContext,
    callId: string,
    mimeType: string,
    data: Buffer,
    consentConfirmed: boolean,
    req?: AuthedRequest,
  ): Promise<CallRecordingInfo> {
    const orgId = requireOrg(auth);
    if (!consentConfirmed) {
      throw new AppError(
        422,
        'CONSENT_REQUIRED',
        'Confirm that you may keep and review this recording',
      );
    }
    if (data.length === 0) {
      throw new AppError(422, 'VALIDATION_FAILED', 'The recording file is empty');
    }
    if (data.length > RECORDING_MAX_BYTES) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'The recording must be 25 MB or smaller');
    }
    if (!isRecordingMime(mimeType)) {
      throw new AppError(422, 'VALIDATION_FAILED', 'That audio format is not supported', {
        file: ['Upload an m4a, mp3, aac, 3gp, ogg, wav or webm recording'],
      });
    }

    const saved = await this.storage.save(
      orgId,
      callId,
      RECORDING_EXTENSION[mimeType],
      data,
      mimeType,
    );
    let previousKey: string | null = null;

    try {
      const info = await this.db.withTenant(orgId, auth.userId, async (client) => {
        const call = await client.query<{ id: string }>(
          `SELECT id FROM calls
           WHERE organization_id = $1 AND agent_user_id = $2 AND id = $3`,
          [orgId, auth.userId, callId],
        );
        if (call.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Call not found');

        const old = await client.query<{ storage_key: string }>(
          'SELECT storage_key FROM call_recordings WHERE call_id = $1 AND organization_id = $2',
          [callId, orgId],
        );
        previousKey = old.rows[0]?.storage_key ?? null;

        const upserted = await client.query<{ id: string; created_at: Date }>(
          `INSERT INTO call_recordings (
             organization_id, call_id, storage_key, mime_type, size_bytes, sha256,
             consent_confirmed_at, uploaded_by
           ) VALUES ($1,$2,$3,$4,$5,$6,now(),$7)
           ON CONFLICT (call_id) DO UPDATE SET
             storage_key = EXCLUDED.storage_key,
             mime_type = EXCLUDED.mime_type,
             size_bytes = EXCLUDED.size_bytes,
             sha256 = EXCLUDED.sha256,
             consent_confirmed_at = EXCLUDED.consent_confirmed_at,
             uploaded_by = EXCLUDED.uploaded_by
           RETURNING id, created_at`,
          [orgId, callId, saved.key, mimeType, data.length, saved.sha256, auth.userId],
        );
        await client.query(
          "UPDATE calls SET recording_status = 'available' WHERE id = $1 AND organization_id = $2",
          [callId, orgId],
        );
        await this.audit.record(client, orgId, {
          action: 'call.recording_uploaded',
          entityType: 'call',
          entityId: callId,
          summary: 'Recording attached to a call',
          actorUserId: auth.userId,
          actorEmail: auth.email,
          ...auditRequestMeta(req),
        });

        const row = upserted.rows[0];
        if (!row) throw new AppError(500, 'INTERNAL', 'The recording could not be saved');
        return {
          id: row.id,
          mimeType,
          sizeBytes: data.length,
          consentConfirmedAt: new Date().toISOString(),
          createdAt: row.created_at.toISOString(),
        };
      });
      if (previousKey && previousKey !== saved.key) {
        await this.storage.remove(previousKey);
      }
      return info;
    } catch (error) {
      await this.storage.remove(saved.key);
      throw error;
    }
  }

  /**
   * Playback is resolved here, not in the controller: object storage hands the
   * client a short-lived link, local disk streams through Node. Both audit the
   * listen before any bytes or link move.
   */
  async playRecording(
    auth: AuthContext,
    callId: string,
    req?: AuthedRequest,
  ): Promise<
    | { kind: 'stream'; stream: Readable; size: number; mimeType: string }
    | { kind: 'url'; url: string; mimeType: string }
  > {
    const orgId = requireOrg(auth);
    const scope = callScopeFilter(auth, resolveCallScope(auth));

    const meta = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const row = await this.readCallRow(client, callId, scope);
      if (!row.recording_id || !row.recording_mime_type) {
        throw new AppError(404, 'NOT_FOUND', 'This call has no recording');
      }
      const key = await client.query<{ storage_key: string; size_bytes: string }>(
        'SELECT storage_key, size_bytes FROM call_recordings WHERE id = $1 AND organization_id = $2',
        [row.recording_id, orgId],
      );
      const stored = key.rows[0];
      if (!stored) throw new AppError(404, 'NOT_FOUND', 'This call has no recording');
      return {
        key: stored.storage_key,
        mimeType: row.recording_mime_type,
        callId,
      } satisfies RecordingMeta;
    });

    await this.db.withTenant(orgId, auth.userId, async (client) => {
      await this.audit.record(client, orgId, {
        action: 'call.recording_played',
        entityType: 'call',
        entityId: callId,
        summary: 'Recording opened',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
    });

    const url = await this.storage.playbackUrl(meta.key);
    if (url) return { kind: 'url', url, mimeType: meta.mimeType };
    const file = await this.storage.open(meta.key);
    return { kind: 'stream', stream: file.stream, size: file.size, mimeType: meta.mimeType };
  }

  async deleteRecording(auth: AuthContext, callId: string, req?: AuthedRequest): Promise<void> {
    const orgId = requireOrg(auth);
    const key = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const call = await client.query<{ id: string }>(
        `SELECT id FROM calls
         WHERE organization_id = $1 AND agent_user_id = $2 AND id = $3`,
        [orgId, auth.userId, callId],
      );
      if (call.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Call not found');

      const removed = await client.query<{ storage_key: string }>(
        'DELETE FROM call_recordings WHERE call_id = $1 AND organization_id = $2 RETURNING storage_key',
        [callId, orgId],
      );
      const storageKey = removed.rows[0]?.storage_key;
      if (!storageKey) throw new AppError(404, 'NOT_FOUND', 'This call has no recording');
      await client.query(
        "UPDATE calls SET recording_status = 'none' WHERE id = $1 AND organization_id = $2",
        [callId, orgId],
      );
      await this.audit.record(client, orgId, {
        action: 'call.recording_deleted',
        entityType: 'call',
        entityId: callId,
        summary: 'Recording removed',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return storageKey;
    });
    await this.storage.remove(key);
  }

  // ---------------------------------------------------------------- helpers

  private async insertActivity(
    client: PoolClient,
    orgId: string,
    leadId: string,
    actorUserId: string,
    outcome: LeadOutcome,
    summary: string,
    nextFollowUpAt: string | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO lead_activities
         (organization_id, lead_id, actor_user_id, kind, outcome, summary, next_follow_up_at)
       VALUES ($1,$2,$3,'call',$4,$5,$6)`,
      [orgId, leadId, actorUserId, outcome, summary, nextFollowUpAt],
    );
  }

  private async readCallRow(
    client: PoolClient,
    callId: string,
    scope: { where: string; params: unknown[] },
  ): Promise<CallDbRow> {
    const result = await client.query<CallDbRow>(
      `SELECT ${CALL_COLUMNS} ${CALL_FROM}
       WHERE ${scope.where} AND c.id = $${scope.params.length + 1}`,
      [...scope.params, callId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Call not found');
    return row;
  }
}
