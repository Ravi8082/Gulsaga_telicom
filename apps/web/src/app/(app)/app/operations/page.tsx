// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { LEAD_SOURCE_LABELS, PERMISSIONS, ROLE_LABELS, type OperationsQuery } from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import {
  formatDuration,
  formatPercent,
  formatTrendDay,
  useOperationsDashboard,
} from '@/lib/dashboards';
import { formatPaise } from '@/lib/lead-format';
import { usePermissions } from '@/lib/session';
import { cn } from '@/lib/utils';

export default function OperationsPage() {
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.REPORTS_VIEW) && permissions.has(PERMISSIONS.CALLS_VIEW_ALL);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const invalidRange = Boolean(from && to && from > to);

  const query: OperationsQuery = {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const operations = useOperationsDashboard(query, canView && !invalidRange);

  if (!canView) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations"
        description="The whole organization in one view — calls, follow-ups, pipeline and where leads come from. Days are counted in the workspace timezone."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted">
              From
              <input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="input mt-1 block w-40"
              />
            </label>
            <label className="text-xs text-muted">
              To
              <input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="input mt-1 block w-40"
              />
            </label>
            <button
              type="button"
              onClick={() => void operations.refetch()}
              className="btn-secondary btn-sm"
              disabled={operations.isFetching || invalidRange}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', operations.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        }
      />

      {invalidRange ? (
        <p className="text-sm text-danger" role="alert">
          The end date must be on or after the start date.
        </p>
      ) : null}

      {operations.isPending ? (
        <StateLoading />
      ) : operations.isError ? (
        <StateError error={operations.error} onRetry={() => void operations.refetch()} />
      ) : (
        <>
          <p className="-mt-2 text-xs text-muted">
            Showing {operations.data.from} to {operations.data.to} · {operations.data.timezone}
            {from || to ? '' : ' (default: last 30 days)'}
          </p>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Leads created"
              value={String(operations.data.kpis.leadsCreated)}
              hint="In the selected range"
            />
            <Metric
              label="Won leads"
              value={String(operations.data.kpis.wonLeads)}
              hint={`${formatPercent(operations.data.kpis.conversionRate)} of new leads`}
            />
            <Metric
              label="Calls"
              value={String(operations.data.kpis.calls)}
              hint={`${formatPercent(operations.data.kpis.connectRate)} connected`}
            />
            <Metric
              label="Avg talk time"
              value={formatDuration(operations.data.kpis.avgTalkSeconds)}
              hint="Per connected call"
            />
            <Metric
              label="Total talk time"
              value={formatDuration(operations.data.kpis.talkTimeSeconds)}
              hint="Across all agents"
            />
            <Metric
              label="Connected"
              value={String(operations.data.kpis.connected)}
              hint="Calls a person answered"
            />
            <Metric
              label="Overdue follow-ups"
              value={String(operations.data.kpis.overdueFollowUps)}
              hint="Open leads past their date"
            />
            <Metric
              label="Sources"
              value={String(operations.data.sources.length)}
              hint="Channels with new leads"
            />
          </div>

          <Panel
            title="Daily trend"
            description="Leads created, calls, connections and wins for each day in the range, newest first. Days use the workspace timezone."
          >
            <div className="-mx-2 max-h-80 overflow-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <caption className="sr-only">Daily lead and call activity</caption>
                <thead className="sticky top-0 bg-paper">
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">
                      Day
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      New leads
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Calls
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Connected
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Won
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {operations.data.daily
                    .slice()
                    .reverse()
                    .map((day) => (
                      <tr key={day.date} className="border-b border-line/70 last:border-0">
                        <td className="px-2 py-2 text-ink">{formatTrendDay(day.date)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{day.leadsCreated}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{day.calls}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{day.connected}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{day.wonLeads}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Pipeline funnel" description="Every non-archived lead by current stage.">
              {operations.data.funnel.every((row) => row.count === 0) ? (
                <StateEmpty title="No leads yet" body="Create or import leads to see the funnel." />
              ) : (
                <ul className="space-y-3">
                  {operations.data.funnel.map((row) => {
                    const max = Math.max(...operations.data.funnel.map((item) => item.count), 1);
                    return (
                      <li key={row.stageId}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                'h-2 w-2 rounded-full',
                                row.category === 'won'
                                  ? 'bg-accent'
                                  : row.category === 'lost'
                                    ? 'bg-danger'
                                    : 'bg-warm',
                              )}
                              aria-hidden="true"
                            />
                            {row.stageName}
                          </span>
                          <span className="tabular-nums text-muted">
                            {row.count} · {formatPercent(row.share)} · {formatPaise(row.valuePaise)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                          <div
                            className="h-full rounded-full bg-accent/70"
                            style={{ width: `${Math.round((row.count / max) * 100)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel
              title="Lead sources"
              description="New leads in the range, and how many of them were won."
            >
              {operations.data.sources.length === 0 ? (
                <StateEmpty title="No new leads" body="Try a wider date range." />
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">Lead sources in the selected range</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Source
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">
                        Leads
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">
                        Won
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">
                        Conversion
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {operations.data.sources.map((row) => (
                      <tr key={row.source} className="border-b border-line/70 last:border-0">
                        <td className="px-2 py-2.5">{LEAD_SOURCE_LABELS[row.source]}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{row.leads}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{row.won}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">
                          {formatPercent(row.conversionRate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>

          <Panel
            title="Agents"
            description="Calls in the selected range; open leads and overdue follow-ups as of today."
          >
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[50rem] text-sm">
                <caption className="sr-only">Agent metrics for the selected range</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">
                      Agent
                    </th>
                    <th scope="col" className="px-2 py-2 font-semibold">
                      Role
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Open leads
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Overdue
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Calls
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Connected
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">
                      Talk time
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {operations.data.agents.map((agent) => (
                    <tr key={agent.userId} className="border-b border-line/70 last:border-0">
                      <td className="px-2 py-3 font-medium text-ink">{agent.name}</td>
                      <td className="px-2 py-3 text-muted">
                        {agent.roleKey ? ROLE_LABELS[agent.roleKey].en : '—'}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">{agent.openLeads}</td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        <span className={cn(agent.overdueFollowUps > 0 && 'text-danger')}>
                          {agent.overdueFollowUps}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">{agent.calls}</td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        {agent.connected}{' '}
                        <span className="text-xs text-muted">
                          · {formatPercent(agent.connectRate)}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        {formatDuration(agent.talkTimeSeconds)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <p className="text-xs leading-relaxed text-muted">
            Won leads are counted when the lead’s last change falls inside the range. A lead won
            earlier but edited later will appear in the later range too — the CRM has no separate
            “won at” timestamp yet.
          </p>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card-surface p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-3 font-display text-3xl tabular-nums text-ink">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{hint}</p>
    </div>
  );
}
