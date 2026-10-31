// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import type { ZodTypeAny } from 'zod';
import { emailSchema, fullNameSchema, passwordSchema } from '@vaani/shared';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, publicPost } from '@/lib/api';
import { readCheckbox, readField } from '@/lib/form-values';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(
  /\/$/,
  '',
);
const showMailboxHint = (process.env.NEXT_PUBLIC_NODE_ENV ?? 'development') !== 'production';

export default function RegisterPage() {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = {
      fullName: readField(form, 'register-name'),
      email: readField(form, 'register-email'),
      password: readField(form, 'register-password'),
      acceptTerms: readCheckbox(form, 'register-terms'),
    };

    const local: Record<string, string> = {};
    const firstIssue = (schema: ZodTypeAny, value: string): string | undefined => {
      const result = schema.safeParse(value);
      return result.success ? undefined : result.error.issues[0]?.message;
    };
    const nameIssue = firstIssue(fullNameSchema, values.fullName);
    const emailIssue = firstIssue(emailSchema, values.email);
    const passwordIssue = firstIssue(passwordSchema, values.password);
    if (nameIssue) local.fullName = nameIssue;
    if (emailIssue) local.email = emailIssue;
    if (passwordIssue) local.password = passwordIssue;
    if (!values.acceptTerms) local.acceptTerms = 'Accept the terms to create an account';

    if (Object.keys(local).length > 0) {
      setFieldErrors(local);
      setError(null);
      return;
    }

    setFieldErrors({});
    setStatus('submitting');
    setError(null);
    try {
      await publicPost<{ message: string }>('/auth/register', values);
      setStatus('done');
      form.reset();
    } catch (caught) {
      setStatus('idle');
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong. Try again.');
    }
  }

  if (status === 'done') {
    return (
      <AuthCard
        title="Check your inbox"
        intro="We sent a verification link. Until you open it you can sign in, but you cannot create an organization — that keeps invitations and recovery trustworthy."
        footer={
          <Link
            href="/login"
            className="font-medium text-ink underline decoration-line underline-offset-4"
          >
            Go to sign in
          </Link>
        }
      >
        <div className="card-surface flex items-start gap-4 p-6" role="status">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
          <div className="text-sm leading-relaxed text-muted">
            <p className="font-medium text-ink">Almost there.</p>
            <p className="mt-1.5">
              The link expires on its own. If it does not arrive, check spam and then use “send the
              verification link again” on the sign-in page.
            </p>
            {showMailboxHint ? (
              <p className="mt-3">
                Local development: the file mail transport writes messages you can read at{' '}
                <a
                  href={`${API_BASE}/public/dev-mailbox`}
                  className="break-all underline decoration-accent/50 underline-offset-4"
                >
                  {API_BASE}/public/dev-mailbox
                </a>
                .
              </p>
            ) : null}
          </div>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      intro="One owner account first. Invite managers, leads, agents and QA reviewers once the workspace exists."
      footer={
        <>
          Already have an account?{' '}
          <Link
            href="/login"
            className="font-medium text-ink underline decoration-line underline-offset-4"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div>
          <label htmlFor="register-name" className="field-label">
            Your name
          </label>
          <input
            id="register-name"
            autoComplete="name"
            required
            className="input"
            placeholder="Meera Krishnan"
            aria-invalid={Boolean(fieldErrors.fullName)}
          />
          {fieldErrors.fullName ? <p className="field-error">{fieldErrors.fullName}</p> : null}
        </div>

        <div>
          <label htmlFor="register-email" className="field-label">
            Work email
          </label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            required
            className="input"
            placeholder="meera@company.in"
            aria-invalid={Boolean(fieldErrors.email)}
          />
          {fieldErrors.email ? <p className="field-error">{fieldErrors.email}</p> : null}
        </div>

        <div>
          <label htmlFor="register-password" className="field-label">
            Password
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            className="input"
            aria-invalid={Boolean(fieldErrors.password)}
          />
          {fieldErrors.password ? (
            <p className="field-error">{fieldErrors.password}</p>
          ) : (
            <p className="field-hint">At least 12 characters, with one letter and one number.</p>
          )}
        </div>

        <label className="flex items-start gap-3 text-sm text-muted">
          <input
            type="checkbox"
            id="register-terms"
            className="mt-0.5 h-4 w-4 rounded border-line text-accent focus:ring-accent"
          />
          <span>
            I accept the{' '}
            <Link href="/legal/terms" className="underline decoration-line underline-offset-4">
              terms of service
            </Link>{' '}
            and the{' '}
            <Link href="/legal/privacy" className="underline decoration-line underline-offset-4">
              privacy notice
            </Link>
            .
          </span>
        </label>
        {fieldErrors.acceptTerms ? <p className="field-error">{fieldErrors.acceptTerms}</p> : null}

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}

        <button type="submit" disabled={status === 'submitting'} className="btn-primary w-full">
          {status === 'submitting' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          Create account
        </button>
      </form>
    </AuthCard>
  );
}
