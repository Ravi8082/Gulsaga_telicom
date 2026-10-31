// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';

export default function NotFound() {
  return (
    <section className="container-page flex min-h-[60vh] flex-col justify-center py-20">
      <BrandMark />
      <p className="eyebrow mt-10">Error 404</p>
      <h1 className="mt-3 text-display-lg">
        Nothing filed under
        <span className="ml-3 font-mono text-4xl text-muted">this address</span>
      </h1>
      <p className="lede mt-5 max-w-xl">
        The page is not here — or the name changed while we were building. Nothing you typed was
        lost by this error; it is simply a missing record.
      </p>
      <nav aria-label="Recovery links" className="mt-9 flex flex-wrap gap-3">
        <Link href="/" className="btn-primary">
          Go to the home page
        </Link>
        <Link href="/features" className="btn-secondary">
          Feature build map
        </Link>
        <Link href="/help" className="btn-secondary">
          Help center
        </Link>
        <Link href="/contact" className="btn-ghost">
          Tell us the link was broken
        </Link>
      </nav>
    </section>
  );
}
