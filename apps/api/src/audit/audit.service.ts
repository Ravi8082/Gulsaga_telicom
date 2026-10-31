// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  actorUserId: string | null;
  actorEmail: string | null;
  metadata?: Record<string, unknown>;
  ipHash?: string | null;
  requestId?: string | null;
}

@Injectable()
export class AuditService {
  /** Must be called inside a tenant transaction so RLS pins the organization. */
  async record(client: PoolClient, organizationId: string, entry: AuditEntry): Promise<void> {
    await client.query(
      `INSERT INTO audit_logs (
         organization_id, actor_user_id, actor_email, action, entity_type, entity_id,
         summary, metadata, ip_hash, request_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        organizationId,
        entry.actorUserId,
        entry.actorEmail,
        entry.action,
        entry.entityType,
        entry.entityId ?? null,
        entry.summary.slice(0, 300),
        JSON.stringify(entry.metadata ?? {}),
        entry.ipHash ?? null,
        entry.requestId ?? null,
      ],
    );
  }
}
