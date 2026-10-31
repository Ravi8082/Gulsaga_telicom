// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Loader2, MailWarning } from 'lucide-react';
import type { AuthResponse } from '@vaani/shared';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, authPost } from '@/lib/api';
import { ME_KEY } from '@/lib/session';
import { useQueryClient } from '@tanstack/react-query';

function VerifyEmail() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (token.length === 0) {
      setError('This link is missing its token. Ask for a new verification email.');
      return;
    }

    authPost<AuthResponse>('/auth/verify-email', { token })
      .then((session) => {
        queryClient.setQueryData<AuthResponse>(ME_KEY, session);
        router.replace(session.activeOrganization ? '/app' : '/app/onboarding');
      })
      .catch((caught) => {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'We could not verify this address. Try again.',
        );
      });
  }, [token, router, queryClient]);

  if (error) {
    return (
      <AuthCard
        title="Verification did not complete"
        intro={error}
        footer={
          <Link
            href="/login"
            className="font-medium text-ink underline decoration-line underline-offset-4"
          >
            Sign in and resend the link
          </Link>
        }
      >
        <div className="card-surface flex items-start gap-4 border-danger/30 p-6">
          <MailWarning className="mt-0.5 h-6 w-6 shrink-0 text-danger" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-muted">
            Links expire on purpose, and a token only works once. Sign in, then use the resend
            option on the sign-in page to get a fresh one.
          </p>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Verifying your email"
      intro="One moment — we are confirming the address and starting your session."
    >
      <div className="flex items-center gap-3 text-sm text-muted" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Checking the token…
      </div>
    </AuthCard>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmail />
    </Suspense>
  );
}
