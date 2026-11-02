// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  MyDayDashboard,
  OperationsDashboard,
  OperationsQuery,
  TeamDashboard,
} from '@vaani/shared';
import { authGet } from '@/lib/api';

export function useMyDay(enabled = true) {
  return useQuery({
    queryKey: ['dashboards', 'my-day'],
    queryFn: () => authGet<MyDayDashboard>('/dashboards/my-day'),
    enabled,
    retry: 0,
    refetchInterval: 60_000,
  });
}

export function useTeamDashboard(enabled = true) {
  return useQuery({
    queryKey: ['dashboards', 'team'],
    queryFn: () => authGet<TeamDashboard>('/dashboards/team'),
    enabled,
    retry: 0,
    refetchInterval: 60_000,
  });
}

export function useOperationsDashboard(query: OperationsQuery, enabled = true) {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.agentUserId) params.set('agentUserId', query.agentUserId);
  if (query.teamId) params.set('teamId', query.teamId);
  if (query.source) params.set('source', query.source);
  const suffix = params.toString();

  return useQuery({
    queryKey: ['dashboards', 'operations', suffix],
    queryFn: () =>
      authGet<OperationsDashboard>(`/dashboards/operations${suffix ? `?${suffix}` : ''}`),
    enabled,
    retry: 0,
  });
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${rest}s`;
  return `${rest}s`;
}

export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function formatTimeInZone(iso: string | null, timeZone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  });
}

export function formatDayInZone(iso: string | null, timeZone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  });
}

/** The server's `date` field is a plain YYYY-MM-DD in the organization's timezone. */
export function formatDashboardDate(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Compact row label for the daily trend, e.g. "Mon, 3 Nov". */
export function formatTrendDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
