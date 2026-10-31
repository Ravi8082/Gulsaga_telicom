// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { Mail, ShieldAlert } from 'lucide-react';
import { LeadForm } from '@/components/marketing/lead-form';
import { PageHero } from '@/components/marketing/page-hero';
import { CONTACT_EMAIL, PRIVACY_EMAIL, SECURITY_EMAIL } from '@/lib/site';

const CHANNELS = [
  {
    label: 'General and sales',
    email: CONTACT_EMAIL,
    note: 'Plans, pilots, feature requests, procurement paperwork.',
  },
  {
    label: 'Privacy and data requests',
    email: PRIVACY_EMAIL,
    note: 'Access, correction, deletion, and questions about what we hold about you.',
  },
  {
    label: 'Security disclosure',
    email: SECURITY_EMAIL,
    note: 'Report a vulnerability. Please do not post it publicly before we have had time to fix it.',
  },
];

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Talk to a person who builds this"
        lede="No support portal, no ticket queue theatre. Messages land with the small team writing this software, and we answer within one working day."
      />

      <section className="container-page grid gap-10 py-12 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <h2 className="font-display text-2xl">Direct addresses</h2>
          <ul className="mt-6 space-y-4">
            {CHANNELS.map((channel) => (
              <li key={channel.label} className="card-surface p-5">
                <p className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted">
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  {channel.label}
                </p>
                <p className="mt-2 break-all font-display text-lg">{channel.email}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{channel.note}</p>
              </li>
            ))}
          </ul>

          <div className="mt-8 rounded-xl border border-warm/40 bg-warm-soft/40 p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Please do not send
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink/80">
              Passwords, API keys, customer phone numbers, call recordings or health data. If your
              question needs that context, describe the shape of the problem instead — we can ask
              for specifics through a controlled channel.
            </p>
          </div>

          <p className="mt-6 text-sm leading-relaxed text-muted">
            Already a user and something broke? Use the address your invitation came from, and
            mention your organization name so we can look at the right workspace.
          </p>
        </div>

        <LeadForm variant="contact" />
      </section>

      <section className="container-page pb-16">
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/help" className="link-quiet">
            Help center
          </Link>
          <Link href="/security" className="link-quiet">
            Security posture
          </Link>
          <Link href="/legal/privacy" className="link-quiet">
            Privacy notice
          </Link>
          <Link href="/demo" className="link-quiet">
            Book a walkthrough
          </Link>
        </div>
      </section>
    </>
  );
}
