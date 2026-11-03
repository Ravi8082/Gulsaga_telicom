// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent } from 'react';
import { Check, Copy, Loader2, Plus, RotateCw, Send, Trash2, Webhook } from 'lucide-react';
import {
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_OUTBOX_STATUSES,
  WEBHOOK_OUTBOX_STATUS_LABELS,
  type WebhookEndpointRow,
  type WebhookEventType,
  type WebhookOutboxList,
  type WebhookOutboxRow,
  type WebhookOutboxStatus,
} from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/lead-format';
import {
  useCreateWebhook,
  useDeleteWebhook,
  useReplayWebhook,
  useRotateWebhookSecret,
  useWebhookOutbox,
  useWebhooks,
} from '@/lib/webhooks';
import { cn } from '@/lib/utils';

const EVENT_LABELS: Record<WebhookEventType, string> = {
  'lead.created': 'Lead created',
  'lead.assigned': 'Lead assigned',
  'lead.stage_changed': 'Lead stage changed',
};

const STATUS_TONES: Record<WebhookOutboxStatus, string> = {
  pending: 'text-muted',
  delivering: 'text-accent-strong',
  retrying: 'text-warm',
  delivered: 'text-accent-strong',
  dead: 'text-danger',
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

type IssuedSecret = { url: string; secret: string; rotated: boolean };

export function WebhooksPanel() {
  const endpoints = useWebhooks();
  const create = useCreateWebhook();
  const rotate = useRotateWebhookSecret();
  const remove = useDeleteWebhook();

  const [formOpen, setFormOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEventType[]>(['lead.created']);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedSecret | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState<string | null>(null);

  function toggleEvent(event: WebhookEventType) {
    setEvents((current) =>
      current.includes(event) ? current.filter((item) => item !== event) : [...current, event],
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (events.length === 0) {
      setError('Choose at least one event.');
      return;
    }
    try {
      const result = await create.mutateAsync({ url: url.trim(), eventTypes: events });
      setIssued({ url: result.url, secret: result.secret, rotated: false });
      setCopied(false);
      setFormOpen(false);
      setUrl('');
      setEvents(['lead.created']);
    } catch (caught) {
      setError(messageOf(caught, 'The webhook could not be created.'));
    }
  }

  async function rotateSecret(endpoint: WebhookEndpointRow) {
    setError(null);
    try {
      const result = await rotate.mutateAsync(endpoint.id);
      setIssued({ url: result.url, secret: result.secret, rotated: true });
      setCopied(false);
      setConfirmRotate(null);
    } catch (caught) {
      setConfirmRotate(null);
      setError(messageOf(caught, 'The secret could not be rotated.'));
    }
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setError('Copy the secret by selecting the text — the clipboard is not available here.');
    }
  }

  return (
    <Panel
      title="Outbound webhooks"
      description="Signed POSTs to your own systems when leads change. Every attempt is recorded, retried with backoff and dead-lettered rather than lost."
      actions={
        formOpen ? null : (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setError(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New webhook
          </button>
        )
      }
    >
      {issued ? (
        <div
          role="status"
          className="mb-5 rounded-xl border border-accent/30 bg-accent/5 p-4 text-sm leading-relaxed"
        >
          <p className="font-medium text-ink">
            {issued.rotated ? 'New signing secret for' : 'Copy the signing secret for'} {issued.url}
          </p>
          <p className="mt-1 text-muted">
            This is the only time it is shown. Put it in the receiver’s secret store and verify each
            request with <code className="font-mono text-xs">x-vaani-signature</code>. Events queued
            but not yet sent will be signed with this secret too.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink">
              {issued.secret}
            </code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void copySecret(issued.secret)}
            >
              {copied ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setIssued(null)}>
              Done
            </button>
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <form onSubmit={submit} className="mb-5 space-y-4 rounded-xl border border-line p-4">
          <div>
            <label htmlFor="webhook-url" className="field-label">
              Endpoint URL
            </label>
            <input
              id="webhook-url"
              className="input"
              type="url"
              value={url}
              required
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://hooks.example.com/vaani"
            />
            <p className="field-hint">
              Public https only; IP addresses and internal hostnames are refused.
            </p>
          </div>

          <fieldset>
            <legend className="field-label">Send these events</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {WEBHOOK_EVENT_TYPES.map((event) => (
                <label
                  key={event}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition',
                    events.includes(event)
                      ? 'border-accent/50 bg-accent/5'
                      : 'border-line hover:bg-ink/5',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--accent)]"
                    checked={events.includes(event)}
                    onChange={() => toggleEvent(event)}
                  />
                  <span className="font-medium text-ink">{EVENT_LABELS[event]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={create.isPending}>
              {create.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Webhook className="h-4 w-4" aria-hidden="true" />
              )}
              Add webhook
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setFormOpen(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {endpoints.isPending ? (
        <StateLoading />
      ) : endpoints.isError ? (
        <StateError error={endpoints.error} onRetry={() => void endpoints.refetch()} />
      ) : endpoints.data.length === 0 ? (
        <StateEmpty
          title="No webhooks yet"
          body="Add one when an external system should hear about lead changes."
        />
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <caption className="sr-only">Outbound webhook endpoints</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th scope="col" className="px-2 py-2 font-semibold">
                  Endpoint
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Events
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Last success
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Failures
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {endpoints.data.map((endpoint) => {
                const rotating = rotate.isPending && rotate.variables === endpoint.id;
                const deleting = remove.isPending && remove.variables === endpoint.id;
                return (
                  <tr key={endpoint.id}>
                    <td className="max-w-[18rem] px-2 py-3">
                      <p className="break-all font-medium text-ink">{endpoint.url}</p>
                      <p className="text-xs text-muted">
                        Added {formatDateTime(endpoint.createdAt)}
                      </p>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex max-w-[14rem] flex-wrap gap-1">
                        {endpoint.eventTypes.map((event) => (
                          <span
                            key={event}
                            className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted"
                          >
                            {EVENT_LABELS[event] ?? event}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-muted">
                      {endpoint.lastSuccessAt ? formatDateTime(endpoint.lastSuccessAt) : 'Never'}
                      {endpoint.lastFailureAt ? (
                        <span className="block text-xs text-danger">
                          Last failure {formatDateTime(endpoint.lastFailureAt)}
                        </span>
                      ) : null}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-3 font-medium',
                        endpoint.failureCount > 0 ? 'text-danger' : 'text-muted',
                      )}
                    >
                      {endpoint.failureCount}
                    </td>
                    <td className="px-2 py-3 text-right">
                      {confirmRotate === endpoint.id ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            className="btn btn-ghost text-danger"
                            disabled={rotating}
                            onClick={() => void rotateSecret(endpoint)}
                          >
                            {rotating ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : null}
                            Rotate now
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setConfirmRotate(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : confirmDelete === endpoint.id ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            className="btn btn-ghost text-danger"
                            disabled={deleting}
                            onClick={() => {
                              setError(null);
                              remove.mutate(endpoint.id, {
                                onSuccess: () => setConfirmDelete(null),
                                onError: (caught) => {
                                  setConfirmDelete(null);
                                  setError(messageOf(caught, 'The webhook could not be removed.'));
                                },
                              });
                            }}
                          >
                            {deleting ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            )}
                            Delete now
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setConfirmDelete(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-ghost"
                            title="Replace the signing secret"
                            onClick={() => {
                              setError(null);
                              setConfirmDelete(null);
                              setConfirmRotate(endpoint.id);
                            }}
                          >
                            <RotateCw className="h-4 w-4" aria-hidden="true" />
                            Rotate
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost text-danger"
                            title="Remove this webhook"
                            onClick={() => {
                              setError(null);
                              setConfirmRotate(null);
                              setConfirmDelete(endpoint.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Delete
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {error && !formOpen ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}

function attemptsLabel(item: WebhookOutboxRow): string {
  return item.attempts === 1 ? '1 attempt' : `${item.attempts} attempts`;
}

export function WebhookOutboxPanel() {
  const outbox = useWebhookOutbox();
  const replay = useReplayWebhook();
  const [error, setError] = useState<string | null>(null);

  return (
    <Panel
      title="Delivery queue"
      description="What the API has queued and what a receiver has not accepted yet. The queue lives in Postgres, so a restart does not lose it."
    >
      {outbox.isPending ? (
        <StateLoading />
      ) : outbox.isError ? (
        <StateError error={outbox.error} onRetry={() => void outbox.refetch()} />
      ) : (
        <OutboxBody
          list={outbox.data}
          replaying={replay.isPending ? replay.variables : null}
          onReplay={(item) => {
            setError(null);
            replay.mutate(item.id, {
              onError: (caught) =>
                setError(messageOf(caught, 'The event could not be queued again.')),
            });
          }}
          error={error}
        />
      )}
    </Panel>
  );
}

function OutboxBody({
  list,
  replaying,
  onReplay,
  error,
}: {
  list: WebhookOutboxList;
  replaying: string | null;
  onReplay: (item: WebhookOutboxRow) => void;
  error: string | null;
}) {
  const counts = Object.fromEntries(
    WEBHOOK_OUTBOX_STATUSES.map((status) => [status, list.counts[status] ?? 0]),
  ) as Record<WebhookOutboxStatus, number>;
  const queued = list.items.filter((item) => item.status !== 'delivered');

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {WEBHOOK_OUTBOX_STATUSES.filter((status) => counts[status] > 0).map((status) => (
          <span key={status} className={cn('chip', STATUS_TONES[status])}>
            {counts[status]} {WEBHOOK_OUTBOX_STATUS_LABELS[status].toLowerCase()}
          </span>
        ))}
        {queued.length === 0 ? <span className="chip">Nothing waiting</span> : null}
      </div>

      {queued.length === 0 ? (
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Every event the queue has taken has reached its receiver. The API drains this on a timer;
          with <code className="font-mono text-xs">WEBHOOK_AUTO_DRAIN=false</code> run{' '}
          <code className="font-mono text-xs">npm run webhooks:drain</code> from the host.
        </p>
      ) : (
        <div className="mt-4 -mx-2 overflow-x-auto">
          <table className="w-full min-w-[50rem] text-sm">
            <caption className="sr-only">Queued webhook deliveries</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th scope="col" className="px-2 py-2 font-semibold">
                  Event
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Endpoint
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  State
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Last result
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Next attempt
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {queued.map((item) => (
                <tr key={item.id}>
                  <td className="px-2 py-3">
                    <p className="font-medium text-ink">
                      {EVENT_LABELS[item.eventType as WebhookEventType] ?? item.eventType}
                    </p>
                    <p className="text-xs text-muted">Queued {formatDateTime(item.createdAt)}</p>
                  </td>
                  <td className="max-w-[14rem] px-2 py-3">
                    <p className="break-all text-muted">{item.url}</p>
                  </td>
                  <td className={cn('px-2 py-3 font-medium', STATUS_TONES[item.status])}>
                    {WEBHOOK_OUTBOX_STATUS_LABELS[item.status]}
                    <span className="block text-xs font-normal text-muted">
                      {attemptsLabel(item)}
                    </span>
                  </td>
                  <td className="max-w-[15rem] px-2 py-3">
                    <p className="break-words text-muted">{item.lastError ?? '—'}</p>
                  </td>
                  <td className="px-2 py-3 text-muted">
                    {item.status === 'dead' ? 'Not retried' : formatDateTime(item.nextAttemptAt)}
                  </td>
                  <td className="px-2 py-3 text-right">
                    {item.status === 'dead' || item.status === 'retrying' ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={replaying === item.id}
                        onClick={() => onReplay(item)}
                      >
                        {replaying === item.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="h-4 w-4" aria-hidden="true" />
                        )}
                        {item.status === 'dead' ? 'Resend' : 'Retry now'}
                      </button>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </>
  );
}
