// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { ReactNode } from 'react';
import { PageHero } from '@/components/marketing/page-hero';

export function LegalShell({
  title,
  eyebrow,
  updated,
  children,
}: {
  title: string;
  eyebrow: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageHero
        eyebrow={eyebrow}
        title={title}
        lede={`Last updated ${updated}. Written in plain language on purpose.`}
      />
      <section className="container-page py-12">
        <div className="mb-10 rounded-xl border border-warm/40 bg-warm-soft/40 px-5 py-4">
          <p className="text-sm font-semibold text-ink">Draft, pending legal review</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/80">
            These notices describe how the Phase 1 product behaves today. They have not been
            reviewed by counsel and are not a substitute for an agreement signed before paid
            production use. If you are evaluating Vaani CRM for a regulated business, request a
            review copy through the contact page.
          </p>
        </div>
        <div className="mx-auto max-w-3xl">
          <div className="prose-legal">{children}</div>
        </div>
      </section>
    </>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
