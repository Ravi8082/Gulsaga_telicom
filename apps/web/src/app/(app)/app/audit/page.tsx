// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PERMISSIONS } from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { useAudit } from '@/lib/org';
import { usePermissions } from '@/lib/session';

const PAGE_SIZE = 25;

export default function AuditPage() {
  const permissions = usePermissions();
  const canView = permissions.has(PERMISSIONS.AUDIT_VIEW);
  const [page, setPage] = useState(1);
  const audit = useAudit(page, canView);

  if (!canView) return <StateDenied />;

  const rows = audit.data?.items ?? [];
  const total = audit.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit log"
        description="Who did what in this workspace, in the order it happened. Entries are append-only and scoped to your organization by row-level security."
        actions={
          total > 0 ? (
            <span className="chip">
              {total.toLocaleString('en-IN')}
              <span className="normal-case tracking-normal">events</span>
            </span>
          ) : null
        }
      />

      <Panel
        title="Recent events"
        description={
          audit.data
            ? `Page ${audit.data.page} of ${lastPage} · ${PAGE_SIZE} events per page.`
            : undefined
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || audit.isPending}
              className="btn-secondary btn-sm px-2"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(lastPage, current + 1))}
              disabled={page >= lastPage || audit.isPending}
              className="btn-secondary btn-sm px-2"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        }
      >
        {audit.isPending ? (
          <StateLoading />
        ) : audit.isError ? (
          <StateError error={audit.error} onRetry={() => void audit.refetch()} />
        ) : rows.length === 0 ? (
          <StateEmpty
            title="Nothing recorded yet"
            body="Sign-ins, invitations, role changes, settings and onboarding steps all land here."
          />
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {rows.map((row) => (
              <li key={row.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                <div className="text-xs text-muted">
                  <time dateTime={row.createdAt}>
                    {new Date(row.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                  <p className="mt-0.5 break-all font-mono text-[0.68rem]">{row.action}</p>
                </div>
                <div>
                  <p className="text-sm text-ink">{row.summary}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {row.actorName ?? 'System'}
                    {row.actorEmail ? ` · ${row.actorEmail}` : ''} · {row.entityType}
                    {row.entityId ? ` · ${shorten(row.entityId)}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel title="What this log does not do">
        <ul className="space-y-2 text-sm leading-relaxed text-muted">
          <li>
            · It records organization events, not every read — data access logging ships with leads
            in Phase 2.
          </li>
          <li>
            · It is not exportable yet; CSV export of the audit trail is a Scale-plan item in Phase
            7.
          </li>
          <li>
            · It keeps no customer phone numbers or message bodies — summaries only, by design.
          </li>
          <li>
            · Retention for this log follows the policy on the settings screen, which you can
            shorten.
          </li>
        </ul>
      </Panel>
    </div>
  );
}

function shorten(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
