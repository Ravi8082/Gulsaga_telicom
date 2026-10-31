// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { Locale } from '@vaani/shared';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { cn } from '@/lib/utils';

export function LocaleSwitcher({ locale }: { locale: Locale }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function select(next: Locale): void {
    if (next === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${next};path=/;max-age=31536000;samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <div
      role="group"
      aria-label="Language"
      className={cn(
        'inline-flex items-center rounded-full border border-line p-0.5 text-[0.7rem] font-semibold uppercase tracking-[0.1em]',
        pending && 'opacity-60',
      )}
    >
      {(['en', 'hi'] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => select(code)}
          aria-pressed={locale === code}
          className={cn(
            'rounded-full px-2.5 py-1 transition',
            locale === code ? 'bg-ink text-paper' : 'text-muted hover:text-ink',
          )}
        >
          {code === 'en' ? 'EN' : 'हिं'}
        </button>
      ))}
    </div>
  );
}
