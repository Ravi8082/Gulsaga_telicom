// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateTaskInput, TaskRow, UpdateTaskInput } from '@vaani/shared';
import { authGet, authPatch, authPost } from '@/lib/api';

export interface TaskFilters {
  leadId?: string;
  status?: string;
  assignedUserId?: string;
  limit?: number;
}

function queryString(filters: TaskFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  const suffix = params.toString();
  return suffix ? `?${suffix}` : '';
}

function invalidateTaskViews(client: ReturnType<typeof useQueryClient>): void {
  void client.invalidateQueries({ queryKey: ['tasks'] });
  void client.invalidateQueries({ queryKey: ['dashboards', 'my-day'] });
  void client.invalidateQueries({ queryKey: ['leads', 'detail'] });
}

export function useTasks(filters: TaskFilters = {}, enabled = true) {
  return useQuery({
    queryKey: ['tasks', filters],
    queryFn: () => authGet<TaskRow[]>(`/tasks${queryString(filters)}`),
    enabled,
    retry: 0,
  });
}

export function useCreateTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) => authPost<TaskRow>('/tasks', input),
    onSuccess: () => invalidateTaskViews(client),
  });
}

export function useUpdateTask(taskId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateTaskInput) => authPatch<TaskRow>(`/tasks/${taskId}`, input),
    onSuccess: () => invalidateTaskViews(client),
  });
}
