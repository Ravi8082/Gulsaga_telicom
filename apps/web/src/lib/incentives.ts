// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddIncentiveRuleVersionInput,
  CreateIncentiveRuleInput,
  IncentivePreview,
  IncentiveRuleDetail,
  IncentiveRuleRow,
  UpdateIncentiveRuleInput,
} from '@vaani/shared';
import { authGet, authPatch, authPost } from '@/lib/api';

export const INCENTIVE_RULES_KEY = ['incentives', 'rules'] as const;

export function useIncentiveRules(enabled = true) {
  return useQuery({
    queryKey: INCENTIVE_RULES_KEY,
    queryFn: () => authGet<IncentiveRuleRow[]>('/incentives/rules'),
    enabled,
    retry: 0,
  });
}

function previewPath(from?: string, to?: string): string {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const query = params.toString();
  return query ? `/incentives/preview?${query}` : '/incentives/preview';
}

export function useIncentivePreview(from?: string, to?: string, enabled = true) {
  return useQuery({
    queryKey: ['incentives', 'preview', from ?? '', to ?? ''],
    queryFn: () => authGet<IncentivePreview>(previewPath(from, to)),
    enabled,
    retry: 0,
  });
}

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Incentive amounts are whole rupees in practice, but the rules allow paise. */
export function formatInr(value: number): string {
  return Number.isFinite(value) ? inr.format(value) : '—';
}

/** A plain YYYY-MM-DD day, read without a timezone shift. */
export function formatDayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function todayInIst(): string {
  return new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

function useRefreshRules() {
  const client = useQueryClient();
  return (detail?: IncentiveRuleDetail) => {
    if (detail) client.setQueryData(['incentives', 'rule', detail.id], detail);
    void client.invalidateQueries({ queryKey: INCENTIVE_RULES_KEY });
    void client.invalidateQueries({ queryKey: ['incentives', 'preview'] });
  };
}

export function useCreateIncentiveRule() {
  const refresh = useRefreshRules();
  return useMutation({
    mutationFn: (input: CreateIncentiveRuleInput) =>
      authPost<IncentiveRuleDetail>('/incentives/rules', input),
    onSuccess: (detail) => refresh(detail),
  });
}

export function useUpdateIncentiveRule() {
  const refresh = useRefreshRules();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateIncentiveRuleInput }) =>
      authPatch<IncentiveRuleDetail>(`/incentives/rules/${id}`, input),
    onSuccess: (detail) => refresh(detail),
  });
}

export function useAddIncentiveRuleVersion() {
  const refresh = useRefreshRules();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AddIncentiveRuleVersionInput }) =>
      authPost<IncentiveRuleDetail>(`/incentives/rules/${id}/versions`, input),
    onSuccess: (detail) => refresh(detail),
  });
}
