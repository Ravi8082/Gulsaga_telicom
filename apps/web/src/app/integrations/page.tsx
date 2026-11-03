// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { INTEGRATIONS, INTEGRATION_STATUS_LABELS, type IntegrationStatus } from '@vaani/shared';
import { CtaBand } from '@/components/marketing/cta-band';
import { PageHero } from '@/components/marketing/page-hero';
import { StatusBadge } from '@/components/marketing/status-badge';

const LEGEND: { status: IntegrationStatus; meaning: string }[] = [
  {
    status: 'shipped',
    meaning:
      'Built and usable in this build today. You configure it yourself from the workspace; no third-party approval is involved.',
  },
  {
    status: 'phase_2',
    meaning:
      'Built as part of the core CRM work in Phase 2: our own signed webhooks and CSV importer. No third-party access required.',
  },
  {
    status: 'phase_6',
    meaning:
      'Planned for the messaging and email phase. The adapter interface exists in our design; the OAuth app is not approved yet.',
  },
  {
    status: 'unverified',
    meaning:
      'We do not have API access, credentials or a partner agreement. We are not going to claim a connector until a sync has succeeded on a real account.',
  },
];

function groupByCategory() {
  const groups = new Map<string, typeof INTEGRATIONS>();
  for (const entry of INTEGRATIONS) {
    const list = groups.get(entry.category) ?? [];
    groups.set(entry.category, [...list, entry]);
  }
  return [...groups.entries()];
}

export default function IntegrationsPage() {
  const groups = groupByCategory();

  return (
    <>
      <PageHero
        eyebrow="Integrations"
        title="What we can connect, stated honestly"
        lede="Most CRM pages read like a badge wall. This one is a status table. Every row carries the phase that ships it or an explicit admission that we do not have access yet."
      />

      <section className="container-page py-12">
        <h2 className="font-display text-2xl">How to read the labels</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {LEGEND.map((item) => (
            <li key={item.status} className="card-surface p-5">
              <StatusBadge status={item.status} />
              <p className="mt-3 text-sm leading-relaxed text-muted">{item.meaning}</p>
            </li>
          ))}
        </ul>
      </section>

      {groups.map(([category, entries], index) => (
        <section
          key={category}
          className={index % 2 === 1 ? 'border-y border-line bg-raised/40 py-12' : 'py-12'}
        >
          <div className="container-page">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-display-md">{category}</h2>
              <p className="text-xs uppercase tracking-[0.14em] text-muted">
                {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
              </p>
            </div>
            <ul className="mt-6 grid gap-4 md:grid-cols-2">
              {entries.map((entry) => (
                <li key={entry.key} className="card-surface flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="font-display text-lg leading-snug">{entry.name}</h3>
                    <StatusBadge status={entry.status} className="mt-1 shrink-0" />
                  </div>
                  <p className="text-sm leading-relaxed text-muted">{entry.detail}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      <section className="container-page py-14">
        <div className="card-surface p-6 sm:p-8">
          <h2 className="font-display text-2xl">Missing something you already pay for?</h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            We prioritise adapters by how many floors need them and whether access is realistically
            obtainable. Tell us the tool, the trigger you want (new lead, stage change, call
            outcome), and whether you hold the account that would authorize it. If you have API
            credentials for a marketplace, that changes what we can verify — and how fast.
          </p>
          <Link href="/contact" className="btn-secondary btn-sm mt-6">
            Request an integration
          </Link>
        </div>
      </section>

      <CtaBand
        eyebrow="No badge wall"
        title="Built on the connectors we can prove"
        body="Today you get a signed webhook, a CSV importer and a hosted lead form that behave the same way every time — which is worth more than twenty logos."
      />
    </>
  );
}
