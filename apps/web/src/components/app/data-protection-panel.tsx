// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState } from 'react';
import { Check, Download, Eraser, Loader2, ShieldAlert, X } from 'lucide-react';
import {
  ERASURE_REQUEST_STATUS_LABELS,
  MAX_ERASURE_REASON_LENGTH,
  type ErasureRemovalCounts,
  type ErasureRequestRow,
  type ErasureResult,
} from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import {
  downloadOrganizationData,
  useApproveErasure,
  useErasureRequests,
  useRejectErasure,
} from '@/lib/data-protection';
import { formatDateTime } from '@/lib/lead-format';
import { cn } from '@/lib/utils';

function ExportCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      await downloadOrganizationData();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The export could not be prepared.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <p className="text-sm font-medium text-ink">Export everything</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            One JSON file with leads, activity, calls, recordings metadata, tasks, messages,
            campaigns, members, audit history and settings. Passwords, API key secrets, webhook
            signing secrets and recording file paths are never included. The download is written to
            the audit log.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => void download()}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          {busy ? 'Preparing…' : 'Download JSON'}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RemovalSummary({ removed }: { removed: ErasureRemovalCounts }) {
  const parts = [
    `${removed.activities} activities`,
    `${removed.calls} calls`,
    `${removed.recordings} recordings`,
    `${removed.followUps} messages`,
    `${removed.tasks} tasks`,
    `${removed.formSubmissions} form submissions`,
  ].filter((part) => !part.startsWith('0 '));
  return <p className="mt-1 text-xs text-muted">Removed: {parts.join(' · ') || 'nothing left'}</p>;
}

function RequestRow({
  request,
  approving,
  rejecting,
  onApprove,
  onReject,
}: {
  request: ErasureRequestRow;
  approving: boolean;
  rejecting: boolean;
  onApprove: () => void;
  onReject: (note: string) => void;
}) {
  const [confirming, setConfirming] = useState<'none' | 'approve' | 'reject'>('none');
  const [note, setNote] = useState('');
  const busy = approving || rejecting;

  return (
    <li className="space-y-2 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">
            {request.leadName ?? 'A lead that has been erased'}
          </p>
          <p className="mt-1 text-xs text-muted">
            {request.status === 'pending'
              ? 'Waiting for a decision'
              : ERASURE_REQUEST_STATUS_LABELS[request.status]}{' '}
            · raised {formatDateTime(request.createdAt)}
            {request.requestedByName ? ` by ${request.requestedByName}` : ''}
            {request.decidedByName ? ` · decided by ${request.decidedByName}` : ''}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink/85">{request.reason}</p>
          {request.decisionNote ? (
            <p className="mt-1 text-xs text-muted">Decision note: {request.decisionNote}</p>
          ) : null}
        </div>
        <span
          className={cn(
            'chip shrink-0',
            request.status === 'pending'
              ? 'border-accent/40 text-accent-strong'
              : request.status === 'completed'
                ? 'border-line text-muted'
                : 'border-line text-muted',
          )}
        >
          {ERASURE_REQUEST_STATUS_LABELS[request.status]}
        </span>
      </div>

      {request.status !== 'pending' ? null : confirming === 'none' ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost text-danger"
            disabled={busy}
            onClick={() => setConfirming('approve')}
          >
            <Eraser className="h-4 w-4" aria-hidden="true" />
            Erase data
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => setConfirming('reject')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            Reject
          </button>
        </div>
      ) : confirming === 'approve' ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 p-3">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-ink">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <span>
              This permanently deletes the lead, its calls, recordings, messages, transcripts and
              tasks. It cannot be undone and the audit log keeps only the counts. Webhook deliveries
              already sent to your own receivers stay on record, but their content is replaced with
              a redaction marker.
            </span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onApprove}>
              {approving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              Erase now
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setConfirming('none')}
            >
              Keep the lead
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onReject(note.trim());
          }}
          className="space-y-2 rounded-xl border border-line p-3"
        >
          <label htmlFor={`erasure-note-${request.id}`} className="field-label">
            Why is this request refused?
          </label>
          <textarea
            id={`erasure-note-${request.id}`}
            className="input min-h-20"
            rows={2}
            maxLength={MAX_ERASURE_REASON_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="For example: the lead is under an active contract we must service."
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {rejecting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Record refusal
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setConfirming('none');
                setNote('');
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

export function DataProtectionPanel({ canDecide }: { canDecide: boolean }) {
  const requests = useErasureRequests(canDecide);
  const approve = useApproveErasure();
  const reject = useRejectErasure();
  const [error, setError] = useState<string | null>(null);
  const [erased, setErased] = useState<ErasureResult | null>(null);

  async function decide(requestId: string, kind: 'approve' | 'reject', note?: string) {
    setError(null);
    setErased(null);
    try {
      if (kind === 'approve') {
        const result = await approve.mutateAsync(requestId);
        setErased(result);
        return;
      }
      await reject.mutateAsync({ requestId, note });
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'That decision could not be recorded.',
      );
    }
  }

  return (
    <Panel
      title="Data protection"
      description="Answer a customer’s right-to-erasure request and take a portable copy of the workspace."
    >
      <div className="space-y-5">
        <ExportCard />

        {canDecide ? (
          requests.isPending ? (
            <StateLoading />
          ) : requests.isError ? (
            <StateError error={requests.error} onRetry={() => void requests.refetch()} />
          ) : requests.data.length === 0 ? (
            <StateEmpty
              title="No erasure requests"
              body="Anyone who can see a lead can ask for its data to be erased; the request lands here."
            />
          ) : (
            <>
              <ol className="space-y-3">
                {requests.data.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    approving={approve.isPending && approve.variables === request.id}
                    rejecting={reject.isPending && reject.variables?.requestId === request.id}
                    onApprove={() => void decide(request.id, 'approve')}
                    onReject={(note) => void decide(request.id, 'reject', note)}
                  />
                ))}
              </ol>
              <p className="text-xs leading-relaxed text-muted">
                Erasing deletes the rows; the request itself stays so you can prove what was done
                and when.
              </p>
            </>
          )
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            Your role can export the workspace. Deciding erasure requests needs the Delete
            organization data permission, which owners hold today.
          </p>
        )}

        {erased ? (
          <div role="status" className="rounded-xl border border-accent/30 bg-accent/5 p-4">
            <p className="text-sm font-medium text-ink">Erasure completed</p>
            <RemovalSummary removed={erased.removed} />
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}
