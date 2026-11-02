// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import {
  FOLLOW_UP_CHANNEL_LABELS,
  FOLLOW_UP_CHANNELS,
  PERMISSIONS,
  type FollowUpChannel,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { useFollowUps } from '@/lib/follow-ups';
import { formatDateTime } from '@/lib/lead-format';
import { usePermissions } from '@/lib/session';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

export default function FollowUpsPage() {
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);
  const [channel, setChannel] = useState<FollowUpChannel | ''>('');
  const [page, setPage] = useState(1);
  const followUps = useFollowUps({ channel, page, pageSize: PAGE_SIZE }, canView);

  if (!canView) return <StateDenied />;

  const items = followUps.data?.items ?? [];
  const total = followUps.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const sentCount = items.filter((item) => item.status === 'sent').length;
  const failedCount = items.length - sentCount;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Every message sent from the CRM, newest first. Delivery status comes from the mail provider; nothing is marked sent unless it was accepted."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted">
              Channel
              <select
                value={channel}
                onChange={(event) => {
                  setChannel(event.target.value as FollowUpChannel | '');
                  setPage(1);
                }}
                className="select mt-1 block w-40"
              >
                <option value="">All channels</option>
                {FOLLOW_UP_CHANNELS.map((item) => (
                  <option key={item} value={item}>
                    {FOLLOW_UP_CHANNEL_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void followUps.refetch()}
              className="btn-secondary btn-sm"
              disabled={followUps.isFetching}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', followUps.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        }
      />

      {followUps.isPending ? (
        <StateLoading />
      ) : followUps.isError ? (
        <StateError error={followUps.error} onRetry={() => void followUps.refetch()} />
      ) : items.length === 0 ? (
        <StateEmpty
          title="No follow-up messages yet"
          body="Open a lead and send an email from the follow-up panel. Messages you send appear here with their delivery result."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Metric
              label="Messages on this page"
              value={String(items.length)}
              hint="Newest first"
            />
            <Metric label="Delivered" value={String(sentCount)} hint="Accepted by the provider" />
            <Metric label="Failed" value={String(failedCount)} hint="The provider rejected these" />
          </div>

          <Panel
            title="Outbox"
            description="Messages cannot be edited or deleted from this screen; retention removes old rows automatically."
          >
            <ul className="space-y-3">
              {items.map((item) => (
                <li key={item.id} className="rounded-xl border border-line px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium text-ink">
                      <Link href={`/app/leads/${item.leadId}`} className="link-quiet">
                        {item.leadName}
                      </Link>
                      <span className="ml-2 text-xs font-normal text-muted">
                        {FOLLOW_UP_CHANNEL_LABELS[item.channel]}
                        {item.subject ? ` · ${item.subject}` : ''}
                      </span>
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs">
                      {item.status === 'sent' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                      )}
                      <span className={item.status === 'sent' ? 'text-muted' : 'text-danger'}>
                        {item.status === 'sent' ? 'Delivered' : 'Failed'}
                      </span>
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 whitespace-pre-wrap text-sm leading-relaxed text-ink/80">
                    {item.body}
                  </p>
                  <p className="mt-1.5 text-xs text-muted">
                    {item.recipient} · {formatDateTime(item.sentAt ?? item.createdAt)}
                    {item.sentByName ? ` · ${item.sentByName}` : ''}
                    {item.errorCode ? ` · ${item.errorCode}` : ''}
                  </p>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4 text-xs text-muted">
              <span>
                Page {page} of {pageCount} · {total} message{total === 1 ? '' : 's'}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </Panel>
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
