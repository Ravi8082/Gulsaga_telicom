// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { Suspense, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { passwordSchema } from '@vaani/shared';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, publicPost } from '@/lib/api';
import { readField } from '@/lib/form-values';

function ResetPassword() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = readField(event.currentTarget, 'reset-password');
    const confirm = readField(event.currentTarget, 'reset-confirm');

    if (password !== confirm) {
      setError('Both fields must match.');
      return;
    }
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'That password does not meet the requirements.');
      return;
    }
    if (token.length === 0) {
      setError('This link is missing its token. Request a new reset email.');
      return;
    }

    setError(null);
    setStatus('submitting');
    try {
      await publicPost<void>('/auth/reset-password', { token, password });
      setStatus('done');
    } catch (caught) {
      setStatus('idle');
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong. Try again.');
    }
  }

  if (status === 'done') {
    return (
      <AuthCard
        title="Password changed"
        intro="Every other session on that account was signed out. Sign in with the new password."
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
          <p className="text-sm leading-relaxed text-muted">
            The reset link you used will not work again — that is deliberate, so a forwarded email
            cannot be reused by someone else.
          </p>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Choose a new password"
      intro="At least twelve characters, with one letter and one number. This link works once."
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div>
          <label htmlFor="reset-password" className="field-label">
            New password
          </label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            className="input"
          />
        </div>
        <div>
          <label htmlFor="reset-confirm" className="field-label">
            Repeat new password
          </label>
          <input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            required
            className="input"
          />
        </div>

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
          Change password
        </button>
      </form>
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPassword />
    </Suspense>
  );
}
