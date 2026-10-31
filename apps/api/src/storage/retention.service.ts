// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { StorageService } from './storage.service';

export interface RetentionReport {
  driver: 'local' | 's3';
  recordingsRemoved: number;
  organizations: number;
}

interface ExpiredRow {
  organization_id: string;
  call_id: string;
  storage_key: string;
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
    for (const [organizationId, count] of perOrg) {
      await this.db.withTenant(organizationId, null, async (client) => {
        await this.audit.record(client, organizationId, {
          action: 'call.recording_retention_swept',
          entityType: 'organization',
          entityId: null,
          summary: `${count} recording(s) past the retention window were removed`,
          actorUserId: null,
          actorEmail: null,
          metadata: { count, driver: this.storage.driverId },
        });
      });
    }

    return { driver: this.storage.driverId, recordingsRemoved, organizations: perOrg.size };
  }
}
