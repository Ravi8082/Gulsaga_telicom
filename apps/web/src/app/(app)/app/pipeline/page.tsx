// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { PERMISSIONS, type LeadRow, type PipelineStageRow } from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { PriorityPill } from '@/components/app/lead-pills';
import { StateDenied, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { formatDateTime, formatPaise } from '@/lib/lead-format';
import { useLeadBoard, useMoveLeadStage, usePipelines } from '@/lib/leads';
import { usePermissions } from '@/lib/session';

export default function PipelinePage() {
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);
  const pipelines = usePipelines(canView);
  const [pipelineId, setPipelineId] = useState<string | undefined>(undefined);
  const activePipeline =
    pipelines.data?.find((pipeline) => pipeline.id === pipelineId) ??
    pipelines.data?.find((pipeline) => pipeline.isDefault) ??
    pipelines.data?.[0];
  const board = useLeadBoard(activePipeline?.id, canView);

  if (!canView) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipeline"
        description="Leads grouped by stage. Moving a lead to a won or lost stage syncs its status; the board caps each stage at 50 cards."
        actions={
          <>
            <Link href="/app/import" className="btn-secondary btn-sm">
              Import CSV
            </Link>
            <Link href="/app/leads" className="btn-primary btn-sm">
              Open leads
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </>
        }
      />

      {pipelines.data && pipelines.data.length > 1 ? (
        <div className="max-w-xs">
          <label htmlFor="pipeline-picker" className="field-label">
            Pipeline
          </label>
          <select
            id="pipeline-picker"
            className="select"
            value={activePipeline?.id ?? ''}
            onChange={(event) => setPipelineId(event.target.value)}
          >
            {pipelines.data.map((pipeline) => (
              <option key={pipeline.id} value={pipeline.id}>
                {pipeline.name}
                {pipeline.isDefault ? ' (default)' : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {pipelines.isPending || board.isPending ? (
        <StateLoading />
      ) : pipelines.isError ? (
        <StateError error={pipelines.error} onRetry={() => void pipelines.refetch()} />
      ) : board.isError ? (
        <StateError error={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data || board.data.stages.length === 0 ? (
        <Panel title="No pipeline yet">
          <p className="text-sm text-muted">Finish onboarding to create your default pipeline.</p>
        </Panel>
      ) : (
        <>
          <div className="-mx-2 overflow-x-auto pb-2">
            <div className="flex min-w-max items-start gap-3 px-2">
              {board.data.stages.map((column) => (
                <section
                  key={column.stage.id}
                  aria-label={`${column.stage.name} stage`}
                  className="w-[17.5rem] shrink-0 rounded-2xl border border-line bg-raised/60"
                >
                  <header className="border-b border-line px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate text-sm font-semibold text-ink">
                        {column.stage.name}
                      </h2>
                      <span className="chip shrink-0 px-2 py-0.5 text-[0.6rem]">
                        {column.stage.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {column.total} lead{column.total === 1 ? '' : 's'}
                      {column.valuePaise > 0 ? ` · ${formatPaise(column.valuePaise)}` : ''}
                    </p>
                  </header>

                  <div className="space-y-2 p-2.5">
                    {column.leads.length === 0 ? (
                      <p className="px-1 py-4 text-center text-xs text-muted">No leads here.</p>
                    ) : (
                      column.leads.map((lead) => (
                        <BoardCard
                          key={lead.id}
                          lead={lead}
                          stages={board.data.stages.map((item) => item.stage)}
                        />
                      ))
                    )}
                    {column.total > column.leads.length ? (
                      <p className="px-1 py-1 text-center text-[0.7rem] text-muted">
                        Showing the newest {column.leads.length} of {column.total}.
                      </p>
                    ) : null}
                  </div>
                </section>
              ))}
            </div>
          </div>

          {board.data.unscheduled > 0 ? (
            <p className="text-xs leading-relaxed text-muted">
              {board.data.unscheduled} open lead{board.data.unscheduled === 1 ? '' : 's'} without a
              next follow-up date. They still appear on the board but will not surface in the
              due-today queue.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function BoardCard({ lead, stages }: { lead: LeadRow; stages: PipelineStageRow[] }) {
  const move = useMoveLeadStage(lead.id);

  return (
    <article className="rounded-xl border border-line bg-paper/80 p-3 shadow-hair">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/app/leads/${lead.id}`}
          className="min-w-0 truncate text-sm font-medium text-ink hover:underline"
        >
          {lead.name}
        </Link>
        <PriorityPill priority={lead.priority} />
      </div>
      <p className="mt-1 text-xs tabular-nums text-muted">{lead.phone}</p>
      <p className="mt-1 text-xs text-muted">
        {lead.ownerName ?? 'Unassigned'}
        {lead.valuePaise !== null ? ` · ${formatPaise(lead.valuePaise)}` : ''}
      </p>
      {lead.nextFollowUpAt ? (
        <p className="mt-1.5 text-[0.7rem] text-muted">
          Follow-up {formatDateTime(lead.nextFollowUpAt)}
        </p>
      ) : null}

      <div className="mt-2.5 border-t border-line pt-2">
        <label htmlFor={`move-${lead.id}`} className="sr-only">
          Move {lead.name} to another stage
        </label>
        <div className="flex items-center gap-2">
          <select
            id={`move-${lead.id}`}
            className="select py-1.5 text-xs"
            value={lead.stageId}
            disabled={move.isPending}
            onChange={(event) => {
              if (event.target.value !== lead.stageId) {
                move.mutate({ stageId: event.target.value });
              }
            }}
          >
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
          {move.isPending ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden="true" />
          ) : null}
        </div>
        {move.isError ? (
          <p role="alert" className="mt-1.5 text-[0.7rem] text-danger">
            {move.error instanceof ApiError ? move.error.message : 'Could not move this lead.'}
          </p>
        ) : null}
      </div>
    </article>
  );
}
