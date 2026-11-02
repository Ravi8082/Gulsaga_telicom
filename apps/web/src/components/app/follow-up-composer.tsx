// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useState } from 'react';
import { CheckCircle2, Loader2, Send, XCircle } from 'lucide-react';
import {
  FOLLOW_UP_CHANNEL_LABELS,
  FOLLOW_UP_CHANNELS,
  PERMISSIONS,
  type FollowUpChannel,
  type LeadDetail,
} from '@vaani/shared';
import { Panel } from '@/components/app/panel';
import { StateLoading } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/lead-format';
import { useLeadFollowUps, useSendFollowUp } from '@/lib/follow-ups';
import { usePermissions } from '@/lib/session';

/** Email is the only connected channel; the API rejects the others until a provider is set up. */
const CONNECTED_CHANNELS: FollowUpChannel[] = ['email'];

export function FollowUpComposer({ lead }: { lead: LeadDetail }) {
  const permissions = usePermissions();
  const canSend = permissions.has(PERMISSIONS.FOLLOW_UPS_SEND);
  const history = useLeadFollowUps(lead.id);
  const send = useSendFollowUp(lead.id);
  const [channel, setChannel] = useState<FollowUpChannel>('email');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const archived = lead.status === 'archived';
  const unavailable = !canSend || archived || !lead.email;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSent(null);
    try {
      const message = await send.mutateAsync({
        channel,
        subject: subject.trim() || undefined,
        body: body.trim(),
      });
      setSubject('');
      setBody('');
      setSent(
        message.status === 'sent'
          ? `Message sent to ${message.recipient}.`
          : `The provider rejected this message (${message.errorCode ?? 'unknown error'}).`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The message could not be sent. Try again.',
      );
    }
  }

  const messages = history.data?.items ?? [];

  return (
    <Panel
      title="Send a follow-up"
      description="Email goes to the address stored on this lead. WhatsApp and SMS stay off until a provider is connected."
    >
      {archived ? (
        <p className="text-sm text-muted">Restore the lead to send follow-ups.</p>
      ) : !lead.email ? (
        <p className="text-sm text-muted">
          Add an email address to this lead before sending an email.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="follow-up-channel" className="field-label">
                Channel
              </label>
              <select
                id="follow-up-channel"
                className="select"
                value={channel}
                disabled={!canSend || send.isPending}
                onChange={(event) => setChannel(event.target.value as FollowUpChannel)}
              >
                {FOLLOW_UP_CHANNELS.map((item) => (
                  <option key={item} value={item} disabled={!CONNECTED_CHANNELS.includes(item)}>
                    {FOLLOW_UP_CHANNEL_LABELS[item]}
                    {CONNECTED_CHANNELS.includes(item) ? '' : ' (not connected)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="follow-up-subject" className="field-label">
                Subject
              </label>
              <input
                id="follow-up-subject"
                className="input"
                value={subject}
                maxLength={160}
                required={channel === 'email'}
                disabled={unavailable || send.isPending}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Your site visit on Saturday"
              />
            </div>
          </div>

          <div>
            <label htmlFor="follow-up-body" className="field-label">
              Message
            </label>
            <textarea
              id="follow-up-body"
              className="textarea"
              rows={5}
              value={body}
              maxLength={2000}
              required
              disabled={unavailable || send.isPending}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Hello Ananya, confirming the 3BHK visit at 11 am. Do let us know if the time still works."
            />
            <p className="field-hint">{body.length}/2000 characters.</p>
          </div>

          <p className="text-xs leading-relaxed text-muted">
            Sending to {lead.email} · From this workspace’s configured mailbox. The message and its
            delivery result are kept on the lead timeline.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={unavailable || send.isPending || body.trim().length === 0}
            >
              {send.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Send email
            </button>
            {!canSend ? (
              <p className="text-xs text-muted">
                Your role can read this lead but cannot send messages.
              </p>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          {sent ? (
            <p role="status" className="inline-flex items-center gap-1.5 text-sm text-ink/85">
              <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              {sent}
            </p>
          ) : null}
        </form>
      )}

      <div className="hairline mt-6 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
          Sent to this lead
        </h3>
        {history.isPending ? (
          <StateLoading />
        ) : messages.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No follow-up messages yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {messages.map((message) => (
              <li key={message.id} className="rounded-xl border border-line px-3 py-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-ink">
                    {FOLLOW_UP_CHANNEL_LABELS[message.channel]}
                    {message.subject ? ` · ${message.subject}` : ''}
                  </p>
                  <span className="inline-flex items-center gap-1 text-xs">
                    {message.status === 'sent' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                    )}
                    <span className={message.status === 'sent' ? 'text-muted' : 'text-danger'}>
                      {message.status === 'sent' ? 'Sent' : 'Failed'}
                    </span>
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-ink/80">
                  {message.body}
                </p>
                <p className="mt-1.5 text-xs text-muted">
                  {message.recipient} · {formatDateTime(message.sentAt ?? message.createdAt)}
                  {message.sentByName ? ` · ${message.sentByName}` : ''}
                  {message.errorCode ? ` · ${message.errorCode}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
