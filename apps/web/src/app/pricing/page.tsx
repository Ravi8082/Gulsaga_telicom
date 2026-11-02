// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { CtaBand } from '@/components/marketing/cta-band';
import { FaqList } from '@/components/marketing/faq-list';
import { PageHero } from '@/components/marketing/page-hero';
import { PricingCards } from '@/components/marketing/pricing-cards';
import { TRIAL_DAYS } from '@vaani/shared';

const FAQ = [
  {
    question: 'When can I actually pay you?',
    answer: `Self-serve billing and invoicing ship in Phase 7. During the pilot, trials and plans are provisioned by the team, so nothing is charged by accident. If you want a contract now, use the contact form and we will set it up manually.`,
  },
  {
    question: 'Is GST included in the price?',
    answer:
      'No. Every number on this page is per agent per month, excluding GST. Invoices will show GST separately once billing lands.',
  },
  {
    question: 'What counts as a seat?',
    answer:
      'A person with a login who can own leads or make calls. Viewers who only read reports are not seats; QA reviewers are, because they act on the record.',
  },
  {
    question: 'Can we change plans mid-month?',
    answer:
      'Plans are organizational settings today, and proration rules are written as part of the Phase 7 billing module rather than improvised at support-desk level.',
  },
  {
    question: 'Do AI minutes roll over?',
    answer:
      'No. Growth includes 600 transcription minutes per agent per month and Scale includes 1,200. Minutes are metered per organization, and the usage page shows what has been consumed once the transcription module ships.',
  },
  {
    question: 'Is there a discount for a yearly commitment?',
    answer:
      'Annual pricing is 20% below monthly on every published plan. Below five seats or above two hundred, talk to us.',
  },
];

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        align="center"
        title="Per seat, in rupees, no surprises"
        lede={`Four plans from a two-person floor to a two-hundred-seat operation. Every plan starts with a ${TRIAL_DAYS}-day trial. Seat, storage and AI-minute limits are catalogue values today; enforcement arrives with billing in Phase 7.`}
      />

      <section className="container-page pb-8">
        <PricingCards />
        <p className="mt-5 text-xs leading-relaxed text-muted">
          A plan lists the bundle it is meant to contain. A feature is only claimed as available
          when the{' '}
          <Link href="/features" className="link-quiet">
            build map
          </Link>{' '}
          marks it live.
        </p>
      </section>

      <section className="container-page py-14">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow">Billing questions</p>
            <h2 className="mt-3 text-display-md">The awkward ones, answered</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              If your procurement team needs a paper answer,{' '}
              <Link href="/contact" className="link-quiet">
                ask us for one
              </Link>{' '}
              and it becomes a document, not a chat log.
            </p>
          </div>
          <FaqList items={FAQ} />
        </div>
      </section>

      <CtaBand
        eyebrow="Start small"
        title={`${TRIAL_DAYS} days, no card`}
        body="Create the workspace, invite two people, import a few leads, and see whether the onboarding, role model and call queue fit your floor."
      />
    </>
  );
}
