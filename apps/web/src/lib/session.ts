// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { AuthResponse, Permission, UpdateProfileInput } from '@vaani/shared';
import { authGet, authPatch, authPost } from '@/lib/api';

export const ME_KEY = ['session'] as const;

export function useSession(enabled = true) {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => authGet<AuthResponse>('/auth/me'),
    enabled,
    retry: 0,
    staleTime: 30_000,
  });
}

export function usePermissions(): Set<Permission> {
  const session = useSession();
  const list = session.data?.permissions;
  return useMemo(() => new Set<Permission>(list ?? []), [list]);
}

export function useSetSession() {
  const client = useQueryClient();
  return (session: AuthResponse) => client.setQueryData(ME_KEY, session);
}

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      authPost<AuthResponse>('/auth/login', input),
    onSuccess: (session) => client.setQueryData(ME_KEY, session),
  });
}

export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => authPost<void>('/auth/logout'),
    onSuccess: () => client.setQueryData<AuthResponse | null>(ME_KEY, null),
  });
}

export function useSwitchOrganization() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orgId: string) => authPost<AuthResponse>('/auth/switch-org', { orgId }),
    onSuccess: (session) => {
      client.setQueryData(ME_KEY, session);
      client.invalidateQueries({ queryKey: ['org'] });
    },
  });
}

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => authPatch<AuthResponse>('/me/profile', input),
    onSuccess: (session) => client.setQueryData(ME_KEY, session),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      authPost<void>('/me/change-password', input),
  });
}
