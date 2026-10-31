// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

export function CtaBand({
  eyebrow = 'Get started',
  title = 'Put your next shift on a cleaner ledger.',
  body = 'Create an organization, set roles, and walk the onboarding in about ten minutes. The 14-day trial needs no card.',
}: {
  eyebrow?: string;
  title?: string;
  body?: string;
}) {
  return (
    <section className="container-page py-16 sm:py-24">
      <div className="grain relative overflow-hidden rounded-2xl border border-line bg-accent px-6 py-12 text-accent-ink sm:px-12 sm:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-accent-ink/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full border border-accent-ink/10"
        />
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-accent-ink/70">
          {eyebrow}
        </p>
        <h2 className="mt-3 max-w-2xl text-display-md text-accent-ink">{title}</h2>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-accent-ink/80">{body}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/register"
            className="btn border-transparent bg-accent-ink px-6 py-3 text-accent hover:bg-accent-ink/90"
          >
            Start free trial
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/demo"
            className="btn border-accent-ink/30 px-6 py-3 text-accent-ink hover:border-accent-ink/60 hover:bg-accent-ink/10"
          >
            Book a walkthrough
          </Link>
        </div>
      </div>
    </section>
  );
}
