// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Loader2, Plus } from 'lucide-react';
import {
  API_KEY_SCOPES,
  API_KEY_SCOPE_LABELS,
  MAX_API_KEY_NAME_LENGTH,
  type ApiKeyRow,
  type ApiKeyScope,
  type CreatedApiKey,
} from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { StateEmpty, StateError, StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from '@/lib/api-keys';
import { formatDateTime } from '@/lib/lead-format';
import { cn } from '@/lib/utils';

const EXPIRY_CHOICES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: '180 days' },
  { days: 365, label: '1 year' },
];

function keyState(key: ApiKeyRow): { label: string; tone: string } {
  if (key.revokedAt) return { label: 'Revoked', tone: 'text-danger' };
  if (new Date(key.expiresAt).getTime() <= Date.now()) {
    return { label: 'Expired', tone: 'text-danger' };
  }
  return { label: 'Active', tone: 'text-accent-strong' };
}

export function ApiKeysPanel() {
  const keys = useApiKeys();
  const create = useCreateApiKey();
  const revoke = useRevokeApiKey();

  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['leads:read']);
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function toggleScope(scope: ApiKeyScope) {
    setScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (scopes.length === 0) {
      setError('Choose at least one scope.');
      return;
    }
    try {
      const result = await create.mutateAsync({
        name: name.trim(),
        scopes,
        expiresInDays,
      });
      setCreated(result);
      setCopied(false);
      setFormOpen(false);
      setName('');
      setScopes(['leads:read']);
      setExpiresInDays(90);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The key could not be created.');
    }
  }

  async function copyToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setError('Copy the key by selecting the text — the clipboard is not available here.');
    }
  }

  return (
    <Panel
      title="API keys"
      description="Server-to-server keys for your own integrations. Each key carries only the scopes you tick, and the full key is shown once."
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
            New key
          </button>
        )
      }
    >
      {created ? (
        <div
          role="status"
          className="mb-5 rounded-xl border border-accent/30 bg-accent/5 p-4 text-sm leading-relaxed"
        >
          <p className="font-medium text-ink">Copy “{created.key.name}” now</p>
          <p className="mt-1 text-muted">
            This is the only time the full key is shown. Store it in your integration’s secret
            manager, not in code or chat.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink">
              {created.token}
            </code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void copyToken(created.token)}
            >
              {copied ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreated(null)}>
              Done
            </button>
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <form onSubmit={submit} className="mb-5 space-y-4 rounded-xl border border-line p-4">
          <div>
            <label htmlFor="api-key-name" className="field-label">
              Key name
            </label>
            <input
              id="api-key-name"
              className="input"
              value={name}
              maxLength={MAX_API_KEY_NAME_LENGTH}
              required
              onChange={(event) => setName(event.target.value)}
              placeholder="Website form → CRM"
            />
            <p className="field-hint">Name it after the system that will use it.</p>
          </div>

          <fieldset>
            <legend className="field-label">Scopes</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {API_KEY_SCOPES.map((scope) => (
                <label
                  key={scope}
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-sm transition',
                    scopes.includes(scope)
                      ? 'border-accent/50 bg-accent/5'
                      : 'border-line hover:bg-ink/5',
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                    checked={scopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">
                      {API_KEY_SCOPE_LABELS[scope].label}
                    </span>
                    <span className="block text-xs leading-relaxed text-muted">
                      {API_KEY_SCOPE_LABELS[scope].description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor="api-key-expiry" className="field-label">
              Expires in
            </label>
            <select
              id="api-key-expiry"
              className="select max-w-xs"
              value={expiresInDays}
              onChange={(event) => setExpiresInDays(Number(event.target.value))}
            >
              {EXPIRY_CHOICES.map((choice) => (
                <option key={choice.days} value={choice.days}>
                  {choice.label}
                </option>
              ))}
            </select>
            <p className="field-hint">
              Keys stop working automatically. Rotate by creating a new one and revoking the old.
            </p>
          </div>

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
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              )}
              Create key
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

      {keys.isPending ? (
        <StateLoading />
      ) : keys.isError ? (
        <StateError error={keys.error} onRetry={() => void keys.refetch()} />
      ) : keys.data.length === 0 ? (
        <StateEmpty
          title="No keys yet"
          body="Create one when an external system needs to read or write this workspace."
        />
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <caption className="sr-only">API keys for this workspace</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th scope="col" className="px-2 py-2 font-semibold">
                  Key
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Scopes
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Last used
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Expires
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Status
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {keys.data.map((key) => {
                const state = keyState(key);
                const revoking = revoke.isPending && revoke.variables === key.id;
                return (
                  <tr key={key.id}>
                    <td className="px-2 py-3">
                      <p className="font-medium text-ink">{key.name}</p>
                      <p className="font-mono text-xs text-muted">{key.prefix}…</p>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex max-w-[15rem] flex-wrap gap-1">
                        {key.scopes.map((scope) => (
                          <span
                            key={scope}
                            className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted"
                          >
                            {scope}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-muted">
                      {key.lastUsedAt ? formatDateTime(key.lastUsedAt) : 'Never'}
                    </td>
                    <td className="px-2 py-3 text-muted">{formatDateTime(key.expiresAt)}</td>
                    <td className={cn('px-2 py-3 font-medium', state.tone)}>{state.label}</td>
                    <td className="px-2 py-3 text-right">
                      {key.revokedAt ? (
                        <span className="text-xs text-muted">—</span>
                      ) : confirmId === key.id ? (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            className="btn btn-ghost text-danger"
                            disabled={revoking}
                            onClick={() => {
                              setError(null);
                              revoke.mutate(key.id, {
                                onSuccess: () => setConfirmId(null),
                                onError: (caught) => {
                                  setConfirmId(null);
                                  setError(
                                    caught instanceof ApiError
                                      ? caught.message
                                      : 'The key could not be revoked.',
                                  );
                                },
                              });
                            }}
                          >
                            {revoking ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : null}
                            Revoke now
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setConfirmId(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setError(null);
                            setConfirmId(key.id);
                          }}
                        >
                          Revoke
                        </button>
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
