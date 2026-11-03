// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  ASSIGNABLE_ROLES,
  PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_LABELS,
  SYSTEM_ROLES,
  isSystemRole,
  permissionsForRole,
  roleHasPermission,
} from './permissions';

describe('permission catalogue', () => {
  it('labels every permission, because the UI renders this list verbatim', () => {
    for (const permission of ALL_PERMISSIONS) {
      expect(PERMISSION_LABELS[permission]).toBeTruthy();
    }
    expect(Object.keys(PERMISSION_LABELS)).toHaveLength(ALL_PERMISSIONS.length);
  });

  it('has a label pair for every system role', () => {
    for (const role of SYSTEM_ROLES) {
      expect(ROLE_LABELS[role].en).toBeTruthy();
      expect(ROLE_LABELS[role].hi).toBeTruthy();
      expect(ROLE_LABELS[role].description).toBeTruthy();
    }
  });

  it('never lets an invitation hand out ownership', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('owner');
    expect([...ASSIGNABLE_ROLES].every((role) => SYSTEM_ROLES.includes(role))).toBe(true);
  });
});

describe('permissionsForRole', () => {
  it('grants the owner everything', () => {
    expect(permissionsForRole('owner')).toEqual(ALL_PERMISSIONS);
  });

  it('returns nothing for an unknown role instead of throwing', () => {
    expect(permissionsForRole('region_manager')).toEqual([]);
    expect(isSystemRole('region_manager')).toBe(false);
    expect(isSystemRole('agent')).toBe(true);
  });

  it('sees the agent as the narrowest seat', () => {
    expect(permissionsForRole('agent')).toEqual([
      PERMISSIONS.ORG_VIEW,
      PERMISSIONS.LEADS_VIEW_OWN,
      PERMISSIONS.FOLLOW_UPS_SEND,
      PERMISSIONS.CALLS_LOG,
      PERMISSIONS.CALLS_VIEW_OWN,
      PERMISSIONS.RECORDINGS_UPLOAD,
      PERMISSIONS.RECORDINGS_LISTEN,
      PERMISSIONS.INCENTIVES_VIEW,
    ]);
    expect(roleHasPermission('agent', PERMISSIONS.CALLS_VIEW_TEAM)).toBe(false);
    expect(roleHasPermission('agent', PERMISSIONS.MEMBERS_INVITE)).toBe(false);
    expect(roleHasPermission('agent', PERMISSIONS.AUDIT_VIEW)).toBe(false);
    expect(roleHasPermission('agent', PERMISSIONS.CAMPAIGNS_MANAGE)).toBe(false);
  });

  it('keeps campaign distribution above the team lead', () => {
    expect(roleHasPermission('manager', PERMISSIONS.CAMPAIGNS_MANAGE)).toBe(true);
    expect(roleHasPermission('team_lead', PERMISSIONS.CAMPAIGNS_MANAGE)).toBe(false);
    expect(roleHasPermission('team_lead', PERMISSIONS.FOLLOW_UPS_SEND)).toBe(true);
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.FOLLOW_UPS_SEND)).toBe(false);
  });

  it('keeps deletion and checkout away from an admin', () => {
    const admin = permissionsForRole('admin');
    expect(admin).toContain(PERMISSIONS.ROLES_MANAGE);
    expect(admin).not.toContain(PERMISSIONS.DATA_DELETE);
    expect(admin).not.toContain(PERMISSIONS.BILLING_MANAGE);
  });

  it('gives the QA reviewer scoring but not the lead book', () => {
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.QA_REVIEW)).toBe(true);
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.LEADS_VIEW_ALL)).toBe(false);
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.MEMBERS_MANAGE)).toBe(false);
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.CALLS_VIEW_ALL)).toBe(true);
    expect(roleHasPermission('qa_reviewer', PERMISSIONS.CALLS_ANALYSE)).toBe(true);
  });

  it('lets team leads analyse calls without letting agents do it', () => {
    expect(roleHasPermission('team_lead', PERMISSIONS.CALLS_ANALYSE)).toBe(true);
    expect(roleHasPermission('manager', PERMISSIONS.CALLS_ANALYSE)).toBe(true);
    expect(roleHasPermission('agent', PERMISSIONS.CALLS_ANALYSE)).toBe(false);
  });

  it('splits lead scope by seniority', () => {
    expect(roleHasPermission('manager', PERMISSIONS.LEADS_VIEW_ALL)).toBe(true);
    expect(roleHasPermission('team_lead', PERMISSIONS.LEADS_VIEW_TEAM)).toBe(true);
    expect(roleHasPermission('team_lead', PERMISSIONS.LEADS_VIEW_ALL)).toBe(false);
    expect(roleHasPermission('manager', PERMISSIONS.ORG_MANAGE)).toBe(false);
  });

  it('lets every role open the workspace shell', () => {
    for (const role of SYSTEM_ROLES) {
      expect(roleHasPermission(role, PERMISSIONS.ORG_VIEW)).toBe(true);
    }
  });

  it('returns a frozen list so a caller cannot mutate the matrix', () => {
    const list = permissionsForRole('owner') as unknown as string[];
    expect(() => list.push('x')).toThrow();
  });
});
