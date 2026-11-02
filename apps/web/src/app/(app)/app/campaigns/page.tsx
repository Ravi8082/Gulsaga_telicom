// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Pause, Play, Plus, RefreshCw, Square, X } from 'lucide-react';
import {
  CAMPAIGN_ASSIGNMENT_MODES,
  CAMPAIGN_ASSIGNMENT_MODE_LABELS,
  CAMPAIGN_MAX_LEADS,
  CAMPAIGN_STATUS_LABELS,
  LEAD_PRIORITIES,
  LEAD_SOURCE_KEYS,
  LEAD_SOURCE_LABELS,
  PERMISSIONS,
  type CampaignAssignmentMode,
  type CampaignDetail,
  type CampaignRow,
  type CampaignStatus,
  type CreateCampaignInput,
  type LeadPriority,
  type LeadSourceKey,
  type PipelineStageRow,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { useCampaign, useCampaignAction, useCampaigns, useCreateCampaign } from '@/lib/campaigns';
import { LEAD_PRIORITY_LABELS, formatDateTime } from '@/lib/lead-format';
import { usePipelines } from '@/lib/leads';
import { useMembers } from '@/lib/org';
import { usePermissions } from '@/lib/session';
import { cn } from '@/lib/utils';

const STATUS_TONE: Record<CampaignStatus, string> = {
  draft: 'border-line text-muted',
  running: 'border-accent/40 bg-accent/10 text-accent-strong',
  paused: 'border-warm/40 bg-warm/10 text-ink',
  completed: 'border-line text-ink/70',
};

export default function CampaignsPage() {
  const permissions = usePermissions();
  const canManage = permissions.has(PERMISSIONS.CAMPAIGNS_MANAGE);
  const campaigns = useCampaigns(canManage);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = useCampaign(selectedId, canManage);

  if (!canManage) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dialler campaigns"
        description="Group leads into a calling push and share them across agents. Starting a campaign assigns the leads once — agents see their share in My Day and the Android app."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void campaigns.refetch()}
              className="btn-secondary btn-sm"
              disabled={campaigns.isFetching}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', campaigns.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setCreating((open) => !open)}
              className="btn-primary btn-sm"
            >
              {creating ? (
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {creating ? 'Close form' : 'New campaign'}
            </button>
          </div>
        }
      />

      {creating ? <CampaignForm onDone={() => setCreating(false)} /> : null}

      {campaigns.isPending ? (
        <StateLoading />
      ) : campaigns.isError ? (
        <StateError error={campaigns.error} onRetry={() => void campaigns.refetch()} />
      ) : campaigns.data.length === 0 ? (
        <StateEmpty
          title="No campaigns yet"
          body="Create a campaign to pull matching open leads and hand them to your agents in one action."
        />
      ) : (
        <div className="space-y-4">
          {campaigns.data.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              expanded={selectedId === campaign.id}
              onToggle={() =>
                setSelectedId((current) => (current === campaign.id ? null : campaign.id))
              }
            />
          ))}
        </div>
      )}

      {selectedId ? (
        detail.isPending ? (
          <StateLoading />
        ) : detail.isError ? (
          <StateError error={detail.error} onRetry={() => void detail.refetch()} />
        ) : detail.data ? (
          <CampaignLeads detail={detail.data} />
        ) : null
      ) : null}
    </div>
  );
}

function CampaignForm({ onDone }: { onDone: () => void }) {
  const create = useCreateCampaign();
  const members = useMembers();
  const pipelines = usePipelines();
  const [name, setName] = useState('');
  const [assignmentMode, setAssignmentMode] = useState<CampaignAssignmentMode>('round_robin');
  const [stageId, setStageId] = useState('');
  const [source, setSource] = useState<LeadSourceKey | ''>('');
  const [priority, setPriority] = useState<LeadPriority | ''>('');
  const [maxLeads, setMaxLeads] = useState('100');
  const [agentIds, setAgentIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const stages: PipelineStageRow[] =
    (pipelines.data?.find((pipeline) => pipeline.isDefault) ?? pipelines.data?.[0])?.stages ?? [];
  const activeMembers = (members.data ?? []).filter((member) => member.status === 'active');

  function toggleAgent(userId: string) {
    setAgentIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const input: CreateCampaignInput = {
      name: name.trim(),
      assignmentMode,
      maxLeads: Number(maxLeads),
      agentIds,
      ...(stageId ? { stageId } : {}),
      ...(source ? { source } : {}),
      ...(priority ? { priority } : {}),
    };
    try {
      await create.mutateAsync(input);
      onDone();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The campaign could not be created.');
    }
  }

  return (
    <Panel
      title="New campaign"
      description="Only open leads matching every filter are picked up, up to the cap. Assignment happens when you start the campaign."
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="campaign-name" className="field-label">
              Campaign name
            </label>
            <input
              id="campaign-name"
              className="input"
              value={name}
              maxLength={80}
              required
              onChange={(event) => setName(event.target.value)}
              placeholder="November site-visit push"
            />
          </div>

          <div>
            <label htmlFor="campaign-mode" className="field-label">
              Assignment
            </label>
            <select
              id="campaign-mode"
              className="select"
              value={assignmentMode}
              onChange={(event) => setAssignmentMode(event.target.value as CampaignAssignmentMode)}
            >
              {CAMPAIGN_ASSIGNMENT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {CAMPAIGN_ASSIGNMENT_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
            <p className="field-hint">
              {assignmentMode === 'round_robin'
                ? 'Leads are dealt to the chosen agents in turn.'
                : 'Leads stay with their current owner when that owner is on the campaign; the rest are dealt out.'}
            </p>
          </div>

          <div>
            <label htmlFor="campaign-max" className="field-label">
              Maximum leads
            </label>
            <input
              id="campaign-max"
              className="input"
              type="number"
              min={1}
              max={CAMPAIGN_MAX_LEADS}
              value={maxLeads}
              onChange={(event) => setMaxLeads(event.target.value)}
            />
            <p className="field-hint">Up to {CAMPAIGN_MAX_LEADS} leads per campaign.</p>
          </div>

          <div>
            <label htmlFor="campaign-stage" className="field-label">
              Stage filter (optional)
            </label>
            <select
              id="campaign-stage"
              className="select"
              value={stageId}
              onChange={(event) => setStageId(event.target.value)}
            >
              <option value="">Any stage</option>
              {stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="campaign-source" className="field-label">
              Source filter (optional)
            </label>
            <select
              id="campaign-source"
              className="select"
              value={source}
              onChange={(event) => setSource(event.target.value as LeadSourceKey | '')}
            >
              <option value="">Any source</option>
              {LEAD_SOURCE_KEYS.map((item) => (
                <option key={item} value={item}>
                  {LEAD_SOURCE_LABELS[item]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="campaign-priority" className="field-label">
              Priority filter (optional)
            </label>
            <select
              id="campaign-priority"
              className="select"
              value={priority}
              onChange={(event) => setPriority(event.target.value as LeadPriority | '')}
            >
              <option value="">Any priority</option>
              {LEAD_PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {LEAD_PRIORITY_LABELS[item]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset>
          <legend className="field-label">Agents</legend>
          {members.isPending ? (
            <StateLoading />
          ) : activeMembers.length === 0 ? (
            <p className="text-sm text-muted">
              Invite an active member before creating a campaign.
            </p>
          ) : (
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {activeMembers.map((member) => (
                <label
                  key={member.userId}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition',
                    agentIds.includes(member.userId)
                      ? 'border-accent/50 bg-accent/5'
                      : 'border-line hover:bg-ink/5',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--accent)]"
                    checked={agentIds.includes(member.userId)}
                    onChange={() => toggleAgent(member.userId)}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{member.fullName}</span>
                    <span className="block text-xs text-muted">
                      {member.roleKey}
                      {member.teamName ? ` · ${member.teamName}` : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <p className="field-hint">{agentIds.length} selected.</p>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="btn-primary btn-sm"
            disabled={create.isPending || agentIds.length === 0}
          >
            {create.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Create campaign
          </button>
          <button type="button" onClick={onDone} className="btn-ghost btn-sm">
            Cancel
          </button>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Panel>
  );
}

function CampaignCard({
  campaign,
  expanded,
  onToggle,
}: {
  campaign: CampaignRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const action = useCampaignAction(campaign.id);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: 'start' | 'pause' | 'resume' | 'complete') {
    setError(null);
    try {
      await action.mutateAsync({ action: kind });
      setConfirming(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The campaign could not be updated.');
    }
  }

  const metrics = campaign.metrics;
  const progress = metrics.assigned > 0 ? Math.round((metrics.called / metrics.assigned) * 100) : 0;

  return (
    <section className="card-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onToggle} className="text-left">
            <h2 className="font-display text-xl leading-snug text-ink hover:text-accent-strong">
              {campaign.name}
            </h2>
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span
              className={cn(
                'inline-flex rounded-full border px-2.5 py-0.5',
                STATUS_TONE[campaign.status],
              )}
            >
              {CAMPAIGN_STATUS_LABELS[campaign.status]}
            </span>
            <span>{CAMPAIGN_ASSIGNMENT_MODE_LABELS[campaign.assignmentMode]}</span>
            {campaign.stageName ? <span>· {campaign.stageName}</span> : null}
            {campaign.source ? <span>· {LEAD_SOURCE_LABELS[campaign.source]}</span> : null}
            {campaign.priority ? <span>· {LEAD_PRIORITY_LABELS[campaign.priority]}</span> : null}
            <span>· cap {campaign.maxLeads}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {campaign.status === 'draft' ? (
            confirming ? (
              <span className="flex items-center gap-2 rounded-xl border border-line bg-paper/60 px-3 py-1.5 text-xs">
                Assign leads now?
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={action.isPending}
                  onClick={() => void run('start')}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setConfirming(false)}
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => setConfirming(true)}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Start
              </button>
            )
          ) : null}
          {campaign.status === 'running' ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={action.isPending}
              onClick={() => void run('pause')}
            >
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              Pause
            </button>
          ) : null}
          {campaign.status === 'paused' ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={action.isPending}
              onClick={() => void run('resume')}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          ) : null}
          {campaign.status === 'running' || campaign.status === 'paused' ? (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={action.isPending}
              onClick={() => void run('complete')}
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              Complete
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-4">
        <SmallMetric label="Assigned" value={metrics.assigned} />
        <SmallMetric label="Called" value={metrics.called} />
        <SmallMetric label="Connected" value={metrics.connected} />
        <SmallMetric label="Remaining" value={metrics.remaining} />
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-accent/70"
          style={{ width: `${progress}%` }}
          aria-hidden="true"
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <p>
          {campaign.createdByName ? `Created by ${campaign.createdByName} · ` : ''}
          {formatDateTime(campaign.createdAt)}
          {campaign.startedAt ? ` · Started ${formatDateTime(campaign.startedAt)}` : ''}
          {campaign.completedAt ? ` · Completed ${formatDateTime(campaign.completedAt)}` : ''}
        </p>
        <p>{campaign.agents.map((agent) => agent.fullName).join(', ') || 'No agents'}</p>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      {action.isPending ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          Updating…
        </p>
      ) : null}
      {expanded ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-accent-strong">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Showing assigned leads below.
        </p>
      ) : null}
    </section>
  );
}

function CampaignLeads({ detail }: { detail: CampaignDetail }) {
  return (
    <Panel
      title={`Assigned leads · ${detail.name}`}
      description="Each row is one lead this campaign handed out. Outcomes come from real calls, not assumptions."
    >
      {detail.leads.length === 0 ? (
        <p className="text-sm text-muted">
          No leads assigned yet. Start the campaign to pick up matching open leads.
        </p>
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <caption className="sr-only">Leads assigned by this campaign</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th scope="col" className="px-2 py-2 font-semibold">
                  Lead
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Stage
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Assigned to
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Assigned
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Last call
                </th>
              </tr>
            </thead>
            <tbody>
              {detail.leads.map((lead) => (
                <tr key={lead.leadId} className="border-b border-line/70 last:border-0">
                  <td className="px-2 py-3">
                    <Link
                      href={`/app/leads/${lead.leadId}`}
                      className="link-quiet font-medium text-ink"
                    >
                      {lead.name}
                    </Link>
                    <span className="block text-xs text-muted">{lead.phoneE164}</span>
                  </td>
                  <td className="px-2 py-3 text-muted">{lead.stageName}</td>
                  <td className="px-2 py-3 text-muted">{lead.assignedUserName ?? 'Unassigned'}</td>
                  <td className="px-2 py-3 text-muted">{formatDateTime(lead.assignedAt)}</td>
                  <td className="px-2 py-3 text-muted">
                    {lead.lastCallAt
                      ? `${formatDateTime(lead.lastCallAt)}${lead.lastCallOutcome ? ` · ${lead.lastCallOutcome}` : ''}`
                      : 'Not called yet'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function SmallMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums text-ink">{value}</p>
    </div>
  );
}
