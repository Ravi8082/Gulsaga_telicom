// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { StorageService } from './storage.service';

export interface RetentionReport {
  driver: 'local' | 's3';
  recordingsRemoved: number;
  messagesRemoved: number;
  transcriptsRemoved: number;
  organizations: number;
}

interface ExpiredRow {
  organization_id: string;
  call_id: string;
  storage_key: string;
}

interface ExpiredMessageRow {
  organization_id: string;
  removed: number;
}

/**
 * Deletes recordings that passed their organization's own
 * data_retention_policies.recording_days, then removes the stored file.
 *
 * Rows go first: a recording that is no longer in the database must not stay on
 * disk. If the file delete fails, the object is unreachable and unreferenced
 * rather than readable past its retention window.
 */
@Injectable()
export class RecordingRetentionService {
  constructor(
    private readonly db: DbService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async run(batch = 200, maxBatches = 25): Promise<RetentionReport> {
    const perOrg = new Map<string, number>();

    for (let pass = 0; pass < maxBatches; pass += 1) {
      const rows = await this.db.withTenant(null, null, (client) =>
        client.query<ExpiredRow>(
          'SELECT organization_id, call_id, storage_key FROM recordings_delete_expired($1)',
          [batch],
        ),
      );
      if (rows.rows.length === 0) break;

      for (const row of rows.rows) {
        await this.storage.remove(row.storage_key);
        perOrg.set(row.organization_id, (perOrg.get(row.organization_id) ?? 0) + 1);
      }
      if (rows.rows.length < batch) break;
    }

    const recordingsRemoved = [...perOrg.values()].reduce((total, count) => total + count, 0);
    const messages = new Map<string, number>();
    for (let pass = 0; pass < maxBatches; pass += 1) {
      const rows = await this.db.withTenant(null, null, (client) =>
        client.query<ExpiredMessageRow>(
          'SELECT organization_id, removed FROM follow_up_messages_delete_expired($1)',
          [batch],
        ),
      );
      if (rows.rows.length === 0) break;

      let deleted = 0;
      for (const row of rows.rows) {
        deleted += row.removed;
        messages.set(row.organization_id, (messages.get(row.organization_id) ?? 0) + row.removed);
      }
      if (deleted < batch) break;
    }

    const messagesRemoved = [...messages.values()].reduce((total, count) => total + count, 0);

    const transcripts = new Map<string, number>();
    for (let pass = 0; pass < maxBatches; pass += 1) {
      const rows = await this.db.withTenant(null, null, (client) =>
        client.query<ExpiredMessageRow>(
          'SELECT organization_id, removed FROM call_transcripts_delete_expired($1)',
          [batch],
        ),
      );
      if (rows.rows.length === 0) break;

      let deleted = 0;
      for (const row of rows.rows) {
        deleted += row.removed;
        transcripts.set(
          row.organization_id,
          (transcripts.get(row.organization_id) ?? 0) + row.removed,
        );
      }
      if (deleted < batch) break;
    }

    const transcriptsRemoved = [...transcripts.values()].reduce((total, count) => total + count, 0);
    const audited = new Set([...perOrg.keys(), ...messages.keys(), ...transcripts.keys()]);
    for (const organizationId of audited) {
      const recordingCount = perOrg.get(organizationId) ?? 0;
      const messageCount = messages.get(organizationId) ?? 0;
      const transcriptCount = transcripts.get(organizationId) ?? 0;
      await this.db.withTenant(organizationId, null, async (client) => {
        if (recordingCount > 0) {
          await this.audit.record(client, organizationId, {
            action: 'call.recording_retention_swept',
            entityType: 'organization',
            entityId: null,
            summary: `${recordingCount} recording(s) past the retention window were removed`,
            actorUserId: null,
            actorEmail: null,
            metadata: { count: recordingCount, driver: this.storage.driverId },
          });
        }
        if (messageCount > 0) {
          await this.audit.record(client, organizationId, {
            action: 'follow_up.retention_swept',
            entityType: 'organization',
            entityId: null,
            summary: `${messageCount} follow-up message(s) past the retention window were removed`,
            actorUserId: null,
            actorEmail: null,
            metadata: { count: messageCount },
          });
        }
        if (transcriptCount > 0) {
          await this.audit.record(client, organizationId, {
            action: 'call.transcript_retention_swept',
            entityType: 'organization',
            entityId: null,
            summary: `${transcriptCount} transcript(s) past the retention window were removed`,
            actorUserId: null,
            actorEmail: null,
            metadata: { count: transcriptCount },
          });
        }
      });
    }

    return {
      driver: this.storage.driverId,
      recordingsRemoved,
      messagesRemoved,
      transcriptsRemoved,
      organizations: audited.size,
    };
  }
}
