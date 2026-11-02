// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CallIntelligence, CallRow, Paginated, QaReviewInput } from '@vaani/shared';
import { authGet, authPost, authPut } from '@/lib/api';

export function useLeadCalls(leadId: string, enabled = true) {
  return useQuery({
    queryKey: ['calls', 'lead', leadId],
    queryFn: () =>
      authGet<Paginated<CallRow>>(
        `/calls?leadId=${encodeURIComponent(leadId)}&page=1&pageSize=10&sort=recent`,
      ),
    enabled,
    retry: 0,
  });
}

export function useCallIntelligence(callId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['call-intelligence', callId ?? 'none'],
    queryFn: () => authGet<CallIntelligence>(`/calls/${callId}/intelligence`),
    enabled: enabled && Boolean(callId),
    retry: 0,
  });
}

export function useAnalyseCall(callId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => authPost<CallIntelligence>(`/calls/${callId}/analyse`),
    onSuccess: (data) => client.setQueryData(['call-intelligence', callId], data),
  });
}

export function useSubmitQaReview(callId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: QaReviewInput) => authPut<CallIntelligence>(`/calls/${callId}/qa`, input),
    onSuccess: (data) => client.setQueryData(['call-intelligence', callId], data),
  });
}
