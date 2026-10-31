// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { CtaBand } from '@/components/marketing/cta-band';
import { NumberedSection } from '@/components/marketing/numbered-section';
import { PageHero } from '@/components/marketing/page-hero';

interface UseCase {
  key: string;
  name: string;
  floor: string;
  breaks: string;
  helps: string[];
  plan: string;
}

const CASES: UseCase[] = [
  {
    key: 'real_estate',
    name: 'Real estate',
    floor:
      'Site-visit leads from two portals plus walk-ins. A property enquiry is worth hours of calling and dies in four days of silence.',
    breaks:
      'The same buyer is called by three agents from three tabs. Nobody knows the last commitment, so the buyer re-hears the same pitch.',
    helps: [
      'Duplicate check on the phone number before a lead is assigned',
      'Stage history that shows the last site visit promised, with a date',
      'Follow-up sequences that survive the agent changing shifts',
    ],
    plan: 'Growth',
  },
  {
    key: 'coaching',
    name: 'Coaching and education',
    floor:
      'Batch-based admissions. Enquiry volume spikes around result dates and deadlines, then goes quiet for six weeks.',
    breaks:
      'Counsellors work from an Excel sheet with fees pasted in the notes column. Fees change; the sheet does not.',
    helps: [
      'Source attribution so you learn which batch of ads actually filled seats',
      'Approval-gated email templates for fee structures — nothing bulk-sent',
      'Reports on enquiry-to-enrolment by programme, not by guess',
    ],
    plan: 'Growth',
  },
  {
    key: 'insurance',
    name: 'Insurance',
    floor:
      'Renewal windows and cross-sell lists. Compliance is not optional, and a wrong promise on a call is expensive.',
    breaks:
      'Script adherence lives in the supervisor’s memory. Disputed calls have no record either way.',
    helps: [
      'QA rubrics with versioned scoring and a dispute path with a written decision',
      'Recording and transcript retention windows set per organization',
      'Audit trail of who changed a lead owner or a retention setting',
    ],
    plan: 'Scale',
  },
  {
    key: 'lending',
    name: 'Lending and finance',
    floor:
      'High-intent leads with documents stuck in a chain: agent, credit team, branch. The lead is “followed up” but the blocker is elsewhere.',
    breaks:
      'Nobody owns the missing document. The lead ages out while three people think someone else called.',
    helps: [
      'Tasks with an owner and a due time, visible to the team lead',
      'Least-open-lead distribution so the burden does not pile on one agent',
      'Outcome-based wrap-ups: what was committed, by whom, when',
    ],
    plan: 'Scale',
  },
  {
    key: 'healthcare',
    name: 'Healthcare',
    floor:
      'Appointment confirmations and package follow-ups. Personal health information rules out casual tooling.',
    breaks:
      'Patient details end up in spreadsheets, WhatsApp threads and a shared calendar that nobody can audit.',
    helps: [
      'Row-level security per organization, and phone numbers masked in logs',
      'Retention defaults that favour the shorter window',
      'Roles that stop a front-desk login from seeing the whole panel',
    ],
    plan: 'Growth',
  },
  {
    key: 'ecommerce',
    name: 'E-commerce and D2C',
    floor:
      'COD confirmations, abandoned carts, and a support desk that overlaps with the sales desk.',
    breaks:
      'Calls confirm an order that was already cancelled, because the CRM and the order board disagree.',
    helps: [
      'Signed webhooks so an external system can be the source of truth',
      'WhatsApp click-to-chat templates instead of unofficial bulk sending',
      'Exportable lead history for reconciliation with order data',
    ],
    plan: 'Growth',
  },
];

export default function UseCasesPage() {
  return (
    <>
      <PageHero
        eyebrow="Use cases"
        title="Six kinds of Indian floor, six different ways it leaks"
        lede="A CRM that ignores how your leads actually arrive is a database with a logo. Here is what we assume about each floor — and where we say we have not built it yet."
      />

      {CASES.map((item, index) => (
        <NumberedSection
          key={item.key}
          index={String(index + 1).padStart(2, '0')}
          label={item.name}
          title={item.floor}
          aside={
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              Suggested plan: {item.plan}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
          className={index % 2 === 1 ? 'border-y border-line bg-raised/40' : undefined}
        >
          <div className="space-y-5">
            <div className="rounded-2xl border border-danger/20 bg-danger/5 p-5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-danger">
                Where it leaks
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink/85">{item.breaks}</p>
            </div>
            <div className="card-surface p-5">
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-accent">
                What Vaani does about it
              </p>
              <ul className="mt-3 space-y-2.5">
                {item.helps.map((help) => (
                  <li key={help} className="flex gap-2.5 text-sm leading-relaxed text-ink/85">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent"
                    />
                    {help}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-muted">
                Availability for each of these is on the{' '}
                <Link href="/features" className="link-quiet">
                  features page
                </Link>
                . Phase 1 gives you the workspace, roles, invitations and audit log behind them.
              </p>
            </div>
          </div>
        </NumberedSection>
      ))}

      <CtaBand
        eyebrow="Your floor is not on this list"
        title="Tell us how your leads actually arrive"
        body="We are choosing the next module by what teams describe to us, not by what a competitor ships."
      />
    </>
  );
}
