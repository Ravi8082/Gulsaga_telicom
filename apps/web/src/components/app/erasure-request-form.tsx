// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent } from 'react';
import { Eraser, Loader2, ShieldCheck } from 'lucide-react';
import { MAX_ERASURE_REASON_LENGTH, type LeadDetail } from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { ApiError } from '@/lib/api';
import { useRequestErasure } from '@/lib/data-protection';

/**
 * Anyone who can see the lead can ask for its data to be erased. The decision and
 * the deletion itself belong to an owner, so this only queues the request.
 */
export function ErasureRequestForm({ lead }: { lead: LeadDetail }) {
  const request = useRequestErasure();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentFor, setSentFor] = useState<string | null>(null);

  const trimmed = reason.trim();
  const valid = trimmed.length >= 5;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setError('Say why the data should be erased, in at least a few words.');
      return;
    }
    setError(null);
    request.mutate(
      { leadId: lead.id, reason: trimmed },
      {
        onSuccess: () => {
          setOpen(false);
          setReason('');
          setSentFor(lead.id);
        },
        onError: (caught) => {
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'The request could not be recorded. Try again.',
          );
        },
      },
    );
  }

  if (sentFor === lead.id) {
    return (
      <Panel title="Right to erasure">
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-accent/30 bg-accent/5 p-4 text-sm leading-relaxed text-ink"
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
          <span>
            Requested. An owner will decide in Settings → Data protection. Nothing has been deleted
            yet.
          </span>
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="Right to erasure"
      description="When a customer asks to be forgotten, queue the request for an owner to approve."
    >
      {open ? (
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor={`erasure-reason-${lead.id}`} className="field-label">
            Why should this lead’s data be erased?
          </label>
          <textarea
            id={`erasure-reason-${lead.id}`}
            className="input min-h-24"
            rows={3}
            maxLength={MAX_ERASURE_REASON_LENGTH}
            value={reason}
            autoFocus
            onChange={(event) => setReason(event.target.value)}
            placeholder="For example: the customer withdrew consent by phone on 12 August."
          />
          <p className="field-hint">
            Erasing removes this lead, its calls, recordings, messages and tasks for good.
          </p>

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={request.isPending}>
              {request.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Eraser className="h-4 w-4" aria-hidden="true" />
              )}
              Send request
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={request.isPending}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="btn btn-secondary w-full justify-start sm:w-auto"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          <Eraser className="h-4 w-4" aria-hidden="true" />
          Request erasure of this lead
        </button>
      )}
    </Panel>
  );
}
