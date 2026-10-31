// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHero({
  eyebrow,
  title,
  lede,
  children,
  align = 'left',
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  lede: string;
  children?: ReactNode;
  align?: 'left' | 'center';
  className?: string;
}) {
  return (
    <section className={cn('relative overflow-hidden border-b border-line', className)}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-20 h-72 w-72 rounded-full bg-warm-soft/60 blur-3xl"
      />
      <div
        className={cn(
          'container-page relative py-16 sm:py-24',
          align === 'center' && 'flex flex-col items-center text-center',
        )}
      >
        <p className="eyebrow flex items-center gap-2">
          <span aria-hidden="true" className="h-px w-6 bg-accent/70" />
          {eyebrow}
        </p>
        <h1 className="mt-5 max-w-4xl text-display-lg">{title}</h1>
        <p className={cn('lede mt-5 max-w-2xl', align === 'center' && 'mx-auto')}>{lede}</p>
        {children ? <div className="mt-8">{children}</div> : null}
      </div>
    </section>
  );
}
