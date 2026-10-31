// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { PageHero } from '@/components/marketing/page-hero';
import { CONTACT_EMAIL, PRIVACY_EMAIL } from '@/lib/site';

const DOCUMENTS = [
  {
    href: '/legal/privacy',
    title: 'Privacy policy',
    body: 'What we collect about you and your customers, what we refuse to collect, and how to exercise your rights.',
  },
  {
    href: '/legal/terms',
    title: 'Terms of service',
    body: 'Seats, acceptable use, the limits of a pilot product, and what happens when an agreement ends.',
  },
  {
    href: '/legal/cookies',
    title: 'Cookie notice',
    body: 'Four cookies, all essential, and the reason there is no consent banner on this site.',
  },
  {
    href: '/legal/dpa',
    title: 'Data processing addendum',
    body: 'Controller and processor roles, sub-processors, security measures, breach notice and deletion timelines.',
  },
];

export const metadata = { title: 'Legal' };

export default function LegalIndexPage() {
  return (
    <>
      <PageHero
        eyebrow="Legal"
        title="Four documents, written to be read"
        lede="No cross-referenced labyrinth. Each document describes behaviour the product has today and names the gaps instead of papering over them."
      />

      <section className="container-page py-12">
        <ul className="grid gap-5 md:grid-cols-2">
          {DOCUMENTS.map((doc) => (
            <li key={doc.href}>
              <Link
                href={doc.href}
                className="card-surface block h-full p-6 transition hover:border-accent/40 hover:shadow-lift"
              >
                <h2 className="font-display text-2xl">{doc.title}</h2>
                <p className="mt-2.5 text-sm leading-relaxed text-muted">{doc.body}</p>
                <span className="mt-4 inline-block text-sm font-medium text-accent">Read →</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-10 rounded-xl border border-line bg-raised/70 p-6 text-sm leading-relaxed text-muted">
          <p className="font-semibold text-ink">Who to write to</p>
          <p className="mt-2">
            Data and privacy:{' '}
            <a href={`mailto:${PRIVACY_EMAIL}`} className="link-quiet">
              {PRIVACY_EMAIL}
            </a>
            . Contracts and anything else:{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="link-quiet">
              {CONTACT_EMAIL}
            </a>
            . These documents are drafts pending counsel review; if you need a signed version for
            procurement, ask and we will produce one that reflects the current build, not an
            aspiration.
          </p>
        </div>
      </section>
    </>
  );
}
