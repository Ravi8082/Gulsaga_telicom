// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { ROLE_LABELS, type AuthResponse, type InvitationPreview } from '@vaani/shared';
import { AuthCard } from '@/components/auth/auth-card';
import { ApiError, publicPost } from '@/lib/api';
import { readField } from '@/lib/form-values';
import { ME_KEY, useSession } from '@/lib/session';
import { useQueryClient } from '@tanstack/react-query';

export default function InvitePage() {
  const token = String(useParams<{ token?: string }>().token ?? '');
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<{ message: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token.length === 0) {
      setLoadError('This invitation link is missing its token.');
      return;
    }
    publicPost<InvitationPreview>('/public/invitations/preview', { token })
      .then(setPreview)
      .catch((caught) =>
        setLoadError(
          caught instanceof ApiError
            ? caught.message
            : 'We could not read this invitation. Ask your admin to resend it.',
        ),
      );
  }, [token]);

  async function accept(body: { fullName?: string; password?: string }) {
    setBusy(true);
    setSubmitError(null);
    try {
      const result = await publicPost<AuthResponse & { organizationName: string }>(
        '/public/invitations/accept',
        { token, ...body },
      );
      queryClient.setQueryData<AuthResponse>(ME_KEY, result);
      router.replace('/app');
    } catch (caught) {
      setBusy(false);
      setSubmitError(
        caught instanceof ApiError
          ? { message: caught.message, code: caught.code }
          : { message: 'Something went wrong. Try again.', code: 'INTERNAL' },
      );
    }
  }

  if (loadError) {
    return (
      <AuthCard
        title="Invitation unavailable"
        intro={loadError}
        footer={
          <Link
            href="/login"
            className="font-medium text-ink underline decoration-line underline-offset-4"
          >
            Sign in instead
          </Link>
        }
      >
        <div className="card-surface p-6 text-sm leading-relaxed text-muted">
          Invitations expire after seven days and stop working the moment they are revoked. Your
          admin can send a fresh one from the members screen.
        </div>
      </AuthCard>
    );
  }

  if (!preview) {
    return (
      <AuthCard
        title="Checking the invitation"
        intro="One moment — we are looking up who invited you and to which workspace."
      >
        <div className="flex items-center gap-3 text-sm text-muted" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading…
        </div>
      </AuthCard>
    );
  }

  const role = ROLE_LABELS[preview.roleKey];
  const signedIn = Boolean(session.data?.user);
  const emailMismatch =
    signedIn && session.data?.user.email.toLowerCase() !== preview.email.toLowerCase();

  return (
    <AuthCard
      title={`Join ${preview.organizationName}`}
      intro={`${preview.inviterName} invited ${preview.email} as ${role?.en ?? preview.roleName}. The role decides what you can see, so read it before accepting.`}
    >
      <div className="card-surface space-y-4 p-6">
        <dl className="grid gap-3 text-sm">
          <div className="flex justify-between gap-4 border-b border-line pb-3">
            <dt className="text-muted">Workspace</dt>
            <dd className="text-right font-medium text-ink">{preview.organizationName}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-line pb-3">
            <dt className="text-muted">Role</dt>
            <dd className="text-right font-medium text-ink">
              {role?.en ?? preview.roleName}
              <span className="ml-2 text-xs text-muted">{role?.hi}</span>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Expires</dt>
            <dd className="text-right font-medium text-ink">
              {new Intl.DateTimeFormat('en-IN', {
                dateStyle: 'medium',
                timeZone: 'Asia/Kolkata',
              }).format(new Date(preview.expiresAt))}
            </dd>
          </div>
        </dl>

        <p className="text-xs leading-relaxed text-muted">{role?.description}</p>
      </div>

      {submitError?.code === 'REQUIRE_SIGN_IN' ? (
        <div className="mt-5 rounded-lg border border-warm/40 bg-warm-soft/40 px-4 py-3 text-sm leading-relaxed text-ink/85">
          An account already exists for this email.{' '}
          <Link href="/login" className="font-semibold underline underline-offset-4">
            Sign in first
          </Link>
          , then open this invitation again.
        </div>
      ) : null}

      {submitError && submitError.code !== 'REQUIRE_SIGN_IN' ? (
        <p
          role="alert"
          className="mt-5 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
        >
          {submitError.message}
        </p>
      ) : null}

      {emailMismatch ? (
        <p className="mt-5 rounded-lg border border-warm/40 bg-warm-soft/40 px-4 py-3 text-sm leading-relaxed text-ink/85">
          You are signed in as {session.data?.user.email}, but this invitation was sent to{' '}
          {preview.email}. Sign in with the invited address to accept it.
        </p>
      ) : null}

      {signedIn && !emailMismatch ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => accept({})}
          className="btn-primary mt-6 w-full"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Accept invitation
        </button>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void accept({
              fullName: readField(event.currentTarget, 'invite-name'),
              password: readField(event.currentTarget, 'invite-password'),
            });
          }}
        >
          <div>
            <label htmlFor="invite-name" className="field-label">
              Your name
            </label>
            <input id="invite-name" required className="input" autoComplete="name" />
          </div>
          <div>
            <label htmlFor="invite-password" className="field-label">
              Choose a password
            </label>
            <input
              id="invite-password"
              type="password"
              required
              minLength={12}
              className="input"
              autoComplete="new-password"
            />
            <p className="field-hint">
              At least 12 characters, one letter and one number. Accepting an invitation verifies
              the address, because an admin already vouched for it.
            </p>
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Create my account and join
          </button>
          <p className="text-xs leading-relaxed text-muted">
            Already have a Vaani CRM account?{' '}
            <Link href="/login" className="underline underline-offset-4">
              Sign in
            </Link>{' '}
            and reopen this link.
          </p>
        </form>
      )}
    </AuthCard>
  );
}
