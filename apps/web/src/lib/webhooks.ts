// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateWebhookInput,
  WebhookEndpointRow,
  WebhookOutboxList,
  WebhookOutboxRow,
} from '@vaani/shared';
import { authDelete, authGet, authPost } from '@/lib/api';

type WebhookWithSecret = WebhookEndpointRow & { secret: string };

export const WEBHOOKS_KEY = ['webhooks'] as const;
export const WEBHOOK_OUTBOX_KEY = ['webhooks', 'outbox'] as const;

export function useWebhooks(enabled = true) {
  return useQuery({
    queryKey: WEBHOOKS_KEY,
    queryFn: () => authGet<WebhookEndpointRow[]>('/webhooks'),
    enabled,
    retry: 0,
  });
}

/** Refreshes itself so a retry or a dead letter shows up without a manual reload. */
export function useWebhookOutbox(enabled = true) {
  return useQuery({
    queryKey: WEBHOOK_OUTBOX_KEY,
    queryFn: () => authGet<WebhookOutboxList>('/webhooks/outbox'),
    enabled,
    retry: 0,
    refetchInterval: 30_000,
  });
}

export function useCreateWebhook() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWebhookInput) => authPost<WebhookWithSecret>('/webhooks', input),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: WEBHOOKS_KEY });
      void client.invalidateQueries({ queryKey: WEBHOOK_OUTBOX_KEY });
    },
  });
}

export function useRotateWebhookSecret() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (endpointId: string) =>
      authPost<WebhookWithSecret>(`/webhooks/${endpointId}/rotate-secret`),
    onSuccess: () => client.invalidateQueries({ queryKey: WEBHOOKS_KEY }),
  });
}

export function useDeleteWebhook() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (endpointId: string) => authDelete<void>(`/webhooks/${endpointId}`),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: WEBHOOKS_KEY });
      void client.invalidateQueries({ queryKey: WEBHOOK_OUTBOX_KEY });
    },
  });
}

export function useReplayWebhook() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (outboxId: string) =>
      authPost<WebhookOutboxRow>(`/webhooks/outbox/${outboxId}/replay`),
    onSuccess: () => void client.invalidateQueries({ queryKey: WEBHOOK_OUTBOX_KEY }),
  });
}
