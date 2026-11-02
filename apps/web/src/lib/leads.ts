// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateLeadInput,
  ImportPreviewResult,
  ImportResult,
  ImportRowsInput,
  LeadBoard,
  LeadCounts,
  LeadDetail,
  LeadListQuery,
  LeadRow,
  LogActivityInput,
  Paginated,
  PipelineSummary,
  UpdateLeadInput,
} from '@vaani/shared';
import { authDownload, authGet, authPatch, authPost } from '@/lib/api';

export type LeadSort = LeadListQuery['sort'];

export interface LeadFilters {
  q?: string;
  stageId?: string;
  status?: string;
  source?: string;
  priority?: string;
  page: number;
  pageSize: number;
  sort: LeadSort;
}

function toQueryString(filters: LeadFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '' || value === null) continue;
    params.set(key, String(value));
  }
  return params.toString();
}

export function usePipelines(enabled = true) {
  return useQuery({
    queryKey: ['pipelines'],
    queryFn: () => authGet<PipelineSummary[]>('/pipelines'),
    enabled,
    retry: 0,
  });
}

export function useLeadList(filters: LeadFilters, enabled = true) {
  return useQuery({
    queryKey: ['leads', 'list', filters],
    queryFn: () => authGet<Paginated<LeadRow>>(`/leads?${toQueryString(filters)}`),
    enabled,
    retry: 0,
  });
}

export function useLeadCounts(enabled = true) {
  return useQuery({
    queryKey: ['leads', 'counts'],
    queryFn: () => authGet<LeadCounts>('/leads/counts'),
    enabled,
    retry: 0,
  });
}

export function useLeadBoard(pipelineId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['leads', 'board', pipelineId ?? 'default'],
    queryFn: () =>
      authGet<LeadBoard>(`/leads/board${pipelineId ? `?pipelineId=${pipelineId}` : ''}`),
    enabled,
    retry: 0,
  });
}

export function useLead(leadId: string, enabled = true) {
  return useQuery({
    queryKey: ['leads', 'detail', leadId],
    queryFn: () => authGet<LeadDetail>(`/leads/${leadId}`),
    enabled,
    retry: 0,
  });
}

function invalidateLeadViews(client: ReturnType<typeof useQueryClient>) {
  void client.invalidateQueries({ queryKey: ['leads', 'list'] });
  void client.invalidateQueries({ queryKey: ['leads', 'counts'] });
  void client.invalidateQueries({ queryKey: ['leads', 'board'] });
  void client.invalidateQueries({ queryKey: ['leads', 'detail'] });
}

function useLeadMutation<TInput>(
  leadId: string | null,
  call: (input: TInput) => Promise<LeadDetail>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (detail) => {
      client.setQueryData(['leads', 'detail', detail.id], detail);
      invalidateLeadViews(client);
    },
  });
}

export function useCreateLead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLeadInput) => authPost<LeadDetail>('/leads', input),
    onSuccess: (detail) => {
      client.setQueryData(['leads', 'detail', detail.id], detail);
      invalidateLeadViews(client);
    },
  });
}

export function useUpdateLead(leadId: string) {
  return useLeadMutation<UpdateLeadInput>(leadId, (input) =>
    authPatch<LeadDetail>(`/leads/${leadId}`, input),
  );
}

export function useMoveLeadStage(leadId: string) {
  return useLeadMutation<{ stageId: string }>(leadId, (input) =>
    authPost<LeadDetail>(`/leads/${leadId}/stage`, input),
  );
}

export function useAssignLead(leadId: string) {
  return useLeadMutation<{ ownerUserId: string | null }>(leadId, (input) =>
    authPost<LeadDetail>(`/leads/${leadId}/assign`, input),
  );
}

export function useLogLeadActivity(leadId: string) {
  return useLeadMutation<LogActivityInput>(leadId, (input) =>
    authPost<LeadDetail>(`/leads/${leadId}/activities`, input),
  );
}

export function usePreviewImport() {
  return useMutation({
    mutationFn: (input: ImportRowsInput) =>
      authPost<ImportPreviewResult>('/imports/preview', input),
  });
}

export function useCommitImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (importId: string) => authPost<ImportResult>(`/imports/${importId}/commit`),
    onSuccess: () => invalidateLeadViews(client),
  });
}

/** Downloads the current filter selection, not just the visible page. */
export async function downloadLeadsCsv(filters: LeadFilters): Promise<void> {
  const params = new URLSearchParams();
  for (const key of ['q', 'stageId', 'status', 'source', 'priority'] as const) {
    const value = filters[key];
    if (value) params.set(key, String(value));
  }
  params.set('sort', filters.sort);

  const { blob, filename } = await authDownload(`/leads/export?${params.toString()}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename ?? 'vaani-leads.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
