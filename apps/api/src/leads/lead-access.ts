// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { PERMISSIONS } from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';

/**
 * Which leads this caller may touch. The permission matrix decides the ceiling;
 * the database only guarantees that no organization can ever see another's rows.
 */
export type LeadScope = 'own' | 'team' | 'all';

export interface ScopeFilter {
  /** A predicate over the `l` alias, parameters already positioned. */
  where: string;
  params: unknown[];
}

export function requireOrg(auth: AuthContext): string {
  if (!auth.orgId) {
    throw new AppError(403, 'NO_ACTIVE_ORG', 'Create or join an organization first');
  }
  return auth.orgId;
}

export function resolveLeadScope(auth: AuthContext): LeadScope {
  if (auth.permissions.includes(PERMISSIONS.LEADS_VIEW_ALL)) return 'all';
  if (auth.permissions.includes(PERMISSIONS.LEADS_VIEW_TEAM)) return 'team';
  return 'own';
}

export function canAssignLeads(auth: AuthContext): boolean {
  return auth.permissions.includes(PERMISSIONS.LEADS_ASSIGN);
}

/**
 * Stable parameter layout across every scoped query: $1 is the organization,
 * and $2 is the caller when the scope needs one. Callers append from there.
 */
export function leadScopeFilter(auth: AuthContext, scope: LeadScope): ScopeFilter {
  const orgId = requireOrg(auth);
  if (scope === 'all') {
    return { where: 'l.organization_id = $1', params: [orgId] };
  }
  if (scope === 'team') {
    return {
      where: `l.organization_id = $1 AND (
        l.owner_user_id = $2
        OR l.team_id IN (
          SELECT m.team_id FROM organization_members m
          WHERE m.organization_id = $1 AND m.user_id = $2
            AND m.status = 'active' AND m.team_id IS NOT NULL
        )
      )`,
      params: [orgId, auth.userId],
    };
  }
  return { where: 'l.organization_id = $1 AND l.owner_user_id = $2', params: [orgId, auth.userId] };
}
