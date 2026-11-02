// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import { CalendarClock, CheckCircle2, Loader2, Plus, RotateCcw, XCircle } from 'lucide-react';
import {
  LEAD_PRIORITIES,
  PERMISSIONS,
  TASK_STATUS_LABELS,
  type LeadRow,
  type TaskRow,
  type TaskStatus,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { formatDateTime, fromDateTimeLocal, LEAD_PRIORITY_LABELS } from '@/lib/lead-format';
import { useLeadList } from '@/lib/leads';
import { useMembers } from '@/lib/org';
import { usePermissions, useSession } from '@/lib/session';
import { useCreateTask, useTasks, useUpdateTask } from '@/lib/tasks';
import { cn } from '@/lib/utils';

const STATUS_FILTERS: Array<{ key: TaskStatus | 'all'; label: string }> = [
  { key: 'open', label: 'Open' },
  { key: 'done', label: 'Done' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All' },
];

export default function TasksPage() {
  const session = useSession();
  const permissions = usePermissions();
  const canSeeLeads =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);
  const [status, setStatus] = useState<TaskStatus | 'all'>('open');
  const tasks = useTasks(
    { status: status === 'all' ? undefined : status, limit: 100 },
    canSeeLeads,
  );

  if (session.isPending) return <StateLoading />;
  if (session.error) return <StateError error={session.error} onRetry={() => session.refetch()} />;
  if (!session.data?.activeOrganization) return null;
  if (!canSeeLeads) {
    return (
      <StateEmpty
        title="Tasks are part of the sales workspace"
        body="Ask an owner or admin to give your role access to leads."
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Work with an owner and a due time. Tasks are separate from the activity timeline: the timeline records what happened, tasks record what still has to happen."
      />

      <TaskComposer />

      <Panel
        title="Your tasks"
        description="Tasks assigned to you, plus anything you created for someone else."
        actions={
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter tasks by status">
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter.key}
                type="button"
                onClick={() => setStatus(filter.key)}
                aria-pressed={status === filter.key}
                className={cn('btn-sm', status === filter.key ? 'btn-primary' : 'btn-secondary')}
              >
                {filter.label}
              </button>
            ))}
          </div>
        }
      >
        {tasks.isPending ? (
          <StateLoading />
        ) : tasks.isError ? (
          <StateError error={tasks.error} onRetry={() => void tasks.refetch()} />
        ) : tasks.data.length === 0 ? (
          <StateEmpty
            title={status === 'open' ? 'Nothing due' : 'No tasks here'}
            body={
              status === 'open'
                ? 'Create a task above, or add one from a lead page.'
                : 'Switch the filter to see other tasks.'
            }
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {tasks.data.map((task) => (
              <TaskItem key={task.id} task={task} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function TaskComposer() {
  const session = useSession();
  const permissions = usePermissions();
  const canAssign = permissions.has(PERMISSIONS.LEADS_ASSIGN);
  const canListMembers = permissions.has(PERMISSIONS.MEMBERS_VIEW);
  const members = useMembers(canListMembers);
  const leads = useLeadList({ page: 1, pageSize: 100, sort: 'follow_up' });
  const create = useCreateTask();

  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [leadId, setLeadId] = useState('');
  const [assignedUserId, setAssignedUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const me = session.data?.user;
  const activeMembers = useMemo(
    () => (members.data ?? []).filter((member) => member.status === 'active'),
    [members.data],
  );
  const activeLeads = useMemo(
    () => (leads.data?.items ?? []).filter((lead: LeadRow) => lead.status !== 'archived'),
    [leads.data],
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const dueIso = fromDateTimeLocal(dueAt);
    if (!title.trim() || !dueIso) {
      setError('Add a title and a due date.');
      return;
    }
    try {
      await create.mutateAsync({
        title: title.trim(),
        dueAt: dueIso,
        priority,
        leadId: leadId || undefined,
        assignedUserId: assignedUserId || undefined,
      });
      setTitle('');
      setDueAt('');
      setLeadId('');
      setAssignedUserId('');
      setPriority('normal');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The task could not be saved.');
    }
  }

  return (
    <Panel title="New task" description="Give it a time you will actually see on My Day.">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="task-title" className="field-label">
              Task
            </label>
            <input
              id="task-title"
              className="input"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Send the revised quotation"
              required
            />
          </div>
          <div>
            <label htmlFor="task-due" className="field-label">
              Due
            </label>
            <input
              id="task-due"
              type="datetime-local"
              className="input"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="task-priority" className="field-label">
              Priority
            </label>
            <select
              id="task-priority"
              className="select"
              value={priority}
              onChange={(event) => setPriority(event.target.value as typeof priority)}
            >
              {LEAD_PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {LEAD_PRIORITY_LABELS[item]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="task-lead" className="field-label">
              Lead (optional)
            </label>
            <select
              id="task-lead"
              className="select"
              value={leadId}
              onChange={(event) => setLeadId(event.target.value)}
            >
              <option value="">No lead — internal task</option>
              {activeLeads.map((lead) => (
                <option key={lead.id} value={lead.id}>
                  {lead.name} · {lead.phone}
                </option>
              ))}
            </select>
          </div>
          {canAssign ? (
            <div>
              <label htmlFor="task-assignee" className="field-label">
                Assign to
              </label>
              <select
                id="task-assignee"
                className="select"
                value={assignedUserId}
                onChange={(event) => setAssignedUserId(event.target.value)}
              >
                <option value="">Me{me ? ` (${me.fullName})` : ''}</option>
                {activeMembers
                  .filter((member) => member.userId !== me?.id)
                  .map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.fullName} · {member.roleKey}
                    </option>
                  ))}
              </select>
            </div>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <button type="submit" className="btn-primary btn-sm" disabled={create.isPending}>
          {create.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Add task
        </button>
      </form>
    </Panel>
  );
}

function TaskItem({ task }: { task: TaskRow }) {
  const update = useUpdateTask(task.id);
  const overdue = task.status === 'open' && Date.parse(task.dueAt) < Date.now();

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className={cn(
              'text-sm font-medium',
              task.status === 'open' ? 'text-ink' : 'text-muted',
            )}
          >
            {task.title}
          </p>
          <span
            className={cn(
              'chip text-[0.65rem]',
              task.status === 'done' && 'border-success/40 text-success',
              task.status === 'cancelled' && 'border-line text-muted',
              overdue && 'border-danger/40 text-danger',
            )}
          >
            {overdue ? 'Overdue' : TASK_STATUS_LABELS[task.status]}
          </span>
          {task.priority === 'high' ? (
            <span className="chip border-warm/40 text-[0.65rem] text-warm">High</span>
          ) : null}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatDateTime(task.dueAt)}
          </span>
          {task.leadId ? (
            <Link href={`/app/leads/${task.leadId}`} className="link-quiet">
              {task.leadName ?? 'Lead'}
            </Link>
          ) : (
            <span>Internal</span>
          )}
          {task.assignedUserName ? <span>{task.assignedUserName}</span> : null}
        </p>
        {task.notes ? (
          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-ink/75">
            {task.notes}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-1.5">
        {task.status === 'open' ? (
          <>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={update.isPending}
              onClick={() => update.mutate({ status: 'done' })}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Done
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={update.isPending}
              onClick={() => update.mutate({ status: 'cancelled' })}
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={update.isPending}
            onClick={() => update.mutate({ status: 'open' })}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reopen
          </button>
        )}
      </div>
    </li>
  );
}
