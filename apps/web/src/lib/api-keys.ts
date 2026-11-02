// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiKeyRow, CreateApiKeyInput, CreatedApiKey } from '@vaani/shared';
import { authGet, authPost } from '@/lib/api';

export const API_KEYS_KEY = ['api-keys'] as const;

export function useApiKeys(enabled = true) {
  return useQuery({
    queryKey: API_KEYS_KEY,
    queryFn: () => authGet<ApiKeyRow[]>('/api-keys'),
    enabled,
    retry: 0,
  });
}

export function useCreateApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApiKeyInput) => authPost<CreatedApiKey>('/api-keys', input),
    onSuccess: () => client.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
}

export function useRevokeApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) => authPost<ApiKeyRow>(`/api-keys/${keyId}/revoke`),
    onSuccess: () => client.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
}
