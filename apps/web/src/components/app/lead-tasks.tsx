// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { CalendarClock, CheckCircle2, Loader2, Plus, RotateCcw } from 'lucide-react';
import { LEAD_PRIORITIES, TASK_STATUS_LABELS, type TaskRow } from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { formatDateTime, fromDateTimeLocal, LEAD_PRIORITY_LABELS } from '@/lib/lead-format';
import { useMembers } from '@/lib/org';
import { useSession } from '@/lib/session';
import { useCreateTask, useTasks, useUpdateTask } from '@/lib/tasks';
import { cn } from '@/lib/utils';

export function LeadTasks({ leadId, canAssign }: { leadId: string; canAssign: boolean }) {
  const tasks = useTasks({ leadId, limit: 50 });

  return (
    <Panel
      title="Tasks"
      description="Reminders for this lead. They surface on My Day when they come due."
    >
      <TaskComposer leadId={leadId} canAssign={canAssign} />
      <div className="mt-5 border-t border-line pt-4">
        {tasks.isPending ? (
          <StateLoading />
        ) : tasks.isError ? (
          <StateError error={tasks.error} onRetry={() => void tasks.refetch()} />
        ) : tasks.data.length === 0 ? (
          <StateEmpty
            title="No tasks yet"
            body="Add the next thing this lead needs — a quote, a site visit or a callback."
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {tasks.data.map((task) => (
              <TaskLine key={task.id} task={task} />
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function TaskComposer({ leadId, canAssign }: { leadId: string; canAssign: boolean }) {
  const session = useSession();
  const members = useMembers(canAssign);
  const create = useCreateTask();
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [assignedUserId, setAssignedUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const me = session.data?.user;
  const active = useMemo(
    () => (members.data ?? []).filter((member) => member.status === 'active'),
    [members.data],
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
        leadId,
        title: title.trim(),
        dueAt: dueIso,
        priority,
        assignedUserId: assignedUserId || undefined,
      });
      setTitle('');
      setDueAt('');
      setPriority('normal');
      setAssignedUserId('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The task could not be saved.');
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor="lead-task-title" className="field-label">
          New task
        </label>
        <input
          id="lead-task-title"
          className="input"
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Call back with the revised price"
          required
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="lead-task-due" className="field-label">
            Due
          </label>
          <input
            id="lead-task-due"
            type="datetime-local"
            className="input"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="lead-task-priority" className="field-label">
            Priority
          </label>
          <select
            id="lead-task-priority"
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
      </div>
      {canAssign ? (
        <div>
          <label htmlFor="lead-task-assignee" className="field-label">
            Assign to
          </label>
          <select
            id="lead-task-assignee"
            className="select"
            value={assignedUserId}
            onChange={(event) => setAssignedUserId(event.target.value)}
          >
            <option value="">Me{me ? ` (${me.fullName})` : ''}</option>
            {active
              .filter((member) => member.userId !== me?.id)
              .map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.fullName} · {member.roleKey}
                </option>
              ))}
          </select>
        </div>
      ) : null}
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
  );
}

function TaskLine({ task }: { task: TaskRow }) {
  const update = useUpdateTask(task.id);
  const overdue = task.status === 'open' && Date.parse(task.dueAt) < Date.now();

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p
          className={cn('text-sm font-medium', task.status === 'open' ? 'text-ink' : 'text-muted')}
        >
          {task.title}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatDateTime(task.dueAt)}
          </span>
          <span
            className={cn(
              'chip text-[0.65rem]',
              task.status === 'done' && 'border-success/40 text-success',
              overdue && 'border-danger/40 text-danger',
            )}
          >
            {overdue ? 'Overdue' : TASK_STATUS_LABELS[task.status]}
          </span>
          {task.assignedUserName ? <span>{task.assignedUserName}</span> : null}
        </p>
      </div>
      {task.status === 'open' ? (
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
      ) : (
        <button
          type="button"
          className="btn-ghost btn-sm shrink-0"
          disabled={update.isPending}
          onClick={() => update.mutate({ status: 'open' })}
          aria-label={`Reopen "${task.title}"`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reopen
        </button>
      )}
    </li>
  );
}
