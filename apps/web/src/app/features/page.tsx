// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { CtaBand } from '@/components/marketing/cta-band';
import { PageHero } from '@/components/marketing/page-hero';
import {
  PERMISSION_LABELS,
  ROLE_LABELS,
  SYSTEM_ROLES,
  permissionsForRole,
  type Permission,
  type SystemRole,
} from '@vaani/shared';

interface Module {
  name: string;
  phase: string;
  live: boolean;
  body: string;
  points: string[];
}

const GROUPS: { title: string; note: string; modules: Module[] }[] = [
  {
    title: 'The floor',
    note: 'What an agent touches eight hours a day.',
    modules: [
      {
        name: 'My Day',
        phase: 'Phase 3',
        live: true,
        body: 'One ordered queue: overdue follow-ups first, then today, then what is coming. Calls, connect rate and talk time for the signed-in agent.',
        points: ['Priority order is explained on the page', 'Nothing undated, nothing unowned'],
      },
      {
        name: 'Tasks and reminders',
        phase: 'Phase 5',
        live: true,
        body: 'A task has a title, a due time, a priority and optionally a lead. It shows on My Day and on the lead, and can be completed from the web app or the Android Tasks tab.',
        points: [
          'Overdue, today and upcoming are counted separately',
          'Completing a task is recorded in the audit log',
        ],
      },
      {
        name: 'Leads and pipeline',
        phase: 'Phase 2',
        live: true,
        body: 'Lead records with source, owner, stage history and a timeline every handover can read, plus a drag-free pipeline board.',
        points: [
          'Duplicate phone numbers refused within an organization',
          'Role scope decides whose leads you see',
        ],
      },
      {
        name: 'Call queue and wrap-up',
        phase: 'Phase 3',
        live: true,
        body: 'The Android app reads the device call log, the server keeps only calls to your own leads, and the agent records the outcome and next step.',
        points: [
          'One-tap dial from the handset dialler',
          'No-call and busy outcomes tracked separately',
        ],
      },
      {
        name: 'Follow-up email',
        phase: 'Phase 4',
        live: true,
        body: 'Send an email to the address stored on the lead, then see its real delivery result on the lead timeline and in the outbox.',
        points: [
          'No recipient field, so the endpoint cannot be used as an open relay',
          'WhatsApp and SMS are refused until a provider is connected',
        ],
      },
    ],
  },
  {
    title: 'The manager’s view',
    note: 'Control without theatre.',
    modules: [
      {
        name: 'Campaign distribution',
        phase: 'Phase 4',
        live: true,
        body: 'Pick an audience and a set of agents, then start once: leads are split round-robin or kept with their current owner.',
        points: [
          'Every transition is audited with the assigned count',
          'Metrics come from calls actually placed, not stored counters',
        ],
      },
      {
        name: 'Reports',
        phase: 'Phase 3',
        live: true,
        body: 'Team and Operations views over calls, connect rate, talk time, follow-ups, a stage funnel and a daily trend in the workspace timezone.',
        points: [
          'Names, phones and notes never appear in the usage digest',
          'Lead CSV export respects the same role scope as the list',
        ],
      },
      {
        name: 'QA scorecards',
        phase: 'Phase 4',
        live: true,
        body: 'A human reviewer scores a call against a fixed six-item rubric with a 0–100 total and written notes.',
        points: [
          'One review per call, visible with the call history',
          'Versioned rubrics, calibration samples and disputes are not built',
        ],
      },
      {
        name: 'Incentive tracking',
        phase: 'Phase 6',
        live: true,
        body: 'Versioned rules turn connected calls, talk minutes and won leads into a rupee estimate an agent can see for any period. Nothing is paid out.',
        points: [
          'Every change adds a version; saved versions cannot be edited or deleted',
          'A version applies from its effective date and earlier periods keep theirs',
          'Estimates are computed on request — there is no payout or ledger entry',
        ],
      },
    ],
  },
  {
    title: 'Getting leads in',
    note: 'Capture first, then the phone.',
    modules: [
      {
        name: 'CSV import',
        phase: 'Phase 2',
        live: true,
        body: 'Map columns, preview validation in the browser, then commit server-side with per-organization phone dedupe.',
        points: [
          'Invalid rows are shown before anything is written',
          'A single import is capped at 2,000 rows per batch',
        ],
      },
      {
        name: 'Hosted lead forms',
        phase: 'Phase 6',
        live: true,
        body: 'Create a form in the workspace, paste one embed line on your site, and enquiries arrive as leads in the stage and owner you chose.',
        points: [
          'Duplicate phone numbers are not duplicated; the attempt is logged',
          'A honeypot and per-network rate limits soak up bot traffic',
        ],
      },
      {
        name: 'Outbound webhooks',
        phase: 'Phase 5',
        live: true,
        body: 'Signed HMAC-SHA256 lead events delivered from a durable outbox with retries, and signing secrets encrypted at rest.',
        points: [
          'Failed deliveries are retried with backoff instead of vanishing',
          'The delivery queue, replay and secret rotation sit in Settings',
        ],
      },
      {
        name: 'Meta and Google lead ads',
        phase: 'Phase 6',
        live: false,
        body: 'Adapter interface is designed, but Meta and Google app access has not been verified, so no sync runs.',
        points: [
          'We publish status, not availability we do not have',
          'See the integrations page for honest labels',
        ],
      },
      {
        name: 'Email and WhatsApp conversations',
        phase: 'Phase 6',
        live: false,
        body: 'Gmail and Microsoft 365 connections, template sends with manual approval, reply threading, and WhatsApp sending.',
        points: [
          'Follow-up email alone is live today',
          'WhatsApp and SMS need a provider before they can send',
        ],
      },
    ],
  },
  {
    title: 'The admin surface',
    note: 'Shipped now, and the reason the rest is safe to build on.',
    modules: [
      {
        name: 'Organizations and onboarding',
        phase: 'Phase 1',
        live: true,
        body: 'Create a workspace, verify email, describe the floor, set stages and working hours — ten steps, skippable where skipping is honest.',
        points: [
          'Verified email required before creating an organization',
          'Onboarding progress is saved, not lost on refresh',
        ],
      },
      {
        name: 'Roles and permissions',
        phase: 'Phase 1',
        live: true,
        body: 'Six system roles with an explicit permission matrix enforced in the API, per route, per organization.',
        points: ['Owners cannot be changed by an admin', 'Agents cannot see a colleague’s leads'],
      },
      {
        name: 'Members and invitations',
        phase: 'Phase 1',
        live: true,
        body: 'Invite by email with a seven-day token, suspend and restore, change roles without losing history.',
        points: [
          'Suspension revokes active sessions',
          'Invitation accept joins the right organization only',
        ],
      },
      {
        name: 'Audit log',
        phase: 'Phase 1',
        live: true,
        body: 'Actor, action, target and a request id for the changes that matter — readable by owners and admins.',
        points: ['Paginated and filterable', 'CSV export of the audit trail is not built'],
      },
      {
        name: 'Retention controls',
        phase: 'Phase 4',
        live: true,
        body: 'Set how long recordings and follow-up messages are kept before the scheduled sweep deletes them.',
        points: [
          'Defaults favour the shorter window',
          'Recording, message and transcript windows are all enforced by the sweep',
        ],
      },
    ],
  },
];

const IMPORTANT: Permission[] = [
  'leads.view.own',
  'leads.view.team',
  'leads.view.all',
  'leads.assign',
  'members.invite',
  'members.manage',
  'audit.view',
  'qa.review',
  'reports.view',
  'billing.manage',
  'data.delete',
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        eyebrow="Product"
        title="A call-led CRM, module by module"
        lede="This page doubles as our build map. Cards marked live are running in this repository and covered by its test suite; everything else carries the phase it is planned for, because a feature you cannot verify is a feature you should not be sold."
      >
        <div className="flex flex-wrap gap-3">
          <Link href="/pricing" className="btn-primary btn-sm">
            See pricing
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link href="/security" className="btn-secondary btn-sm">
            How it is secured
          </Link>
        </div>
      </PageHero>

      {GROUPS.map((group) => (
        <section key={group.title} className="container-page py-14">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-5">
            <h2 className="font-display text-display-md">{group.title}</h2>
            <p className="text-sm text-muted">{group.note}</p>
          </div>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {group.modules.map((module) => (
              <article
                key={module.name}
                className="flex flex-col rounded-2xl border border-line bg-raised/80 p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <h3 className="font-display text-xl leading-snug">{module.name}</h3>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.1em] ${
                      module.live
                        ? 'border-accent/30 bg-accent/10 text-accent-strong'
                        : 'border-line bg-paper text-muted'
                    }`}
                  >
                    {module.live ? `${module.phase} · live` : module.phase}
                  </span>
                </div>
                <p className="mt-2.5 text-sm leading-relaxed text-muted">{module.body}</p>
                <ul className="mt-4 space-y-1.5">
                  {module.points.map((point) => (
                    <li key={point} className="flex gap-2 text-xs leading-relaxed text-ink/75">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent"
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section className="container-page py-14">
        <h2 className="text-display-md">Who can do what</h2>
        <p className="lede mt-3 max-w-2xl text-base">
          Generated from the permission matrix the API enforces today — not a marketing diagram.
        </p>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <caption className="sr-only">System roles and their permissions</caption>
            <thead>
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className="py-3 pr-4 text-xs font-semibold uppercase tracking-[0.14em] text-muted"
                >
                  Permission
                </th>
                {SYSTEM_ROLES.map((role) => (
                  <th key={role} scope="col" className="px-3 py-3">
                    <span className="block font-display text-base font-medium">
                      {ROLE_LABELS[role as SystemRole].en}
                    </span>
                    <span className="mt-0.5 block text-[0.65rem] font-normal text-muted">
                      {ROLE_LABELS[role as SystemRole].hi}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {IMPORTANT.map((permission) => (
                <tr key={permission}>
                  <th scope="row" className="py-3 pr-4 font-normal text-ink/85">
                    {PERMISSION_LABELS[permission]}
                  </th>
                  {SYSTEM_ROLES.map((role) => {
                    const has = permissionsForRole(role).includes(permission);
                    return (
                      <td key={role} className="px-3 py-3">
                        {has ? (
                          <span className="inline-flex items-center gap-1.5 text-accent">
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
                            <span className="sr-only">Allowed</span>
                          </span>
                        ) : (
                          <span className="text-muted/50" aria-hidden="true">
                            —
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          Custom roles are not built yet. Until they are, a role is one of these six, and the matrix
          above is what the server checks on every request.
        </p>
      </section>

      <CtaBand
        eyebrow="Try it on your own leads"
        title="The core floor is live"
        body="Create an organization, invite your team, import a CSV and call from the Android app. Calls, follow-up email, campaigns and QA scorecards run on real data; everything priced as later is marked on this page."
      />
    </>
  );
}
