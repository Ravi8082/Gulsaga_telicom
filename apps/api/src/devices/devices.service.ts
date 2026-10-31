// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { RegisterPushTokenInput } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';

@Injectable()
export class DevicesService {
  constructor(private readonly db: DbService) {}

  async register(auth: AuthContext, input: RegisterPushTokenInput): Promise<void> {
    const orgId = requireOrg(auth);
    await this.db.withTenant(orgId, auth.userId, async (client) => {
      await client.query(
        `INSERT INTO device_push_tokens (
           organization_id, user_id, platform, token, device_label
         ) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (organization_id, token) DO UPDATE SET
           user_id = EXCLUDED.user_id,
           platform = EXCLUDED.platform,
           device_label = EXCLUDED.device_label,
           last_seen_at = now()`,
        [orgId, auth.userId, input.platform, input.token, input.deviceLabel ?? null],
      );
    });
  }

  /** Only the owner of a token may remove it, so a stale token from another
   *  agent's device cannot be silently detached. */
  async remove(auth: AuthContext, token: string): Promise<void> {
    const orgId = requireOrg(auth);
    const removed = await this.db.withTenant(orgId, auth.userId, (client) =>
      client.query(
        'DELETE FROM device_push_tokens WHERE organization_id = $1 AND user_id = $2 AND token = $3',
        [orgId, auth.userId, token],
      ),
    );
    if (removed.rowCount === 0) {
      throw new AppError(404, 'NOT_FOUND', 'That device is not registered');
    }
  }
}
