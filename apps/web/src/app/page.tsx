// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { ArrowRight, BadgeCheck, EyeOff, Scale, Users } from 'lucide-react';
import { CtaBand } from '@/components/marketing/cta-band';
import { FaqList } from '@/components/marketing/faq-list';
import { MyDayPreview, WrapUpPreview } from '@/components/marketing/my-day-preview';
import { NumberedSection } from '@/components/marketing/numbered-section';
import { PLANS, TRIAL_DAYS } from '@vaani/shared';

const FACTS = [
  {
    title: 'Tenant isolation in the database',
    body: 'Every tenant table has PostgreSQL row-level security. A query without an organization context returns nothing — it does not guess.',
    state: 'Live today',
  },
  {
    title: 'argon2id passwords, lockout on repeat failures',
    body: 'Hashing with argon2id, short-lived access tokens in httpOnly cookies, rotating refresh tokens with reuse detection.',
    state: 'Live today',
  },
  {
    title: 'An audit trail owners can read',
    body: 'Who changed a role, moved a lead owner, or edited retention — recorded with the acting user and the organization.',
    state: 'Live today',
  },
  {
    title: 'English and हिंदी in one build',
    body: 'Interface strings ship in both languages, with light and dark themes and visible focus states on every control.',
    state: 'Live today',
  },
];

const PROBLEMS = [
  {
    title: 'Leads die in a spreadsheet nobody owns',
    body: 'Two campaigns, a WhatsApp group of screenshots, and a shared Excel file. By the time someone calls, three other agents already did.',
  },
  {
    title: 'Follow-ups live in memory',
    body: '“I’ll call him back on Friday” survives one shift change. The agent who promised it is often not the agent who logs in next.',
  },
  {
    title: 'Incentives feel arbitrary',
    body: 'Rules change mid-month, the sheet is a black box, and the team stops believing the number on the board. Trust costs more than the payout.',
  },
];

const FAIRNESS = [
  {
    icon: EyeOff,
    title: 'No ambient surveillance',
    body: 'No keystroke logging, no webcam snapshots, no “activity score” built from mouse movement. We measure outcomes a manager can defend.',
  },
  {
    icon: Scale,
    title: 'Distribution you can explain',
    body: 'A campaign is split round-robin or kept with current owners, chosen once at start, and every transition is audited with the assigned count.',
  },
  {
    icon: Users,
    title: 'Scoring a human reviews',
    body: 'QA is a fixed six-item rubric a person scores, visible with the call history. AI transcription stays off until a provider is configured.',
  },
];

const ROADMAP = [
  { label: 'Organizations, roles & audit', phase: 'Phase 1 · live' },
  { label: 'Authentication and onboarding', phase: 'Phase 1 · live' },
  { label: 'Leads, pipeline, call queue', phase: 'Phases 2–3 · live' },
  { label: 'CSV import and webhooks', phase: 'Phase 2 · live' },
  { label: 'Android app for the floor', phase: 'Phase 3 · live' },
  { label: 'Dashboards, follow-up email, campaigns', phase: 'Phases 3–4 · live' },
  { label: 'Call recording and consent checkbox', phase: 'Phase 3 · live' },
  { label: 'QA scorecards', phase: 'Phase 4 · live' },
  { label: 'Hosted lead forms and tenant API keys', phase: 'Phases 5–6 · live' },
  { label: 'AI transcripts and summaries', phase: 'Phase 4 · provider off' },
  { label: 'Email sync and templates', phase: 'Phase 6' },
  { label: 'Incentive rules engine', phase: 'Phase 6 · live (estimates only)' },
  { label: 'WhatsApp Business platform', phase: 'Phase 6' },
  { label: 'Self-serve billing', phase: 'Phase 7' },
];

const HOME_FAQ = [
  {
    question: 'Is Vaani CRM a finished product I can buy today?',
    answer: `Not all of it, and this page says which parts. Live today: authentication, organizations and roles, leads and pipeline, CSV import, the Android call queue and call-log sync, dashboards, follow-up email, campaign distribution, QA scorecards, webhooks, tenant API keys, hosted lead forms and incentive estimates from versioned rules. Not live: AI transcription until a provider is configured, WhatsApp and SMS sending, cloud telephony, payroll payouts, ad-platform lead capture and self-serve billing. The build map on the features page carries a phase on every module.`,
  },
  {
    question: 'Why per-seat pricing instead of per-number or per-minute?',
    answer:
      'Per-number pricing punishes teams that buy leads in bulk, and per-minute pricing punishes long conversations that actually close deals. A seat is the unit your floor already plans around, so the invoice matches the roster.',
  },
  {
    question: 'What happens to my data if we stop using it?',
    answer:
      'Retention windows for recordings, transcripts and follow-up messages are configurable per organization and enforced by a scheduled sweep; deleting an expired transcript removes its derived summary too. Lead CSV export respects the same role scope as the list. Audit rows are kept for the organization’s lifetime because accountability has no natural expiry.',
  },
  {
    question: 'Do you record calls without telling the customer?',
    answer:
      'We do not build features that hide recording from the other party. Recordings are accepted only with an explicit consent checkbox, stored per organization with a retention window, and a scheduled sweep deletes them. That checkbox records a click; it is not a substitute for the call-recording notice Indian law requires you to give.',
  },
  {
    question: 'Do you support Hindi?',
    answer:
      'The interface ships in English and हिंदी from the first screen, including navigation, empty states and errors. Longer marketing pages are English-first while the product language set settles.',
  },
];

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-32 top-10 h-[26rem] w-[26rem] rounded-full bg-warm-soft/70 blur-3xl"
        />
        <div className="container-page relative grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="chip">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
              India-first · 5 to 200 agents
            </p>
            <h1 className="mt-6 text-display-xl">
              Your floor runs on calls.
              <span className="block text-muted">Your CRM should keep the ledger.</span>
            </h1>
            <p className="lede mt-6 max-w-xl">
              Vaani CRM gives Indian telecalling teams one honest place for leads, follow-ups and
              incentives — with fair distribution written into the rules, and no surveillance bolted
              on to “monitor” your agents.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn-primary">
                Start the {TRIAL_DAYS}-day trial
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/demo" className="btn-secondary">
                Book a walkthrough
              </Link>
            </div>
            <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <BadgeCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                No card required during the pilot
              </span>
              <span>Prices in INR, excluding GST</span>
              <span>English + हिंदी</span>
            </p>
          </div>

          <MyDayPreview />
        </div>
      </section>

      <section className="container-page py-14">
        <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((fact) => (
            <article key={fact.title} className="bg-raised/80 p-6">
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-accent">
                {fact.state}
              </p>
              <h2 className="mt-3 font-display text-lg leading-snug">{fact.title}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-muted">{fact.body}</p>
            </article>
          ))}
        </div>
      </section>

      <NumberedSection
        index="01"
        label="The problem"
        title="The handover tax"
        body="Most Indian calling floors lose deals between shifts, not during them. Every hour a lead waits, its value halves."
      >
        <ul className="space-y-px overflow-hidden rounded-2xl border border-line bg-line">
          {PROBLEMS.map((problem, index) => (
            <li key={problem.title} className="flex gap-5 bg-raised/80 p-6">
              <span className="font-display text-2xl leading-none text-muted/40">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div>
                <h3 className="font-display text-xl leading-snug">{problem.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{problem.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </NumberedSection>

      <NumberedSection
        index="02"
        label="The agent's day"
        title="The twenty seconds after the call"
        body="A CRM dies in the wrap-up. If recording what happened takes a minute of typing, agents write nothing, and every report downstream is fiction. So the form is four taps and one note."
        className="border-y border-line bg-raised/40"
        aside={
          <Link href="/features" className="btn-secondary btn-sm">
            See the full build map
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      >
        <div className="space-y-6">
          <WrapUpPreview />
          <dl className="grid gap-4 sm:grid-cols-3">
            {[
              {
                term: 'Due, not “someday”',
                def: 'Follow-ups carry a time, a reason and an owner.',
              },
              {
                term: 'Context in one line',
                def: 'Source, last outcome, next commitment — before you dial.',
              },
              {
                term: 'Wrap-up in 20 seconds',
                def: 'Structured outcome, next step, and one note. Not an essay.',
              },
            ].map((item) => (
              <div key={item.term} className="rounded-xl border border-line bg-paper p-4">
                <dt className="text-sm font-semibold text-ink">{item.term}</dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-muted">{item.def}</dd>
              </div>
            ))}
          </dl>
        </div>
      </NumberedSection>

      <NumberedSection
        index="03"
        label="Fair by design"
        title="Accountability is not the same as spying"
        body="Sales floors are watched badly. We build the opposite: measurement a manager can defend out loud, to the agent whose name it has on it."
      >
        <ul className="space-y-5">
          {FAIRNESS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="card-surface flex gap-4 p-6">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-accent/25 bg-accent/10 text-accent">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-display text-xl leading-snug">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{item.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </NumberedSection>

      <NumberedSection
        index="04"
        label="What actually exists"
        title="A build map, not a feature wish-list"
        body="Each module carries the phase that ships it. If we have not verified it, we do not claim it."
        className="border-y border-line bg-raised/40"
        aside={
          <p className="max-w-sm text-xs leading-relaxed text-muted">
            Integrations such as IndiaMART or JustDial are labelled “awaiting access” on the{' '}
            <Link href="/integrations" className="link-quiet">
              integrations page
            </Link>{' '}
            until we hold credentials and have tested a real sync.
          </p>
        }
      >
        <ul className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
          {ROADMAP.map((item) => (
            <li
              key={item.label}
              className="flex items-center justify-between gap-4 bg-raised/80 px-5 py-4"
            >
              <span className="text-sm text-ink/85">{item.label}</span>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.1em] ${
                  item.phase.includes('live')
                    ? 'border-accent/30 bg-accent/10 text-accent-strong'
                    : 'border-line bg-paper text-muted'
                }`}
              >
                {item.phase}
              </span>
            </li>
          ))}
        </ul>
      </NumberedSection>

      <section className="container-page py-16 sm:py-24">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow">Pricing</p>
            <h2 className="mt-3 text-display-md">Priced per seat, in rupees</h2>
            <p className="lede mt-3 max-w-xl text-base">
              Four plans, one rule: the invoice matches the roster. {TRIAL_DAYS} days free, no card
              during the pilot.
            </p>
          </div>
          <Link href="/pricing" className="btn-secondary btn-sm shrink-0">
            Compare all plans
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => (
            <div
              key={plan.key}
              className="flex flex-col rounded-2xl border border-line bg-raised/80 p-6"
            >
              <h3 className="font-display text-xl">{plan.name}</h3>
              <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted">{plan.tagline}</p>
              <p className="mt-5 font-display text-2xl">
                {plan.priceMonthlyPerSeatInr === null
                  ? 'Custom'
                  : `₹${plan.priceMonthlyPerSeatInr.toLocaleString('en-IN')}`}
                {plan.priceMonthlyPerSeatInr !== null ? (
                  <span className="ml-1 text-xs font-sans font-medium text-muted">/agent/mo</span>
                ) : null}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="container-page pb-8">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow">Questions</p>
            <h2 className="mt-3 text-display-md">Asked often enough to answer here</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Something missing?{' '}
              <Link href="/contact" className="link-quiet">
                Write to us
              </Link>{' '}
              and a person replies.
            </p>
          </div>
          <FaqList items={HOME_FAQ} />
        </div>
      </section>

      <CtaBand />
    </>
  );
}
