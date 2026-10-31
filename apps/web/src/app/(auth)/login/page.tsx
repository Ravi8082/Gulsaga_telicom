// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import type { AuthResponse } from '@vaani/shared';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, authPost } from '@/lib/api';
import { readField } from '@/lib/form-values';
import { ME_KEY, useSession, useSignIn } from '@/lib/session';
import { useQueryClient } from '@tanstack/react-query';

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const signIn = useSignIn();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);

  useEffect(() => {
    if (!session.data) return;
    router.replace(session.data.activeOrganization ? '/app' : '/app/onboarding');
  }, [session.data, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const email = readField(element, 'login-email');
    const password = readField(element, 'login-password');
    setError(null);
    setSent(false);
    try {
      const next = await signIn.mutateAsync({ email, password });
      queryClient.setQueryData<AuthResponse>(ME_KEY, next);
      router.replace(next.activeOrganization ? '/app' : '/app/onboarding');
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError({ message: caught.message, code: caught.code });
      } else {
        setError({ message: 'Something went wrong. Try again.', code: 'INTERNAL' });
      }
    }
  }

  async function resendVerification() {
    const element = document.getElementById('login-form');
    const email = element instanceof HTMLFormElement ? readField(element, 'login-email') : '';
    if (email.length === 0) {
      setError({
        message: 'Enter your email first, then request a new link.',
        code: 'VALIDATION_FAILED',
      });
      return;
    }
    setError(null);
    try {
      await authPost<void>('/auth/resend-verification', { email });
      setSent(true);
    } catch (caught) {
      setError({
        message: caught instanceof ApiError ? caught.message : 'Could not send a new link.',
        code: caught instanceof ApiError ? caught.code : 'INTERNAL',
      });
    }
  }

  return (
    <AuthCard
      title="Sign in to your workspace"
      intro="Access tokens live in httpOnly cookies for about fifteen minutes; the session renews itself while you work."
      footer={
        <>
          No account yet?{' '}
          <Link
            href="/register"
            className="font-medium text-ink underline decoration-line underline-offset-4"
          >
            Start a free trial
          </Link>
        </>
      }
    >
      <form id="login-form" onSubmit={submit} className="space-y-5" noValidate>
        <div>
          <label htmlFor="login-email" className="field-label">
            Work email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            className="input"
            placeholder="you@company.in"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <label htmlFor="login-password" className="field-label mb-0">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-xs text-muted underline decoration-line underline-offset-4"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            className="input"
          />
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger"
          >
            <p>{error.message}</p>
            {error.code === 'EMAIL_NOT_VERIFIED' ? (
              <button
                type="button"
                onClick={resendVerification}
                className="mt-2 font-semibold underline underline-offset-4"
              >
                Send the verification link again
              </button>
            ) : null}
          </div>
        ) : null}

        {sent ? (
          <p
            role="status"
            className="rounded-lg border border-accent/30 bg-accent/5 px-3 py-2.5 text-sm text-accent-strong"
          >
            If that address needs verification, a new link is on its way. Links expire, so use it
            within a few hours.
          </p>
        ) : null}

        <button type="submit" disabled={signIn.isPending} className="btn-primary w-full">
          {signIn.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          Sign in
        </button>

        <p className="text-xs leading-relaxed text-muted">
          Eight failed attempts lock sign-in for fifteen minutes, per account.
        </p>
      </form>
    </AuthCard>
  );
}
