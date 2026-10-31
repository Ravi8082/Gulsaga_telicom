// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { AlertTriangle, Loader2, Lock, Inbox } from 'lucide-react';
import { translate } from '@vaani/shared';
import { ApiError } from '@/lib/api';
import { useClientLocale } from '@/lib/use-client-locale';

export function StateLoading({ label }: { label?: string }) {
  const locale = useClientLocale();
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label ?? translate(locale, 'state.loading')}
    </div>
  );
}

export function StateDenied() {
  const locale = useClientLocale();
  return (
    <div className="card-surface flex items-start gap-4 p-6" role="status">
      <Lock className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
      <div>
        <h2 className="font-display text-xl">{translate(locale, 'state.denied')}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          This area needs a permission your role does not hold. Ask an owner or admin to change your
          role if you need it.
        </p>
      </div>
    </div>
  );
}

export function StateEmpty({ title, body }: { title?: string; body?: string }) {
  const locale = useClientLocale();
  return (
    <div className="card-surface flex items-start gap-4 p-6" role="status">
      <Inbox className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
      <div>
        <h2 className="font-display text-xl">{title ?? translate(locale, 'state.empty')}</h2>
        {body ? <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p> : null}
      </div>
    </div>
  );
}

export function StateError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const locale = useClientLocale();
  const message = error instanceof ApiError ? error.message : translate(locale, 'state.error');
  return (
    <div className="card-surface flex items-start gap-4 border-danger/30 p-6" role="alert">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
      <div className="flex-1">
        <h2 className="font-display text-xl">{translate(locale, 'state.error')}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{message}</p>
        {onRetry ? (
          <button type="button" onClick={onRetry} className="btn-secondary btn-sm mt-4">
            {translate(locale, 'state.retry')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
