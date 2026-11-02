// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { CtaBand } from '@/components/marketing/cta-band';
import { FaqList } from '@/components/marketing/faq-list';
import { PageHero } from '@/components/marketing/page-hero';

const GROUPS: { title: string; items: { q: string; a: string }[] }[] = [
  {
    title: 'Account and access',
    items: [
      {
        q: 'I never got the verification email',
        a: 'Check spam, then ask the sender domain to allowlist us. Verification links expire; we can issue a new one from the sign-in screen. If your mail server filters bulk senders, that is usually the cause rather than a delivery bug.',
      },
      {
        q: 'My account is locked',
        a: 'Eight failed attempts locks sign-in for fifteen minutes. It is per account, not per network, so a shared office IP does not lock your colleagues out with you.',
      },
      {
        q: 'I forgot my password',
        a: 'Use the reset link on the sign-in page. Reset tokens expire quickly and a successful reset signs out other active sessions.',
      },
    ],
  },
  {
    title: 'Teams and roles',
    items: [
      {
        q: 'Which role should I give a new joiner?',
        a: 'Agent if they own leads. Team lead if they reassign within their team. Manager if they need every lead and reports. Admin only for someone who changes settings, roles or integrations. Owner is you.',
      },
      {
        q: 'An invitation expired',
        a: 'Invitation tokens last seven days. Resend from the members screen; the old token stops working the moment you revoke it.',
      },
      {
        q: 'Can I suspend someone without deleting their history?',
        a: 'Yes. Suspension blocks sign-in and revokes their active sessions in that workspace, while the audit trail and lead history stay intact.',
      },
    ],
  },
  {
    title: 'Data and privacy',
    items: [
      {
        q: 'Can two teams in one company see each other’s leads?',
        a: 'Isolation is per organization, enforced by row-level security in PostgreSQL. If two teams must not mix, create two organizations. If they should mix, put them in one and use roles.',
      },
      {
        q: 'How long is a call recording kept?',
        a: 'You choose, per organization, in retention settings — recordings, transcripts and message history each have their own window, and the change is recorded in the audit log. Recording and message windows are enforced by a scheduled sweep; the transcript window is stored but has no sweep yet.',
      },
      {
        q: 'Do you log phone numbers?',
        a: 'Application logs keep a hashed IP and a masked value at most. Full numbers live in the tenant tables, not in log files.',
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <>
      <PageHero
        eyebrow="Help"
        title="Answers for the first week"
        lede="The help center grows with the product. It covers accounts, roles, invitations, organizations, data settings, calling and leads; anything missing gets answered by a person."
      />

      {GROUPS.map((group, index) => (
        <section
          key={group.title}
          className={index % 2 === 1 ? 'border-y border-line bg-raised/40 py-12' : 'py-12'}
        >
          <div className="container-page grid gap-8 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2 className="font-display text-display-md">{group.title}</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Not covered here?{' '}
                <Link href="/contact" className="link-quiet">
                  Write to us
                </Link>{' '}
                — one working day.
              </p>
            </div>
            <FaqList items={group.items.map((item) => ({ question: item.q, answer: item.a }))} />
          </div>
        </section>
      ))}

      <section className="container-page py-12">
        <div className="card-surface p-6 sm:p-8">
          <h2 className="font-display text-2xl">Status of this page</h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            Guided product tours, video walkthroughs and per-module documentation are written after
            the modules exist. A help article describing a screen we have not built would be
            fiction, so it is not here yet.
          </p>
          <div className="mt-6 flex flex-wrap gap-4 text-sm">
            <Link href="/features" className="link-quiet">
              Feature build map
            </Link>
            <Link href="/security" className="link-quiet">
              Security
            </Link>
            <Link href="/integrations" className="link-quiet">
              Integration status
            </Link>
          </div>
        </div>
      </section>

      <CtaBand
        eyebrow="Need it now"
        title="Ask a person, get a person"
        body="Tell us the floor you run and where it leaks. The reply comes from whoever wrote the code for that area."
      />
    </>
  );
}
