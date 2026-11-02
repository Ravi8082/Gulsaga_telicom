// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { CtaBand } from '@/components/marketing/cta-band';
import { PageHero } from '@/components/marketing/page-hero';
import { CONTACT_EMAIL, SECURITY_EMAIL } from '@/lib/site';

const CONTROLS: { area: string; control: string; state: 'live' | 'planned' }[] = [
  {
    area: 'Passwords',
    control:
      'argon2id hashing (19 MiB memory, 2 iterations, parallelism 1). Plaintext passwords are never logged or returned by any endpoint.',
    state: 'live',
  },
  {
    area: 'Sessions',
    control:
      'Short-lived access token in an httpOnly, SameSite cookie; rotating opaque refresh tokens stored only as SHA-256 hashes; reuse of an old token revokes the whole family.',
    state: 'live',
  },
  {
    area: 'Brute force',
    control:
      'Eight failed sign-ins lock the account for fifteen minutes, plus request-level throttling on the API.',
    state: 'live',
  },
  {
    area: 'CSRF',
    control:
      'Double-submit token plus an Origin check on every state-changing request. A request without the header is rejected.',
    state: 'live',
  },
  {
    area: 'Tenant isolation',
    control:
      'PostgreSQL row-level security on every tenant table, with the organization id set inside a transaction. A query with no tenant context returns zero rows rather than all of them.',
    state: 'live',
  },
  {
    area: 'Database roles',
    control:
      'Separate identities for identity data and tenant data. No application role runs as BYPASSRLS.',
    state: 'live',
  },
  {
    area: 'Authorization',
    control:
      'Permission checks run in the API against the member’s role in the active organization, not in the browser.',
    state: 'live',
  },
  {
    area: 'Audit',
    control:
      'Actor, action, target, organization and a request id for privileged changes, readable through the audit log.',
    state: 'live',
  },
  {
    area: 'Logging',
    control:
      'Structured JSON logs with hashed client IPs. Phone numbers are maskable and request bodies are not written to logs.',
    state: 'live',
  },
  {
    area: 'Transport',
    control:
      'TLS between browser and API is provided by the deployment proxy; cookies switch to Secure once served over HTTPS.',
    state: 'planned',
  },
  {
    area: 'Retention',
    control:
      'Per-organization windows for recordings, transcripts and message history, with automatic deletion jobs.',
    state: 'planned',
  },
  {
    area: 'Backups',
    control:
      'Encrypted, restore-tested snapshots with a documented recovery procedure and RPO/RTO targets.',
    state: 'planned',
  },
];

const NOT_CLAIMED = [
  'We are not SOC 2 or ISO 27001 certified, and we do not describe ourselves as “aligned” with them as a substitute for an audit.',
  'No third-party penetration test has been published yet. The first one is scheduled before paid production usage.',
  'Encryption at rest is a property of the infrastructure we deploy on, not something we can promise in code today.',
  'Contractual data residency within India is a Phase 7 procurement item; the pilot runs on our own infrastructure.',
  'The DPDP Act (2023) obligations are drafted into our notices, but the consent and grievance flows are only meaningful once customer data actually enters the product.',
];

export default function SecurityPage() {
  return (
    <>
      <PageHero
        eyebrow="Security & privacy"
        title="What is enforced in code, and what is only a plan"
        lede="A security page that lists adjectives is not a security page. Below is each control, whether it is running in the product today, and the things we explicitly do not claim yet."
      />

      <section className="container-page py-12">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="card-surface p-6 lg:col-span-2">
            <h2 className="font-display text-2xl">Design premise</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              A calling CRM holds someone’s phone number, purchase intent and sometimes their health
              or finances. We treat that as a liability to shrink, not an asset to accumulate.
              Isolation happens in the database rather than in a WHERE clause someone forgot to
              write; privileged actions are recorded rather than trusted; and retention windows
              default to the shorter option.
            </p>
          </div>
          <div className="rounded-2xl border border-accent/30 bg-accent/5 p-6">
            <h2 className="font-display text-xl text-accent-strong">Found something wrong?</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink/80">
              Write to{' '}
              <a
                href={`mailto:${SECURITY_EMAIL}`}
                className="break-all underline decoration-accent/50 underline-offset-4"
              >
                {SECURITY_EMAIL}
              </a>
              . We acknowledge within two working days and ask for a reasonable window before
              anything is public.
            </p>
          </div>
        </div>
      </section>

      <section className="container-page py-12">
        <h2 className="font-display text-display-md">Controls</h2>
        <ul className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-2">
          {CONTROLS.map((item) => (
            <li key={item.control} className="bg-raised/85 p-6">
              <div className="flex items-center justify-between gap-4">
                <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted">
                  {item.area}
                </p>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.1em] ${
                    item.state === 'live'
                      ? 'border-accent/30 bg-accent/10 text-accent-strong'
                      : 'border-line bg-paper text-muted'
                  }`}
                >
                  {item.state === 'live' ? 'Enforced today' : 'Planned'}
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink/85">{item.control}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="container-page py-12">
        <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="font-display text-display-md">What we do not claim</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Saying these are done would be a lie that costs a customer trust later. They will move
              up this list only when they are true.
            </p>
          </div>
          <ul className="space-y-4">
            {NOT_CLAIMED.map((item) => (
              <li key={item} className="flex gap-4 rounded-xl border border-line bg-raised/70 p-5">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger"
                />
                <p className="text-sm leading-relaxed text-ink/85">{item}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="container-page py-12">
        <div className="card-surface p-6 sm:p-8">
          <h2 className="font-display text-2xl">Agent monitoring, deliberately absent</h2>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">
            This is a security decision as much as a product one. Every keystroke logger, screen
            capture on a loop, and ambient microphone read widens the blast radius of a breach and
            gives an employer a file on people who cannot refuse it. We record what a call was
            about, who owned it, and what was promised next — not whether someone’s mouse moved.
            Call recordings are accepted only with an explicit consent checkbox and a retention
            window; that checkbox is evidence of a click, not the call-recording notice Indian law
            requires you to give.
          </p>
          <div className="mt-6 flex flex-wrap gap-4 text-sm">
            <Link href="/legal/privacy" className="link-quiet">
              Privacy notice
            </Link>
            <Link href="/legal/dpa" className="link-quiet">
              Data processing addendum
            </Link>
            <Link href={`/contact`} className="link-quiet">
              Ask about your compliance case ({CONTACT_EMAIL})
            </Link>
          </div>
        </div>
      </section>

      <CtaBand
        eyebrow="Procurement review?"
        title="Ask for the architecture document"
        body="We would rather answer a security questionnaire now than discover it after a deal died. Write in and we will send the current architecture and threat model."
      />
    </>
  );
}
