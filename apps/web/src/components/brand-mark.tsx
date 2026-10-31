// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { cn } from '@/lib/utils';

export function BrandMark({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="Vaani CRM home"
      className={cn('group inline-flex items-center gap-2.5', className)}
    >
      <span className="relative flex h-9 w-9 items-center justify-center rounded-full border border-line bg-raised text-accent transition group-hover:border-accent/60">
        <svg viewBox="0 0 32 32" aria-hidden="true" className="h-5 w-5">
          <path
            d="M6 12.5c0 7.2 5.4 13 12 13"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M10.5 12.5c0 4.4 3.2 8 7.5 8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.75"
          />
          <path
            d="M15 12.5c0 1.8 1.2 3.2 3 3.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.5"
          />
          <circle cx="23.5" cy="9.5" r="2.4" fill="rgb(var(--warm))" />
        </svg>
      </span>
      {compact ? null : (
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-xl font-semibold tracking-tight text-ink">Vaani</span>
          <span className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted">
            CRM
          </span>
        </span>
      )}
    </Link>
  );
}
