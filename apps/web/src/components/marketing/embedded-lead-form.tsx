// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useId, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import type { PublicLeadForm } from '@vaani/shared';
import { API_BASE } from '@/lib/api';
import { readField } from '@/lib/form-values';

interface ErrorBody {
  error?: { message?: string; details?: Record<string, string[]> };
}

export function EmbeddedLeadForm({ token, form }: { token: string; form: PublicLeadForm }) {
  const uid = useId();
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    // Inputs carry no name attribute, so an unhydrated submit cannot put a phone
    // number into the URL. Values are read by id in the submit handler.
    const payload = {
      name: readField(formEl, `${uid}-name`),
      phone: readField(formEl, `${uid}-phone`),
      email: form.askEmail ? readField(formEl, `${uid}-email`) : undefined,
      company: form.askCompany ? readField(formEl, `${uid}-company`) : undefined,
      city: form.askCity ? readField(formEl, `${uid}-city`) : undefined,
      message: form.askMessage ? readField(formEl, `${uid}-message`) : undefined,
      website: readField(formEl, `${uid}-website`),
    };

    setStatus('submitting');
    setMessage('');
    setFieldErrors({});

    try {
      const response = await fetch(
        `${API_BASE}/public/lead-forms/${encodeURIComponent(token)}/submissions`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          credentials: 'omit',
          body: JSON.stringify(payload),
        },
      );
      const body = (await response.json().catch(() => null)) as
        (ErrorBody & { message?: string }) | null;
      if (!response.ok) {
        setStatus('error');
        setMessage(body?.error?.message ?? 'Something went wrong. Try again.');
        setFieldErrors(body?.error?.details ?? {});
        return;
      }
      setStatus('success');
      setMessage(body?.message ?? form.successMessage);
      formEl.reset();
    } catch {
      setStatus('error');
      setMessage('We could not reach the server. Check your connection and try again.');
    }
  }

  const title = form.headline ?? form.name;

  if (status === 'success') {
    return (
      <div role="status" className="card-surface w-full max-w-xl p-8 text-center">
        <CheckCircle2 className="mx-auto h-9 w-9 text-accent" aria-hidden="true" />
        <h1 className="mt-4 font-display text-2xl">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{message}</p>
      </div>
    );
  }

  const busy = status === 'submitting';
  const errorFor = (field: string) => fieldErrors[field]?.[0];

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="card-surface w-full max-w-xl space-y-5 p-6 sm:p-8"
    >
      <div>
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted">
          {form.organizationName}
        </p>
        <h1 className="mt-1.5 font-display text-2xl leading-snug">{title}</h1>
        {form.description ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">{form.description}</p>
        ) : null}
      </div>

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
            aria-invalid={Boolean(errorFor('name'))}
          />
          {errorFor('name') ? <p className="field-error">{errorFor('name')}</p> : null}
        </div>
        <div>
          <label htmlFor={`${uid}-phone`} className="field-label">
            Phone
          </label>
          <input
            id={`${uid}-phone`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            className="input"
            placeholder="+91 98765 43210"
            aria-invalid={Boolean(errorFor('phone'))}
          />
          {errorFor('phone') ? <p className="field-error">{errorFor('phone')}</p> : null}
        </div>
      </div>

      {form.askEmail ? (
        <div>
          <label htmlFor={`${uid}-email`} className="field-label">
            Email <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`${uid}-email`}
            type="email"
            autoComplete="email"
            className="input"
            placeholder="priya@company.in"
            aria-invalid={Boolean(errorFor('email'))}
          />
          {errorFor('email') ? <p className="field-error">{errorFor('email')}</p> : null}
        </div>
      ) : null}

      {form.askCompany || form.askCity ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {form.askCompany ? (
            <div>
              <label htmlFor={`${uid}-company`} className="field-label">
                Company <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id={`${uid}-company`}
                autoComplete="organization"
                className="input"
                placeholder="Nair Estates"
                aria-invalid={Boolean(errorFor('company'))}
              />
              {errorFor('company') ? <p className="field-error">{errorFor('company')}</p> : null}
            </div>
          ) : null}
          {form.askCity ? (
            <div>
              <label htmlFor={`${uid}-city`} className="field-label">
                City <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id={`${uid}-city`}
                autoComplete="address-level2"
                className="input"
                placeholder="Pune"
                aria-invalid={Boolean(errorFor('city'))}
              />
              {errorFor('city') ? <p className="field-error">{errorFor('city')}</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {form.askMessage ? (
        <div>
          <label htmlFor={`${uid}-message`} className="field-label">
            What do you need? <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea
            id={`${uid}-message`}
            className="textarea"
            rows={3}
            maxLength={2000}
            placeholder="Tell us what you are looking for…"
            aria-invalid={Boolean(errorFor('message'))}
          />
          {errorFor('message') ? <p className="field-error">{errorFor('message')}</p> : null}
        </div>
      ) : null}

      <div className="hidden" aria-hidden="true">
        <label htmlFor={`${uid}-website`}>Website</label>
        <input id={`${uid}-website`} tabIndex={-1} autoComplete="off" />
      </div>

      {status === 'error' && message ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger"
        >
          {message}
        </p>
      ) : null}

      <div className="space-y-3">
        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {busy ? 'Sending…' : 'Submit'}
        </button>
        <p className="text-xs leading-relaxed text-muted">
          Your details go to {form.organizationName}, who will use them to respond to this enquiry.
          This form is hosted by Vaani CRM.
        </p>
      </div>
    </form>
  );
}
