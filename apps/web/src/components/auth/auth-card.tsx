// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandMark } from '@/components/brand-mark';

export function AuthCard({
  title,
  intro,
  children,
  footer,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="container-page flex min-h-[calc(100vh-8rem)] items-center justify-center py-14">
      <div className="w-full max-w-md">
        <BrandMark />
        <h1 className="mt-8 font-display text-3xl leading-tight">{title}</h1>
        {intro ? <p className="mt-2.5 text-sm leading-relaxed text-muted">{intro}</p> : null}
        <div className="mt-7">{children}</div>
        {footer ? <div className="mt-6 text-sm text-muted">{footer}</div> : null}
        <p className="mt-10 text-xs leading-relaxed text-muted">
          Back to the{' '}
          <Link href="/" className="link-quiet">
            product site
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
