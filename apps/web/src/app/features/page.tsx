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
        phase: 'Phase 2',
        live: false,
        body: 'One ordered list: calls due now, follow-ups at risk, new leads assigned to you, replies waiting.',
        points: ['Priority score explains itself in one line', 'Nothing undated, nothing unowned'],
      },
      {
        name: 'Leads and pipeline',
        phase: 'Phase 2',
        live: false,
        body: 'Lead records with source, owner, stage history and a timeline every handover can read.',
        points: ['Stages configured per organization', 'Duplicate detection on phone number'],
      },
      {
        name: 'Call queue and wrap-up',
        phase: 'Phase 2',
        live: false,
        body: 'A dial-first queue with a 20-second structured wrap-up: outcome, next commitment, one note.',
        points: [
          'Click-to-dial with the number normalized to E.164',
          'No-call and busy outcomes tracked separately',
        ],
      },
      {
        name: 'Follow-ups and tasks',
        phase: 'Phase 3',
        live: false,
        body: 'Time-bound follow-ups that survive a shift change, plus personal tasks with reminders.',
        points: [
          'Sequences with quiet hours in IST',
          'Overdue work escalates to the lead, not the bin',
        ],
      },
    ],
  },
  {
    title: 'The manager’s view',
    note: 'Control without theatre.',
    modules: [
      {
        name: 'Distribution rules',
        phase: 'Phase 3',
        live: false,
        body: 'Round-robin, least-open-lead, and skill or region weighting — versioned so you can see who changed what.',
        points: [
          'Rules are reviewable, not vibes',
          'New agent ramp: cap share for a defined window',
        ],
      },
      {
        name: 'Reports',
        phase: 'Phase 3',
        live: false,
        body: 'Team and agent performance on call volume, reach, follow-up keeping and conversion by stage.',
        points: [
          'Cut-offs on the organization’s working hours',
          'Exports carry the same numbers the agent sees',
        ],
      },
      {
        name: 'QA rubrics and disputes',
        phase: 'Phase 5',
        live: false,
        body: 'Versioned scoring rubrics, blind calibration samples, and an agent dispute path with a written decision.',
        points: [
          'A score without a rubric version is not shown',
          'Disputes change the record, not a spreadsheet',
        ],
      },
      {
        name: 'Incentive tracking',
        phase: 'Phase 6',
        live: false,
        body: 'Payout rules as configuration with an effective date, so an agent can see exactly how their month computed.',
        points: [
          'Rules cannot be edited retroactively',
          'Every payout line traces to a rule version',
        ],
      },
    ],
  },
  {
    title: 'Getting leads in',
    note: 'Capture first, then the phone.',
    modules: [
      {
        name: 'CSV and Excel import',
        phase: 'Phase 2',
        live: false,
        body: 'Column mapping, validation, dedupe and a downloadable error report on every row it refused.',
        points: [
          'Phone numbers normalized per destination country',
          'Errors are rows you can fix, not a log file',
        ],
      },
      {
        name: 'Website forms and webhooks',
        phase: 'Phase 2',
        live: false,
        body: 'Signed inbound API plus an embeddable form snippet that lands leads in a chosen source.',
        points: ['Replay protection on every webhook', 'Source attribution kept on the lead'],
      },
      {
        name: 'Ad-platform leads',
        phase: 'Phase 6',
        live: false,
        body: 'Meta and Google lead adapters. The interfaces are designed; access is not yet verified.',
        points: [
          'We publish status, not availability we do not have',
          'See the integrations page for honest labels',
        ],
      },
      {
        name: 'Email',
        phase: 'Phase 6',
        live: false,
        body: 'Gmail and Microsoft 365 connections, template sends with manual approval, and reply threading.',
        points: ['No bulk cold sending', 'Templates need a human approve per campaign'],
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
        body: 'Actor, action, target and a request id for the changes that matter — readable by owners, admins and reviewers.',
        points: ['Paginated, filterable, exportable on Scale', 'Never contains raw phone numbers'],
      },
      {
        name: 'Retention controls',
        phase: 'Phase 1',
        live: true,
        body: 'Set how long recordings, transcripts and messages are kept before they are deleted by policy.',
        points: [
          'Defaults favour the shorter window',
          'Changes are audited with the old and new value',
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
        lede="This page doubles as our build map. Cards marked live are running in Phase 1; everything else carries the phase that ships it, because a feature you cannot verify is a feature you should not be sold."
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
          Custom roles are a Phase 2 item. Until then a role is one of these six, and the matrix
          above is what the server checks on every request.
        </p>
      </section>

      <CtaBand
        eyebrow="Try the foundation"
        title="Phase 1 is usable today"
        body="Create an organization, invite your team, and watch the onboarding, roles and audit log work on real data. The calling modules land on top of it in Phase 2."
      />
    </>
  );
}
