// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, publicPost } from '@/lib/api';
import { readField } from '@/lib/form-values';

export default function ForgotPasswordPage() {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = readField(event.currentTarget, 'forgot-email');
    setStatus('submitting');
    setError(null);
    try {
      await publicPost<{ message: string }>('/auth/forgot-password', { email });
      setStatus('done');
    } catch (caught) {
      setStatus('idle');
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong. Try again.');
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      intro="Enter the email on your account. We answer the same way whether or not the address exists, so this form cannot be used to discover who uses Vaani CRM."
      footer={
        <Link
          href="/login"
          className="font-medium text-ink underline decoration-line underline-offset-4"
        >
          Back to sign in
        </Link>
      }
    >
      {status === 'done' ? (
        <div className="card-surface flex items-start gap-4 p-6" role="status">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
          <div className="text-sm leading-relaxed text-muted">
            <p className="font-medium text-ink">
              If that account exists, a reset link is on its way.
            </p>
            <p className="mt-1.5">
              The link works once and expires shortly after. Opening it takes you to a page where
              you choose a new password; every other session on the account is signed out.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div>
            <label htmlFor="forgot-email" className="field-label">
              Work email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              required
              className="input"
              placeholder="you@company.in"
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
            Send reset link
          </button>
        </form>
      )}
    </AuthCard>
  );
}
