// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useId, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import {
  BUSINESS_TYPE_KEYS,
  BUSINESS_TYPE_LABELS,
  TEAM_SIZE_KEYS,
  TEAM_SIZE_LABELS,
} from '@vaani/shared';
import { ApiError, publicPost } from '@/lib/api';
import { readCheckbox, readField } from '@/lib/form-values';

type Variant = 'demo' | 'contact';

interface SubmitResponse {
  id: string;
  message: string;
}

const TOPICS = [
  { value: 'sales', label: 'Sales and plans' },
  { value: 'support', label: 'Help with my account' },
  { value: 'privacy', label: 'Privacy or data request' },
  { value: 'security', label: 'Security disclosure' },
  { value: 'other', label: 'Something else' },
] as const;

export function LeadForm({ variant }: { variant: Variant }) {
  const uid = useId();
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = (key: string) => readField(form, `${uid}-${key}`);
    const consent = readCheckbox(form, `${uid}-consent`);

    const payload =
      variant === 'demo'
        ? {
            fullName: field('name'),
            workEmail: field('email'),
            phone: field('phone'),
            company: field('company'),
            teamSize: field('size'),
            interest: field('interest'),
            message: field('message'),
            consent,
            website: field('website'),
          }
        : {
            fullName: field('name'),
            email: field('email'),
            topic: field('topic'),
            message: field('message'),
            consent,
            website: field('website'),
          };

    setStatus('submitting');
    setMessage('');
    setFieldErrors({});

    try {
      const result = await publicPost<SubmitResponse>(
        variant === 'demo' ? '/public/demo-requests' : '/public/contact-messages',
        payload,
      );
      setStatus('success');
      setMessage(result.message);
      form.reset();
    } catch (error) {
      setStatus('error');
      if (error instanceof ApiError) {
        setMessage(error.message);
        setFieldErrors(error.details ?? {});
      } else {
        setMessage('Something went wrong. Try again.');
      }
    }
  }

  if (status === 'success') {
    return (
      <div role="status" className="card-surface flex flex-col items-start gap-3 p-8">
        <CheckCircle2 className="h-8 w-8 text-accent" aria-hidden="true" />
        <h2 className="font-display text-2xl">Received.</h2>
        <p className="text-sm leading-relaxed text-muted">{message}</p>
        <p className="text-xs leading-relaxed text-muted">
          No marketing list, no automated drip. A person from the team replies.
        </p>
        <button
          type="button"
          onClick={() => setStatus('idle')}
          className="btn-secondary btn-sm mt-2"
        >
          Send another message
        </button>
      </div>
    );
  }

  const busy = status === 'submitting';
  const errorFor = (field: string) => fieldErrors[field]?.[0];

  return (
    <form onSubmit={handleSubmit} noValidate className="card-surface space-y-5 p-6 sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-name`} className="field-label">
            Full name
          </label>
          <input
            id={`${uid}-name`}
            autoComplete="name"
            required
            className="input"
            placeholder="Priya Nair"
            aria-invalid={Boolean(errorFor('fullName'))}
          />
          {errorFor('fullName') ? <p className="field-error">{errorFor('fullName')}</p> : null}
        </div>

        <div>
          <label htmlFor={`${uid}-email`} className="field-label">
            {variant === 'demo' ? 'Work email' : 'Email'}
          </label>
          <input
            id={`${uid}-email`}
            type="email"
            autoComplete="email"
            required
            className="input"
            placeholder="priya@company.in"
            aria-invalid={Boolean(errorFor(variant === 'demo' ? 'workEmail' : 'email'))}
          />
          {errorFor(variant === 'demo' ? 'workEmail' : 'email') ? (
            <p className="field-error">{errorFor(variant === 'demo' ? 'workEmail' : 'email')}</p>
          ) : null}
        </div>
      </div>

      {variant === 'demo' ? (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-phone`} className="field-label">
                Phone <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id={`${uid}-phone`}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className="input"
                placeholder="+91 98765 43210"
              />
              {errorFor('phone') ? <p className="field-error">{errorFor('phone')}</p> : null}
            </div>
            <div>
              <label htmlFor={`${uid}-company`} className="field-label">
                Company
              </label>
              <input
                id={`${uid}-company`}
                autoComplete="organization"
                required
                className="input"
                placeholder="Nair Estates"
                aria-invalid={Boolean(errorFor('company'))}
              />
              {errorFor('company') ? <p className="field-error">{errorFor('company')}</p> : null}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-size`} className="field-label">
                Team size
              </label>
              <select id={`${uid}-size`} className="select" defaultValue="6_20">
                {TEAM_SIZE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {TEAM_SIZE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-interest`} className="field-label">
                What do you sell?
              </label>
              <select id={`${uid}-interest`} className="select" defaultValue="real_estate">
                {BUSINESS_TYPE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {BUSINESS_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`${uid}-message`} className="field-label">
              What is breaking today? <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea
              id={`${uid}-message`}
              className="textarea"
              maxLength={1000}
              placeholder="Follow-ups slip when leads are shared across two shifts…"
            />
          </div>
        </>
      ) : (
        <>
          <div>
            <label htmlFor={`${uid}-topic`} className="field-label">
              Topic
            </label>
            <select id={`${uid}-topic`} className="select" defaultValue="sales">
              {TOPICS.map((topic) => (
                <option key={topic.value} value={topic.value}>
                  {topic.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-message`} className="field-label">
              Message
            </label>
            <textarea
              id={`${uid}-message`}
              className="textarea"
              required
              minLength={10}
              maxLength={2000}
              placeholder="Tell us what you need. Do not include passwords or customer data."
              aria-invalid={Boolean(errorFor('message'))}
            />
            {errorFor('message') ? <p className="field-error">{errorFor('message')}</p> : null}
            <p className="field-hint">
              Please do not send customer phone numbers, recordings or other personal data here.
            </p>
          </div>
        </>
      )}

      <div className="hidden" aria-hidden="true">
        <label htmlFor={`${uid}-website`}>Website</label>
        <input id={`${uid}-website`} tabIndex={-1} autoComplete="off" />
      </div>

      <label className="flex items-start gap-3 text-sm text-muted">
        <input
          type="checkbox"
          id={`${uid}-consent`}
          required
          className="mt-0.5 h-4 w-4 rounded border-line text-accent focus:ring-accent"
        />
        <span>
          I agree that Vaani CRM may contact me about this enquiry. My details are handled as
          described in the{' '}
          <a href="/legal/privacy" className="underline decoration-line underline-offset-4">
            privacy notice
          </a>
          .
        </span>
      </label>
      {errorFor('consent') ? <p className="field-error">{errorFor('consent')}</p> : null}

      {status === 'error' && message ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger"
        >
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {busy ? 'Sending…' : variant === 'demo' ? 'Request a walkthrough' : 'Send message'}
        </button>
        <p className="text-xs text-muted">We reply within one working day.</p>
      </div>
    </form>
  );
}
