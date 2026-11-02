// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { Clock3, ShieldCheck, Users } from 'lucide-react';
import { CtaBand } from '@/components/marketing/cta-band';
import { LeadForm } from '@/components/marketing/lead-form';
import { PageHero } from '@/components/marketing/page-hero';

const EXPECTATIONS = [
  {
    icon: Clock3,
    title: 'We reply within one working day',
    body: 'A person, not a drip campaign. If the answer is “we have not built that yet”, that is the answer you get.',
  },
  {
    icon: Users,
    title: 'Bring the person who owns the floor',
    body: 'The team lead or manager who actually sees follow-ups slip. Their objections shape the demo more than a feature list.',
  },
  {
    icon: ShieldCheck,
    title: 'We show what exists',
    body: 'A walkthrough of the live workspace — leads, the call queue, dashboards, campaigns and QA — plus the build map for what is still planned. No scripted mockups passed off as product.',
  },
];

export default function DemoPage() {
  return (
    <>
      <PageHero
        eyebrow="Book a walkthrough"
        title="Twenty minutes, on what is real"
        lede="Twenty minutes on a live workspace: the organization model, roles, invitations, leads, calls and dashboards that run today, plus a straight answer about which modules are still on the roadmap."
      />

      <section className="container-page grid gap-10 py-12 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <h2 className="font-display text-2xl">What to expect</h2>
          <ul className="mt-6 space-y-5">
            {EXPECTATIONS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-accent/25 bg-accent/10 text-accent">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{item.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-8 rounded-xl border border-line bg-raised/70 p-5 text-sm leading-relaxed text-muted">
            <p className="font-semibold text-ink">Your data in this form</p>
            <p className="mt-2">
              Name, email, phone, company and your message are stored so we can reply. They are not
              added to a marketing list, and you can ask us to delete them at{' '}
              <Link href="/legal/privacy" className="link-quiet">
                any time
              </Link>
              .
            </p>
          </div>
        </div>

        <LeadForm variant="demo" />
      </section>

      <CtaBand
        eyebrow="Prefer to look yourself?"
        title="Create a workspace instead"
        body="The onboarding takes about ten minutes and shows you the role model, invitation flow and audit log before you talk to anyone."
      />
    </>
  );
}
