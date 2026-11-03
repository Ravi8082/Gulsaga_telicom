// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { ApiKeyScope } from './constants';

export const PERMISSIONS = {
  ORG_VIEW: 'org.view',
  ORG_MANAGE: 'org.manage',
  MEMBERS_VIEW: 'members.view',
  MEMBERS_INVITE: 'members.invite',
  MEMBERS_MANAGE: 'members.manage',
  ROLES_MANAGE: 'roles.manage',
  AUDIT_VIEW: 'audit.view',
  BILLING_VIEW: 'billing.view',
  BILLING_MANAGE: 'billing.manage',
  LEADS_VIEW_OWN: 'leads.view.own',
  LEADS_VIEW_TEAM: 'leads.view.team',
  LEADS_VIEW_ALL: 'leads.view.all',
  LEADS_ASSIGN: 'leads.assign',
  LEADS_EXPORT: 'leads.export',
  FOLLOW_UPS_SEND: 'follow_ups.send',
  CAMPAIGNS_MANAGE: 'campaigns.manage',
  CALLS_LOG: 'calls.log',
  CALLS_VIEW_OWN: 'calls.view.own',
  CALLS_VIEW_TEAM: 'calls.view.team',
  CALLS_VIEW_ALL: 'calls.view.all',
  CALLS_ANALYSE: 'calls.analyse',
  RECORDINGS_UPLOAD: 'recordings.upload',
  RECORDINGS_LISTEN: 'recordings.listen',
  QA_REVIEW: 'qa.review',
  REPORTS_VIEW: 'reports.view',
  INCENTIVES_VIEW: 'incentives.view',
  INCENTIVES_MANAGE: 'incentives.manage',
  INTEGRATIONS_MANAGE: 'integrations.manage',
  API_KEYS_MANAGE: 'api_keys.manage',
  DATA_EXPORT: 'data.export',
  DATA_DELETE: 'data.delete',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Plain-language labels shared by the public features page and the in-app role screens. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  'org.view': 'View organization',
  'org.manage': 'Manage organization',
  'members.view': 'View members',
  'members.invite': 'Invite members',
  'members.manage': 'Change roles and status',
  'roles.manage': 'Manage roles',
  'audit.view': 'Read the audit log',
  'billing.view': 'View plan and usage',
  'billing.manage': 'Manage billing',
  'leads.view.own': 'See own leads',
  'leads.view.team': 'See team leads',
  'leads.view.all': 'See every lead',
  'leads.assign': 'Assign and redistribute leads',
  'leads.export': 'Export leads',
  'follow_ups.send': 'Send follow-up messages',
  'campaigns.manage': 'Run dialler campaigns',
  'calls.log': 'Log calls and wrap-ups',
  'calls.view.own': 'See own calls',
  'calls.view.team': 'See team calls',
  'calls.view.all': 'See every call',
  'calls.analyse': 'Transcribe calls and generate summaries',
  'recordings.upload': 'Attach call recordings',
  'recordings.listen': 'Listen to permitted recordings',
  'qa.review': 'Score and review calls',
  'reports.view': 'View reports',
  'incentives.view': 'View incentive estimates',
  'incentives.manage': 'Manage incentive rules',
  'integrations.manage': 'Manage integrations',
  'api_keys.manage': 'Manage API keys',
  'data.export': 'Export organization data',
  'data.delete': 'Delete organization data',
} as const;

export const ALL_PERMISSIONS: readonly Permission[] = Object.freeze(
  Object.values(PERMISSIONS) as Permission[],
);

/**
 * An API key never gets a person's full permission set. Each scope maps to the
 * narrowest permissions the underlying service needs, and the route-level scope
 * check decides which endpoints the key may call at all.
 */
export const API_SCOPE_PERMISSIONS: Record<ApiKeyScope, readonly Permission[]> = {
  'leads:read': [PERMISSIONS.LEADS_VIEW_ALL],
  'leads:write': [PERMISSIONS.LEADS_VIEW_ALL],
  'tasks:read': [PERMISSIONS.LEADS_VIEW_ALL],
  'tasks:write': [PERMISSIONS.LEADS_VIEW_ALL],
  'reports:read': [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.CALLS_VIEW_ALL],
};

export function permissionsForApiScopes(scopes: readonly ApiKeyScope[]): Permission[] {
  const granted = new Set<Permission>();
  for (const scope of scopes) {
    for (const permission of API_SCOPE_PERMISSIONS[scope]) granted.add(permission);
  }
  return [...granted];
}

export const SYSTEM_ROLES = [
  'owner',
  'admin',
  'manager',
  'team_lead',
  'agent',
  'qa_reviewer',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Roles that can be handed out through an invitation. Ownership transfer is a separate flow. */
export const ASSIGNABLE_ROLES = ['admin', 'manager', 'team_lead', 'agent', 'qa_reviewer'] as const;

export const ROLE_LABELS: Record<SystemRole, { en: string; hi: string; description: string }> = {
  owner: {
    en: 'Owner',
    hi: 'मालिक',
    description: 'Full organization control, billing, deletion and ownership transfer.',
  },
  admin: {
    en: 'Admin',
    hi: 'व्यवस्थापक',
    description:
      'Manages people, roles, integrations and settings. Cannot delete the organization.',
  },
  manager: {
    en: 'Manager',
    hi: 'प्रबंधक',
    description:
      'Sees all leads and reports, configures pipelines and distribution, coaches the team.',
  },
  team_lead: {
    en: 'Team Lead',
    hi: 'टीम लीड',
    description:
      'Sees their team’s leads and performance, reassigns within the team, escalates disputes.',
  },
  agent: {
    en: 'Sales Agent',
    hi: 'सेल्स एजेंट',
    description: 'Works their own leads, calls, follow-ups, drafts and personal incentives.',
  },
  qa_reviewer: {
    en: 'QA Reviewer',
    hi: 'क्यूए समीक्षक',
    description: 'Reviews assigned calls and disputes, applies rubrics and records decisions.',
  },
};

const ROLE_PERMISSION_MATRIX: Record<SystemRole, readonly Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: [
    PERMISSIONS.ORG_VIEW,
    PERMISSIONS.ORG_MANAGE,
    PERMISSIONS.MEMBERS_VIEW,
    PERMISSIONS.MEMBERS_INVITE,
    PERMISSIONS.MEMBERS_MANAGE,
    PERMISSIONS.ROLES_MANAGE,
    PERMISSIONS.AUDIT_VIEW,
    PERMISSIONS.BILLING_VIEW,
    PERMISSIONS.LEADS_VIEW_ALL,
    PERMISSIONS.LEADS_ASSIGN,
    PERMISSIONS.LEADS_EXPORT,
    PERMISSIONS.FOLLOW_UPS_SEND,
    PERMISSIONS.CAMPAIGNS_MANAGE,
    PERMISSIONS.CALLS_LOG,
    PERMISSIONS.CALLS_VIEW_OWN,
    PERMISSIONS.CALLS_VIEW_TEAM,
    PERMISSIONS.CALLS_VIEW_ALL,
    PERMISSIONS.CALLS_ANALYSE,
    PERMISSIONS.RECORDINGS_UPLOAD,
    PERMISSIONS.RECORDINGS_LISTEN,
    PERMISSIONS.QA_REVIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.INCENTIVES_VIEW,
    PERMISSIONS.INCENTIVES_MANAGE,
    PERMISSIONS.INTEGRATIONS_MANAGE,
    PERMISSIONS.API_KEYS_MANAGE,
    PERMISSIONS.DATA_EXPORT,
  ],
  manager: [
    PERMISSIONS.ORG_VIEW,
    PERMISSIONS.MEMBERS_VIEW,
    PERMISSIONS.LEADS_VIEW_ALL,
    PERMISSIONS.LEADS_ASSIGN,
    PERMISSIONS.FOLLOW_UPS_SEND,
    PERMISSIONS.CAMPAIGNS_MANAGE,
    PERMISSIONS.CALLS_LOG,
    PERMISSIONS.CALLS_VIEW_OWN,
    PERMISSIONS.CALLS_VIEW_TEAM,
    PERMISSIONS.CALLS_VIEW_ALL,
    PERMISSIONS.CALLS_ANALYSE,
    PERMISSIONS.RECORDINGS_UPLOAD,
    PERMISSIONS.RECORDINGS_LISTEN,
    PERMISSIONS.QA_REVIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.INCENTIVES_VIEW,
    PERMISSIONS.DATA_EXPORT,
  ],
  team_lead: [
    PERMISSIONS.ORG_VIEW,
    PERMISSIONS.MEMBERS_VIEW,
    PERMISSIONS.LEADS_VIEW_TEAM,
    PERMISSIONS.LEADS_ASSIGN,
    PERMISSIONS.FOLLOW_UPS_SEND,
    PERMISSIONS.CALLS_LOG,
    PERMISSIONS.CALLS_VIEW_OWN,
    PERMISSIONS.CALLS_VIEW_TEAM,
    PERMISSIONS.CALLS_ANALYSE,
    PERMISSIONS.RECORDINGS_UPLOAD,
    PERMISSIONS.RECORDINGS_LISTEN,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.INCENTIVES_VIEW,
  ],
  agent: [
    PERMISSIONS.ORG_VIEW,
    PERMISSIONS.LEADS_VIEW_OWN,
    PERMISSIONS.FOLLOW_UPS_SEND,
    PERMISSIONS.CALLS_LOG,
    PERMISSIONS.CALLS_VIEW_OWN,
    PERMISSIONS.RECORDINGS_UPLOAD,
    PERMISSIONS.RECORDINGS_LISTEN,
    PERMISSIONS.INCENTIVES_VIEW,
  ],
  qa_reviewer: [
    PERMISSIONS.ORG_VIEW,
    PERMISSIONS.MEMBERS_VIEW,
    PERMISSIONS.CALLS_VIEW_ALL,
    PERMISSIONS.CALLS_ANALYSE,
    PERMISSIONS.RECORDINGS_LISTEN,
    PERMISSIONS.QA_REVIEW,
  ],
};

export function permissionsForRole(role: SystemRole | string): readonly Permission[] {
  if (!isSystemRole(role)) return [];
  return ROLE_PERMISSION_MATRIX[role];
}

export function roleHasPermission(role: SystemRole | string, permission: Permission): boolean {
  return permissionsForRole(role).includes(permission);
}

export function isSystemRole(value: string): value is SystemRole {
  return (SYSTEM_ROLES as readonly string[]).includes(value);
}
