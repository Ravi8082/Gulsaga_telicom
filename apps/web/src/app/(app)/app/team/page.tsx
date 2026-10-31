// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { AlarmClock, ArrowRight, RefreshCw, Scale, Users } from 'lucide-react';
import { PERMISSIONS, ROLE_LABELS } from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateError, StateLoading } from '@/components/app/state';
import { formatDuration, formatPercent, useTeamDashboard } from '@/lib/dashboards';
import { usePermissions } from '@/lib/session';
import { cn } from '@/lib/utils';

export default function TeamPage() {
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.REPORTS_VIEW) || permissions.has(PERMISSIONS.CALLS_VIEW_TEAM);
  const team = useTeamDashboard(canView);

  if (!canView) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team"
        description="How each teammate is doing today — the calls they logged, the leads they hold and the follow-ups that need attention. Scoped to your team unless your role sees the whole organization."
        actions={
          <button
            type="button"
            onClick={() => void team.refetch()}
            className="btn-secondary btn-sm"
            disabled={team.isFetching}
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', team.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </button>
        }
      />

      {team.isPending ? (
        <StateLoading />
      ) : team.isError ? (
        <StateError error={team.error} onRetry={() => void team.refetch()} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Calls today"
              value={String(team.data.totals.calls)}
              hint={`${team.data.totals.connected} connected`}
            />
            <Metric
              label="Connect rate"
              value={formatPercent(team.data.totals.connectRate)}
              hint="Connected ÷ dialled"
            />
            <Metric
              label="Talk time"
              value={formatDuration(team.data.totals.talkTimeSeconds)}
              hint="Sum across the team"
            />
            <Metric
              label="Overdue follow-ups"
              value={String(team.data.totals.overdueFollowUps)}
              hint={`${team.data.totals.unassignedOpen} open and unassigned`}
            />
          </div>

          <Panel
            title="By teammate"
            description={`${team.data.members.length} active teammate${team.data.members.length === 1 ? '' : 's'} in your scope, measured in ${team.data.timezone}.`}
          >
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[52rem] text-sm">
                <caption className="sr-only">Team call and follow-up metrics</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">
                      Teammate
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
                      Due today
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
                  {team.data.members.map((member) => (
                    <tr key={member.userId} className="border-b border-line/70 last:border-0">
                      <td className="px-2 py-3 font-medium text-ink">{member.name}</td>
                      <td className="px-2 py-3 text-muted">
                        {member.roleKey ? ROLE_LABELS[member.roleKey].en : '—'}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">{member.openLeads}</td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        <span className={cn(member.overdueFollowUps > 0 && 'text-danger')}>
                          {member.overdueFollowUps}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        {member.dueTodayFollowUps}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">{member.calls}</td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        {member.connected}{' '}
                        <span className="text-xs text-muted">
                          · {formatPercent(member.connectRate)}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        {formatDuration(member.talkTimeSeconds)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Panel
              title="Lead distribution"
              description="Unassigned leads are the fastest thing to fix — assign them so nobody is waiting on a call."
            >
              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-paper/60 p-4">
                  <dt className="text-xs uppercase tracking-[0.1em] text-muted">
                    Open and unassigned
                  </dt>
                  <dd className="mt-1 font-display text-2xl tabular-nums">
                    {team.data.distribution.unassignedOpen}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-paper/60 p-4">
                  <dt className="text-xs uppercase tracking-[0.1em] text-muted">
                    Spread between lightest and heaviest
                  </dt>
                  <dd className="mt-1 font-display text-2xl tabular-nums">
                    {team.data.distribution.spread}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-paper/60 p-4">
                  <dt className="text-xs uppercase tracking-[0.1em] text-muted">
                    Lightest open load
                  </dt>
                  <dd className="mt-1 font-display text-2xl tabular-nums">
                    {team.data.distribution.lightestOpen}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-paper/60 p-4">
                  <dt className="text-xs uppercase tracking-[0.1em] text-muted">
                    Heaviest open load
                  </dt>
                  <dd className="mt-1 font-display text-2xl tabular-nums">
                    {team.data.distribution.heaviestOpen}
                  </dd>
                </div>
              </dl>
              {permissions.has(PERMISSIONS.LEADS_ASSIGN) ? (
                <Link href="/app/leads" className="btn-secondary btn-sm mt-5">
                  Open leads to assign
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </Panel>

            <Panel title="How to read this" description="Numbers refresh every minute.">
              <ul className="space-y-3 text-sm leading-relaxed text-ink/85">
                <li className="flex gap-2.5">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span>Calls and talk time cover today in the workspace timezone.</span>
                </li>
                <li className="flex gap-2.5">
                  <AlarmClock className="mt-0.5 h-4 w-4 shrink-0 text-warm" aria-hidden="true" />
                  <span>
                    Overdue means the follow-up date has passed and the lead is still open.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <Scale className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  <span>A spread of zero means the open leads are evenly split.</span>
                </li>
              </ul>
            </Panel>
          </div>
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
