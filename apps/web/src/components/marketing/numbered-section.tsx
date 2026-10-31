// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function NumberedSection({
  index,
  label,
  title,
  body,
  aside,
  children,
  className,
  id,
}: {
  index: string;
  label: string;
  title: ReactNode;
  body?: string;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn('container-page py-16 sm:py-24', className)}>
      <div className="grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <p className="flex items-baseline gap-3">
            <span className="font-display text-4xl leading-none text-accent/25">{index}</span>
            <span className="eyebrow">{label}</span>
          </p>
          <h2 className="mt-4 text-display-md">{title}</h2>
          {body ? <p className="lede mt-4 max-w-lg">{body}</p> : null}
          {aside ? <div className="mt-6">{aside}</div> : null}
        </div>
        {children ? <div>{children}</div> : null}
      </div>
    </section>
  );
}
