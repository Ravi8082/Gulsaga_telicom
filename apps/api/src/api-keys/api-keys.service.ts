// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  API_KEY_LIST_LIMIT,
  API_KEY_TOKEN_PREFIX,
  type ApiKeyRow,
  type ApiKeyScope,
  type CreateApiKeyInput,
  type CreatedApiKey,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';

interface ApiKeyDbRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_by_name: string | null;
  last_used_at: Date | null;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
}

const KEY_SELECT = `SELECT k.id, k.name, k.key_prefix, k.scopes,
        creator.full_name AS created_by_name,
        k.last_used_at, k.expires_at, k.revoked_at, k.created_at
 FROM api_keys k
 LEFT JOIN users creator ON creator.id = k.created_by`;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function mapKey(row: ApiKeyDbRow): ApiKeyRow {
  return {
    id: row.id,
    name: row.name,
    prefix: `${API_KEY_TOKEN_PREFIX}${row.key_prefix}`,
    scopes: row.scopes as ApiKeyScope[],
    createdByName: row.created_by_name,
    lastUsedAt: row.last_used_at ? row.last_used_at.toISOString() : null,
    expiresAt: row.expires_at.toISOString(),
    revokedAt: row.revoked_at ? row.revoked_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<ApiKeyRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<ApiKeyDbRow>(
        `${KEY_SELECT} WHERE k.organization_id = $1
         ORDER BY k.created_at DESC LIMIT $2`,
        [orgId, API_KEY_LIST_LIMIT],
      );
      return result.rows.map(mapKey);
    });
  }

  async create(
    auth: AuthContext,
    input: CreateApiKeyInput,
    req?: AuthedRequest,
  ): Promise<CreatedApiKey> {
    const orgId = requireOrg(auth);
    const secret = randomBytes(32).toString('base64url');
    const token = `${API_KEY_TOKEN_PREFIX}${secret}`;
    const prefix = secret.slice(0, 8);
    const expiresAt = new Date(Date.now() + input.expiresInDays * 86_400_000);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO api_keys
           (organization_id, name, key_prefix, key_hash, scopes, created_by, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id`,
        [orgId, input.name, prefix, sha256Hex(token), input.scopes, auth.userId, expiresAt],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new AppError(500, 'INTERNAL', 'Could not create the key');

      const created = await client.query<ApiKeyDbRow>(
        `${KEY_SELECT} WHERE k.organization_id = $1 AND k.id = $2`,
        [orgId, id],
      );
      const row = created.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not load the new key');

      await this.audit.record(client, orgId, {
        action: 'api_key.created',
        entityType: 'api_key',
        entityId: id,
        summary: 'API key created',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: {
          scopes: input.scopes,
          prefix: `${API_KEY_TOKEN_PREFIX}${prefix}`,
          expiresAt: expiresAt.toISOString(),
        },
        ...auditRequestMeta(req),
      });

      return { key: mapKey(row), token };
    });
  }

  async revoke(auth: AuthContext, keyId: string, req?: AuthedRequest): Promise<ApiKeyRow> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const revoked = await client.query<{ id: string }>(
        `UPDATE api_keys SET revoked_at = now()
         WHERE organization_id = $1 AND id = $2 AND revoked_at IS NULL
         RETURNING id`,
        [orgId, keyId],
      );
      const newlyRevoked = revoked.rowCount === 1;

      const found = await client.query<ApiKeyDbRow>(
        `${KEY_SELECT} WHERE k.organization_id = $1 AND k.id = $2`,
        [orgId, keyId],
      );
      const row = found.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'API key not found');

      if (newlyRevoked) {
        await this.audit.record(client, orgId, {
          action: 'api_key.revoked',
          entityType: 'api_key',
          entityId: keyId,
          summary: 'API key revoked',
          actorUserId: auth.userId,
          actorEmail: auth.email,
          ...auditRequestMeta(req),
        });
      }
      return mapKey(row);
    });
  }
}
