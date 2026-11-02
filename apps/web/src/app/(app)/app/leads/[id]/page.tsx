// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Archive,
  Loader2,
  MapPin,
  Building2,
  Mail,
  Phone,
  RotateCcw,
} from 'lucide-react';
import {
  ACTIVITY_KIND_LABELS,
  LEAD_OUTCOMES,
  LEAD_OUTCOME_LABELS,
  LEAD_PRIORITIES,
  LEAD_SOURCE_LABELS,
  PERMISSIONS,
  type LeadDetail,
  type LeadOutcome,
  type PipelineStageRow,
} from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { CallIntelligencePanel } from '@/components/app/call-intelligence-panel';
import { ErasureRequestForm } from '@/components/app/erasure-request-form';
import { FollowUpComposer } from '@/components/app/follow-up-composer';
import { LeadTasks } from '@/components/app/lead-tasks';
import { StatusPill, PriorityPill } from '@/components/app/lead-pills';
import { StateDenied, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  formatDateTime,
  formatPaise,
  fromDateTimeLocal,
  LEAD_PRIORITY_LABELS,
  toDateTimeLocal,
  rupeesToPaise,
} from '@/lib/lead-format';
import {
  useAssignLead,
  useLead,
  useLogLeadActivity,
  useMoveLeadStage,
  usePipelines,
  useUpdateLead,
} from '@/lib/leads';
import { useMembers } from '@/lib/org';
import { usePermissions, useSession } from '@/lib/session';

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const permissions = usePermissions();
  const session = useSession();
  const canView =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);
  const lead = useLead(id, canView);
  const pipelines = usePipelines(canView);

  if (!canView) return <StateDenied />;
  if (lead.isPending || session.isPending) return <StateLoading />;
  if (lead.isError) {
    return <StateError error={lead.error} onRetry={() => void lead.refetch()} />;
  }

  const data = lead.data;
  const defaultPipeline =
    pipelines.data?.find((pipeline) => pipeline.isDefault) ?? pipelines.data?.[0];
  const stages = defaultPipeline?.stages ?? [];
  const canAssign = permissions.has(PERMISSIONS.LEADS_ASSIGN);
  const isArchived = data.status === 'archived';

  return (
    <div className="space-y-6">
      <div>
        <Link href="/app/leads" className="link-quiet inline-flex items-center gap-1.5 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All leads
        </Link>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
        <div className="min-w-0">
          <h1 className="font-display text-display-md leading-tight">{data.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            <a
              href={`tel:${data.phoneE164}`}
              className="inline-flex items-center gap-1.5 hover:text-ink"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              {data.phone}
            </a>
            {data.email ? (
              <a
                href={`mailto:${data.email}`}
                className="inline-flex items-center gap-1.5 hover:text-ink"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                {data.email}
              </a>
            ) : null}
            {data.company ? (
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                {data.company}
              </span>
            ) : null}
            {data.city ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {data.city}
              </span>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StatusPill status={data.status} />
            <PriorityPill priority={data.priority} />
            <span className="text-xs text-muted">
              {data.stageName} · {LEAD_SOURCE_LABELS[data.source]}
              {data.ownerName ? ` · ${data.ownerName}` : ' · Unassigned'}
            </span>
          </div>
        </div>
        <ArchiveAction lead={data} />
      </header>

      {isArchived ? (
        <div className="rounded-xl border border-line bg-paper/60 px-4 py-3 text-sm text-muted">
          This lead is archived. It is hidden from the default list and the board. Restore it to log
          new activity.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="space-y-6">
          {isArchived ? null : <LogActivityForm lead={data} />}
          {isArchived ? null : <LeadTasks leadId={data.id} canAssign={canAssign} />}
          <CallIntelligencePanel lead={data} />
          {isArchived ? null : <FollowUpComposer lead={data} />}
          <Timeline lead={data} />
        </div>

        <div className="space-y-6">
          <Panel title="Stage & ownership">
            <div className="space-y-4">
              <div>
                <label htmlFor="lead-stage" className="field-label">
                  Stage
                </label>
                <StageSelect lead={data} stages={stages} />
              </div>

              <div>
                <label htmlFor="lead-priority" className="field-label">
                  Priority
                </label>
                <PrioritySelect lead={data} />
              </div>

              {canAssign ? (
                <div>
                  <label htmlFor="lead-owner" className="field-label">
                    Owner
                  </label>
                  <OwnerSelect lead={data} />
                </div>
              ) : null}
            </div>
          </Panel>

          <Panel title="Deal & follow-up">
            <div className="space-y-4">
              <ValueEditor lead={data} />
              <FollowUpEditor lead={data} />
              <dl className="space-y-2 text-xs text-muted">
                <div className="flex justify-between gap-3">
                  <dt>Created</dt>
                  <dd className="text-ink/80">{formatDateTime(data.createdAt)}</dd>
                </div>
                {data.createdByName ? (
                  <div className="flex justify-between gap-3">
                    <dt>Added by</dt>
                    <dd className="text-ink/80">{data.createdByName}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3">
                  <dt>Last activity</dt>
                  <dd className="text-ink/80">{formatDateTime(data.lastActivityAt)}</dd>
                </div>
                {data.teamName ? (
                  <div className="flex justify-between gap-3">
                    <dt>Team</dt>
                    <dd className="text-ink/80">{data.teamName}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </Panel>

          {data.notes ? (
            <Panel title="Notes">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink/85">
                {data.notes}
              </p>
            </Panel>
          ) : null}

          <ErasureRequestForm lead={data} />
        </div>
      </div>
    </div>
  );
}

function StageSelect({ lead, stages }: { lead: LeadDetail; stages: PipelineStageRow[] }) {
  const move = useMoveLeadStage(lead.id);
  return (
    <>
      <select
        id="lead-stage"
        className="select"
        value={lead.stageId}
        disabled={move.isPending || stages.length === 0}
        onChange={(event) => {
          if (event.target.value !== lead.stageId) move.mutate({ stageId: event.target.value });
        }}
      >
        {stages.length === 0 ? <option value="">Loading stages…</option> : null}
        {stages.map((stage) => (
          <option key={stage.id} value={stage.id}>
            {stage.name}
          </option>
        ))}
      </select>
      {move.isError ? <MutationError error={move.error} /> : null}
    </>
  );
}

function PrioritySelect({ lead }: { lead: LeadDetail }) {
  const update = useUpdateLead(lead.id);
  return (
    <>
      <select
        id="lead-priority"
        className="select"
        value={lead.priority}
        disabled={update.isPending}
        onChange={(event) =>
          update.mutate({ priority: event.target.value as LeadDetail['priority'] })
        }
      >
        {LEAD_PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {LEAD_PRIORITY_LABELS[priority]}
          </option>
        ))}
      </select>
      {update.isError ? <MutationError error={update.error} /> : null}
    </>
  );
}

function OwnerSelect({ lead }: { lead: LeadDetail }) {
  const permissions = usePermissions();
  const session = useSession();
  const canListMembers = permissions.has(PERMISSIONS.MEMBERS_VIEW);
  const members = useMembers(canListMembers);
  const assign = useAssignLead(lead.id);
  const me = session.data?.user;

  const active = (members.data ?? []).filter((member) => member.status !== 'invited');
  const known = lead.ownerUserId
    ? active.some((member) => member.userId === lead.ownerUserId)
    : true;

  return (
    <>
      <select
        id="lead-owner"
        className="select"
        value={lead.ownerUserId ?? ''}
        disabled={assign.isPending}
        onChange={(event) => assign.mutate({ ownerUserId: event.target.value || null })}
      >
        <option value="">Unassigned</option>
        {me ? <option value={me.id}>Assign to me</option> : null}
        {lead.ownerUserId && !known && lead.ownerName ? (
          <option value={lead.ownerUserId}>{lead.ownerName}</option>
        ) : null}
        {active
          .filter((member) => member.userId !== me?.id)
          .map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.fullName} · {member.roleKey}
            </option>
          ))}
      </select>
      {assign.isError ? <MutationError error={assign.error} /> : null}
    </>
  );
}

function ValueEditor({ lead }: { lead: LeadDetail }) {
  const update = useUpdateLead(lead.id);
  const [value, setValue] = useState(
    lead.valuePaise === null ? '' : String(Math.round(lead.valuePaise / 100)),
  );

  useEffect(() => {
    setValue(lead.valuePaise === null ? '' : String(Math.round(lead.valuePaise / 100)));
  }, [lead.valuePaise]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        update.mutate({ valuePaise: rupeesToPaise(value) });
      }}
    >
      <label htmlFor="lead-value" className="field-label">
        Deal value (₹)
      </label>
      <div className="flex gap-2">
        <input
          id="lead-value"
          className="input"
          inputMode="numeric"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="No value set"
        />
        <button type="submit" className="btn-secondary btn-sm shrink-0" disabled={update.isPending}>
          Save
        </button>
      </div>
      {update.isError ? <MutationError error={update.error} /> : null}
    </form>
  );
}

function FollowUpEditor({ lead }: { lead: LeadDetail }) {
  const update = useUpdateLead(lead.id);
  const [when, setWhen] = useState(toDateTimeLocal(lead.nextFollowUpAt));

  useEffect(() => {
    setWhen(toDateTimeLocal(lead.nextFollowUpAt));
  }, [lead.nextFollowUpAt]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        update.mutate({ nextFollowUpAt: fromDateTimeLocal(when) });
      }}
    >
      <label htmlFor="lead-follow-up" className="field-label">
        Next follow-up
      </label>
      <div className="flex gap-2">
        <input
          id="lead-follow-up"
          type="datetime-local"
          className="input"
          value={when}
          onChange={(event) => setWhen(event.target.value)}
        />
        <button type="submit" className="btn-secondary btn-sm shrink-0" disabled={update.isPending}>
          Save
        </button>
      </div>
      <p className="field-hint">
        Follow-up dates feed the due-today and overdue counts on the leads screen.
      </p>
      {update.isError ? <MutationError error={update.error} /> : null}
    </form>
  );
}

function LogActivityForm({ lead }: { lead: LeadDetail }) {
  const log = useLogLeadActivity(lead.id);
  const [kind, setKind] = useState<'call' | 'note' | 'whatsapp' | 'email' | 'meeting'>('call');
  const [outcome, setOutcome] = useState<LeadOutcome | ''>('connected');
  const [summary, setSummary] = useState('');
  const [when, setWhen] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await log.mutateAsync({
        kind,
        outcome: kind === 'call' ? outcome || null : null,
        summary: summary.trim(),
        nextFollowUpAt: fromDateTimeLocal(when),
      });
      setSummary('');
      setWhen('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The activity could not be saved.');
    }
  }

  return (
    <Panel
      title="Log an interaction"
      description="Each entry is append-only. A call must record what happened so the timeline stays honest."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="activity-kind" className="field-label">
              Type
            </label>
            <select
              id="activity-kind"
              className="select"
              value={kind}
              onChange={(event) => setKind(event.target.value as typeof kind)}
            >
              <option value="call">Call</option>
              <option value="note">Note</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
              <option value="meeting">Meeting</option>
            </select>
          </div>

          {kind === 'call' ? (
            <div>
              <label htmlFor="activity-outcome" className="field-label">
                Call outcome
              </label>
              <select
                id="activity-outcome"
                className="select"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as LeadOutcome | '')}
              >
                {LEAD_OUTCOMES.map((item) => (
                  <option key={item} value={item}>
                    {LEAD_OUTCOME_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div>
          <label htmlFor="activity-summary" className="field-label">
            What happened
          </label>
          <textarea
            id="activity-summary"
            className="textarea"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="Spoke about a 3BHK in Baner; sending floor plans"
            required
          />
        </div>

        <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <label htmlFor="activity-follow-up" className="field-label">
              Next follow-up (optional)
            </label>
            <input
              id="activity-follow-up"
              type="datetime-local"
              className="input"
              value={when}
              onChange={(event) => setWhen(event.target.value)}
            />
          </div>
          <button type="submit" disabled={log.isPending} className="btn-primary btn-sm">
            {log.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Save activity
          </button>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {log.isError ? <MutationError error={log.error} /> : null}
      </form>
    </Panel>
  );
}

function Timeline({ lead }: { lead: LeadDetail }) {
  return (
    <Panel
      title="Timeline"
      description={`${lead.activities.length} entr${lead.activities.length === 1 ? 'y' : 'ies'} kept for this lead.`}
    >
      {lead.activities.length === 0 ? (
        <p className="text-sm text-muted">Nothing logged yet.</p>
      ) : (
        <ol className="relative space-y-5 border-l border-line pl-5">
          {lead.activities.map((activity) => (
            <li key={activity.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute -left-[1.6rem] top-1.5 h-2 w-2 rounded-full bg-accent"
              />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-ink">
                  {ACTIVITY_KIND_LABELS[activity.kind]}
                  {activity.outcome ? ` · ${LEAD_OUTCOME_LABELS[activity.outcome]}` : ''}
                </p>
                <p className="text-xs tabular-nums text-muted">
                  {formatDateTime(activity.occurredAt)}
                </p>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink/85">
                {activity.summary}
              </p>
              <p className="mt-1 text-xs text-muted">
                {activity.actorName ?? 'System'}
                {activity.nextFollowUpAt
                  ? ` · follow-up ${formatDateTime(activity.nextFollowUpAt)}`
                  : ''}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function ArchiveAction({ lead }: { lead: LeadDetail }) {
  const update = useUpdateLead(lead.id);
  const [confirming, setConfirming] = useState(false);
  const archived = lead.status === 'archived';

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="btn-secondary btn-sm"
        disabled={update.isPending}
      >
        {archived ? (
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {archived ? 'Restore lead' : 'Archive lead'}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-line bg-paper/60 px-3 py-2">
      <p className="text-xs text-ink">
        {archived ? 'Restore this lead?' : 'Archive this lead? It is kept and can be restored.'}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={update.isPending}
          onClick={() =>
            update.mutate({ archive: !archived }, { onSuccess: () => setConfirming(false) })
          }
        >
          {update.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          Confirm
        </button>
        <button type="button" onClick={() => setConfirming(false)} className="btn-ghost btn-sm">
          Cancel
        </button>
      </div>
    </div>
  );
}

function MutationError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="mt-2 text-xs text-danger">
      {error instanceof ApiError ? error.message : 'That change could not be saved.'}
    </p>
  );
}
