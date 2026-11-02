// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FollowUpChannel,
  FollowUpMessageRow,
  Paginated,
  SendFollowUpInput,
} from '@vaani/shared';
import { authGet, authPost } from '@/lib/api';

export interface FollowUpFilters {
  channel?: FollowUpChannel | '';
  page: number;
  pageSize: number;
}

function toQueryString(filters: FollowUpFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '' || value === null) continue;
    params.set(key, String(value));
  }
  return params.toString();
}

export function useFollowUps(filters: FollowUpFilters, enabled = true) {
  return useQuery({
    queryKey: ['follow-ups', 'list', filters],
    queryFn: () => authGet<Paginated<FollowUpMessageRow>>(`/follow-ups?${toQueryString(filters)}`),
    enabled,
    retry: 0,
  });
}

export function useLeadFollowUps(leadId: string, enabled = true) {
  return useQuery({
    queryKey: ['follow-ups', 'lead', leadId],
    queryFn: () =>
      authGet<Paginated<FollowUpMessageRow>>(
        `/follow-ups?leadId=${encodeURIComponent(leadId)}&page=1&pageSize=25`,
      ),
    enabled,
    retry: 0,
  });
}

export function useSendFollowUp(leadId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SendFollowUpInput, 'leadId'>) =>
      authPost<FollowUpMessageRow>('/follow-ups', { ...input, leadId }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['follow-ups'] });
      void client.invalidateQueries({ queryKey: ['leads', 'detail', leadId] });
      void client.invalidateQueries({ queryKey: ['leads', 'list'] });
      void client.invalidateQueries({ queryKey: ['leads', 'counts'] });
      void client.invalidateQueries({ queryKey: ['leads', 'board'] });
    },
  });
}
