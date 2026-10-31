// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuditLogRow,
  CreateOrganizationInput,
  InvitationRow,
  MemberRow,
  OnboardingUpdateInput,
  OrganizationDetail,
  Paginated,
  PlanSummary,
  RetentionUpdateInput,
  RetentionPolicyRow,
  RoleOption,
} from '@vaani/shared';
import { authDelete, authGet, authPatch, authPost, authPut } from '@/lib/api';
import { ME_KEY } from '@/lib/session';

export const ORG_KEY = ['org', 'active'] as const;

export function useOrganization(enabled = true) {
  return useQuery({
    queryKey: ORG_KEY,
    queryFn: () => authGet<OrganizationDetail>('/orgs/active'),
    enabled,
    retry: 0,
  });
}

export function useCreateOrganization() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateOrganizationInput) => authPost('/orgs', input),
    onSuccess: (session) => {
      client.setQueryData(ME_KEY, session);
      client.invalidateQueries({ queryKey: ['org'] });
    },
  });
}

/** Completing a step returns the refreshed organization; switching org returns the session. */
export function useUpdateOnboarding() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: OnboardingUpdateInput) =>
      authPost<OrganizationDetail>('/orgs/active/onboarding', input),
    onSuccess: (org) => {
      client.setQueryData(ORG_KEY, org);
      client.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

export function useUpdateOrganization() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      input: Partial<
        Pick<OrganizationDetail, 'name' | 'businessType' | 'teamSize' | 'timezone'>
      > & {
        workingHours?: { days: number[]; start: string; end: string };
      },
    ) => authPatch<OrganizationDetail>('/orgs/active', input),
    onSuccess: (org) => client.setQueryData(ORG_KEY, org),
  });
}

export function usePlan(enabled = true) {
  return useQuery({
    queryKey: ['org', 'plan'],
    queryFn: () => authGet<PlanSummary>('/orgs/active/plan'),
    enabled,
    retry: 0,
  });
}

export function useRetention(enabled = true) {
  return useQuery({
    queryKey: ['org', 'retention'],
    queryFn: () => authGet<RetentionPolicyRow>('/orgs/active/retention'),
    enabled,
    retry: 0,
  });
}

export function useUpdateRetention() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RetentionUpdateInput) =>
      authPut<RetentionPolicyRow>('/orgs/active/retention', input),
    onSuccess: (row) => client.setQueryData(['org', 'retention'], row),
  });
}

export function useMembers(enabled = true) {
  return useQuery({
    queryKey: ['org', 'members'],
    queryFn: () => authGet<MemberRow[]>('/orgs/members'),
    enabled,
    retry: 0,
  });
}

export function useInvitations(enabled = true) {
  return useQuery({
    queryKey: ['org', 'invitations'],
    queryFn: () => authGet<InvitationRow[]>('/orgs/invitations'),
    enabled,
    retry: 0,
  });
}

export function useRoles(enabled = true) {
  return useQuery({
    queryKey: ['org', 'roles'],
    queryFn: () => authGet<RoleOption[]>('/orgs/roles'),
    enabled,
    retry: 0,
  });
}

export function useAudit(page: number, enabled = true) {
  return useQuery({
    queryKey: ['org', 'audit', page],
    queryFn: () => authGet<Paginated<AuditLogRow>>(`/orgs/audit?page=${page}&pageSize=25`),
    enabled,
    retry: 0,
  });
}

export function useInviteMember() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; roleKey: string; teamName?: string }) =>
      authPost<InvitationRow>('/orgs/invitations', input),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['org', 'invitations'] });
      client.invalidateQueries({ queryKey: ['org', 'members'] });
    },
  });
}

export function useRevokeInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => authDelete<void>(`/orgs/invitations/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['org', 'invitations'] }),
  });
}

export function useUpdateMember() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      memberId: string;
      roleKey?: string;
      status?: 'active' | 'suspended';
      reason?: string;
    }) => {
      const { memberId, roleKey, status, reason } = input;
      if (roleKey) return authPatch<MemberRow>(`/orgs/members/${memberId}/role`, { roleKey });
      return authPatch<MemberRow>(`/orgs/members/${memberId}/status`, { status, reason });
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['org', 'members'] }),
  });
}
