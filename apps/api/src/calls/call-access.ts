// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { PERMISSIONS } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';
import { requireOrg } from '../leads/lead-access';

export type CallScope = 'own' | 'team' | 'all';

export interface CallScopeFilter {
  /** Predicate over the `c` alias in a calls query; parameters already positioned. */
  where: string;
  params: unknown[];
}

export function resolveCallScope(auth: AuthContext): CallScope {
  if (auth.permissions.includes(PERMISSIONS.CALLS_VIEW_ALL)) return 'all';
  if (auth.permissions.includes(PERMISSIONS.CALLS_VIEW_TEAM)) return 'team';
  return 'own';
}

export function callScopeFilter(auth: AuthContext, scope: CallScope): CallScopeFilter {
  const orgId = requireOrg(auth);
  if (scope === 'all') {
    return { where: 'c.organization_id = $1', params: [orgId] };
  }
  if (scope === 'team') {
    return {
      where: `c.organization_id = $1 AND (
        c.agent_user_id = $2
        OR c.agent_user_id IN (
          SELECT m.user_id FROM organization_members m
          WHERE m.organization_id = $1
            AND m.status = 'active'
            AND m.team_id IN (
              SELECT own.team_id FROM organization_members own
              WHERE own.organization_id = $1 AND own.user_id = $2
                AND own.status = 'active' AND own.team_id IS NOT NULL
            )
        )
      )`,
      params: [orgId, auth.userId],
    };
  }
  return {
    where: 'c.organization_id = $1 AND c.agent_user_id = $2',
    params: [orgId, auth.userId],
  };
}

export function requireCallLogPermission(auth: AuthContext): void {
  if (!auth.permissions.includes(PERMISSIONS.CALLS_LOG)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this area.');
  }
}
