// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CampaignActionInput,
  CampaignDetail,
  CampaignRow,
  CreateCampaignInput,
} from '@vaani/shared';
import { authGet, authPost } from '@/lib/api';

export function useCampaigns(enabled = true) {
  return useQuery({
    queryKey: ['campaigns', 'list'],
    queryFn: () => authGet<CampaignRow[]>('/campaigns'),
    enabled,
    retry: 0,
  });
}

export function useCampaign(campaignId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['campaigns', 'detail', campaignId ?? 'none'],
    queryFn: () => authGet<CampaignDetail>(`/campaigns/${campaignId}`),
    enabled: enabled && Boolean(campaignId),
    retry: 0,
  });
}

function invalidateCampaigns(client: ReturnType<typeof useQueryClient>) {
  void client.invalidateQueries({ queryKey: ['campaigns'] });
  void client.invalidateQueries({ queryKey: ['leads'] });
}

export function useCreateCampaign() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCampaignInput) => authPost<CampaignDetail>('/campaigns', input),
    onSuccess: (detail) => {
      client.setQueryData(['campaigns', 'detail', detail.id], detail);
      invalidateCampaigns(client);
    },
  });
}

export function useCampaignAction(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CampaignActionInput) =>
      authPost<CampaignDetail>(`/campaigns/${campaignId}/action`, input),
    onSuccess: (detail) => {
      client.setQueryData(['campaigns', 'detail', detail.id], detail);
      invalidateCampaigns(client);
    },
  });
}
