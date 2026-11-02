// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import {
  AlarmClock,
  ArrowRight,
  CheckCircle2,
  Clock3,
  ListTodo,
  PhoneCall,
  RefreshCw,
  Timer,
} from 'lucide-react';
import {
  LEAD_OUTCOME_LABELS,
  translate,
  type MyDayDashboard,
  type MyDayTaskItem,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import {
  formatDashboardDate,
  formatDuration,
  formatPercent,
  formatTimeInZone,
  useMyDay,
} from '@/lib/dashboards';
import { LEAD_PRIORITY_LABELS } from '@/lib/lead-format';
import { useSession } from '@/lib/session';
import { useUpdateTask } from '@/lib/tasks';
import { useClientLocale } from '@/lib/use-client-locale';
import { cn } from '@/lib/utils';

const BUCKET_STYLES: Record<MyDayDashboard['queue'][number]['bucket'], string> = {
  overdue: 'border-danger/30 text-danger',
  due_today: 'border-accent/40 text-accent',
  upcoming: 'border-line text-muted',
};

const BUCKET_LABELS: Record<MyDayDashboard['queue'][number]['bucket'], string> = {
  overdue: 'Overdue',
  due_today: 'Today',
  upcoming: 'Upcoming',
};

export default function MyDayPage() {
  const locale = useClientLocale();
  const session = useSession();
  const myDay = useMyDay(Boolean(session.data?.activeOrganization));

  if (session.isPending) return <StateLoading />;
  if (session.error) return <StateError error={session.error} onRetry={() => session.refetch()} />;

  const me = session.data;
  if (!me?.activeOrganization) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${translate(locale, 'nav.myDay')} · ${me.activeOrganization.name}`}
        description={
          myDay.data
            ? `${formatDashboardDate(myDay.data.date)} · ${myDay.data.timezone}. Follow-ups and calls for you only.`
            : 'Your follow-ups, call queue and today’s calling numbers.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void myDay.refetch()}
              className="btn-secondary btn-sm"
              disabled={myDay.isFetching}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', myDay.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh
            </button>
            <Link href="/app/leads" className="btn-primary btn-sm">
              Open leads
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </>
        }
      />

      {!me.activeOrganization.setupComplete ? (
        <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-muted">
            {translate(locale, 'app.setupProgress')} — finish onboarding to unlock the full setup.
          </p>
          <Link href="/app/onboarding" className="btn-secondary btn-sm">
            {translate(locale, 'app.continueSetup')}
          </Link>
        </div>
      ) : null}

      {myDay.isPending ? (
        <StateLoading />
      ) : myDay.isError ? (
        <StateError error={myDay.error} onRetry={() => void myDay.refetch()} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Calls today"
              value={String(myDay.data.today.calls)}
              hint={`${myDay.data.today.connected} connected`}
              icon={PhoneCall}
            />
            <Metric
              label="Connect rate"
              value={formatPercent(myDay.data.today.connectRate)}
              hint="Connected ÷ dialled"
              icon={CheckCircle2}
            />
            <Metric
              label="Talk time"
              value={formatDuration(myDay.data.today.talkTimeSeconds)}
              hint="Across today’s calls"
              icon={Timer}
            />
            <Metric
              label="Follow-ups"
              value={String(myDay.data.followUps.overdue + myDay.data.followUps.dueToday)}
              hint={`${myDay.data.followUps.overdue} overdue · ${myDay.data.followUps.dueToday} due today`}
              icon={AlarmClock}
            />
          </div>

          <div className="card-surface flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              {myDay.data.followUps.upcoming} upcoming
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ListTodo className="h-3.5 w-3.5" aria-hidden="true" />
              {myDay.data.taskCounts.overdue + myDay.data.taskCounts.dueToday} task
              {myDay.data.taskCounts.overdue + myDay.data.taskCounts.dueToday === 1 ? '' : 's'} due
              {' · '}
              {myDay.data.taskCounts.overdue} overdue
            </span>
            <span>
              Device call-log sync:{' '}
              {myDay.data.lastCallSyncAt
                ? formatTimeInZone(myDay.data.lastCallSyncAt, myDay.data.timezone)
                : 'no sync yet — connect the Android app to sync call logs'}
            </span>
          </div>

          <Panel
            title="Call queue"
            description="Overdue first, then today, then what is coming. One tap dials the lead from your phone."
          >
            {myDay.data.queue.length === 0 ? (
              <StateEmpty
                title="Nothing queued"
                body="No lead has a follow-up date yet. Set one from a lead to see it here."
              />
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[52rem] text-sm">
                  <caption className="sr-only">Your follow-up call queue</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Lead
                      </th>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Stage
                      </th>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Priority
                      </th>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Follow-up
                      </th>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Last outcome
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">
                        Call
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {myDay.data.queue.map((item) => (
                      <tr key={item.leadId} className="border-b border-line/70 last:border-0">
                        <td className="px-2 py-3">
                          <Link href={`/app/leads/${item.leadId}`} className="font-medium text-ink">
                            {item.name}
                          </Link>
                          <p className="text-xs tabular-nums text-muted">{item.phoneE164}</p>
                        </td>
                        <td className="px-2 py-3 text-muted">{item.stageName}</td>
                        <td className="px-2 py-3">
                          <span
                            className={cn(
                              'chip text-[0.68rem]',
                              item.priority === 'high' && 'border-warm/40 text-warm',
                            )}
                          >
                            {LEAD_PRIORITY_LABELS[item.priority]}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-muted">
                          {formatTimeInZone(item.nextFollowUpAt, myDay.data.timezone)}
                          <span className="ml-1.5 text-xs">
                            {formatDayTitle(item.nextFollowUpAt, myDay.data.timezone)}
                          </span>
                        </td>
                        <td className="px-2 py-3">
                          <span
                            className={cn(
                              'rounded-full border px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-[0.08em]',
                              BUCKET_STYLES[item.bucket],
                            )}
                          >
                            {item.bucket === 'overdue' && item.daysOverdue > 0
                              ? `${item.daysOverdue}d late`
                              : BUCKET_LABELS[item.bucket]}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-muted">
                          {item.lastOutcome ? LEAD_OUTCOME_LABELS[item.lastOutcome] : '—'}
                        </td>
                        <td className="px-2 py-3 text-right">
                          <a
                            href={`tel:${item.phoneE164}`}
                            className="btn-secondary btn-sm"
                            aria-label={`Call ${item.name}`}
                          >
                            <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                            Call
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {myDay.data.queue.length === 50 ? (
                  <p className="px-2 pt-3 text-xs text-muted">
                    Showing the first 50 follow-ups. Clear these to see the rest.
                  </p>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel
            title="Tasks"
            description="Open tasks assigned to you, earliest first. A task is a reminder with an owner; it is not a call log."
            actions={
              <Link href="/app/tasks" className="btn-secondary btn-sm">
                Manage tasks
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          >
            {myDay.data.tasks.length === 0 ? (
              <StateEmpty
                title="No open tasks"
                body="Add a task from the tasks screen or from a lead page to see it here."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {myDay.data.tasks.map((task) => (
                  <MyDayTask key={task.id} task={task} timezone={myDay.data.timezone} />
                ))}
              </ul>
            )}
            {myDay.data.tasks.length === 50 ? (
              <p className="pt-3 text-xs text-muted">
                Showing the first 50 open tasks. Clear these to see the rest.
              </p>
            ) : null}
          </Panel>
        </>
      )}
    </div>
  );
}

function MyDayTask({ task, timezone }: { task: MyDayTaskItem; timezone: string }) {
  const update = useUpdateTask(task.id);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{task.title}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{formatTimeInZone(task.dueAt, timezone)}</span>
          <span>{formatDayTitle(task.dueAt, timezone)}</span>
          {task.leadId ? (
            <Link href={`/app/leads/${task.leadId}`} className="link-quiet">
              {task.leadName ?? 'Lead'}
            </Link>
          ) : (
            <span>Internal</span>
          )}
          <span
            className={cn(
              'rounded-full border px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-[0.08em]',
              BUCKET_STYLES[task.bucket],
            )}
          >
            {task.bucket === 'overdue' && task.daysOverdue > 0
              ? `${task.daysOverdue}d late`
              : BUCKET_LABELS[task.bucket]}
          </span>
        </p>
      </div>
      <button
        type="button"
        className="btn-secondary btn-sm shrink-0"
        disabled={update.isPending}
        onClick={() => update.mutate({ status: 'done' })}
        aria-label={`Mark "${task.title}" done`}
      >
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Done
      </button>
    </li>
  );
}

function Metric({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof PhoneCall;
}) {
  return (
    <div className="card-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        <Icon className="h-4 w-4 text-accent" aria-hidden="true" />
      </div>
      <p className="mt-3 font-display text-3xl tabular-nums text-ink">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{hint}</p>
    </div>
  );
}

function formatDayTitle(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone });
}
