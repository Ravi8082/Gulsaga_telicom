// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, CircleDashed, MinusCircle } from 'lucide-react';
import {
  ONBOARDING_STEPS,
  ONBOARDING_STEP_COPY,
  PERMISSIONS,
  type OnboardingStep,
  translate,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateError, StateLoading } from '@/components/app/state';
import { useOrganization, useRetention } from '@/lib/org';
import { useSession } from '@/lib/session';
import { useClientLocale } from '@/lib/use-client-locale';

export default function MyDayPage() {
  const locale = useClientLocale();
  const session = useSession();
  const org = useOrganization(Boolean(session.data?.activeOrganization));
  const retention = useRetention(org.data !== undefined);

  if (session.isPending) return <StateLoading />;
  if (session.error) return <StateError error={session.error} onRetry={() => session.refetch()} />;

  const me = session.data;
  if (!me?.activeOrganization) return null;

  const setup = org.data?.onboarding;
  const pending = ONBOARDING_STEPS.filter(
    (step) => !(setup?.completed.includes(step) || setup?.skipped.includes(step)),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${translate(locale, 'nav.myDay')} · ${me.activeOrganization.name}`}
        description={`Signed in as ${me.user.email}. Your role in this workspace is ${me.activeOrganization.roleKey}.`}
        actions={
          me.activeOrganization.setupComplete ? null : (
            <Link href="/app/onboarding" className="btn-primary btn-sm">
              {translate(locale, 'app.continueSetup')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )
        }
      />

      <div className="rounded-2xl border border-line bg-raised/60 p-6">
        <p className="eyebrow">{translate(locale, 'app.setupProgress')}</p>
        <div className="mt-4 flex items-center gap-4">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{
                width: `${Math.round(
                  (((setup?.completed.length ?? 0) + (setup?.skipped.length ?? 0)) /
                    ONBOARDING_STEPS.length) *
                    100,
                )}%`,
              }}
            />
          </div>
          <p className="text-xs tabular-nums text-muted">
            {(setup?.completed.length ?? 0) + (setup?.skipped.length ?? 0)}/
            {ONBOARDING_STEPS.length}
          </p>
        </div>

        <ul className="mt-6 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
          {ONBOARDING_STEPS.map((step: OnboardingStep) => {
            const done = setup?.completed.includes(step);
            const skipped = setup?.skipped.includes(step);
            const copy = ONBOARDING_STEP_COPY[step];
            const Icon = done ? CheckCircle2 : skipped ? MinusCircle : CircleDashed;
            return (
              <li key={step} className="flex items-start gap-3 bg-paper/70 px-4 py-3">
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${done ? 'text-accent' : skipped ? 'text-muted' : 'text-warm'}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{copy.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    {done ? 'Done' : skipped ? 'Skipped for now' : copy.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>

        {pending.length > 0 ? (
          <p className="mt-4 text-xs leading-relaxed text-muted">
            {pending.length} step{pending.length === 1 ? '' : 's'} still open. You can finish them
            from the onboarding screen at any time — nothing is lost if you leave.
          </p>
        ) : (
          <p className="mt-4 text-xs leading-relaxed text-accent">
            Setup is complete. Leads, the pipeline board and CSV import are live.
          </p>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="What your team can do today"
          description="Leads, pipeline, CSV import, roles, invitations and the audit log are all live."
        >
          <ul className="space-y-3 text-sm leading-relaxed text-ink/85">
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>
                Work the day&apos;s leads —{' '}
                <Link href="/app/leads" className="link-quiet">
                  leads
                </Link>{' '}
                and the{' '}
                <Link href="/app/pipeline" className="link-quiet">
                  pipeline board
                </Link>
                .
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>
                Bring a list in from a spreadsheet —{' '}
                <Link href="/app/import" className="link-quiet">
                  CSV import
                </Link>
                .
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>
                Invite managers, leads, agents and QA reviewers —{' '}
                <Link href="/app/members" className="link-quiet">
                  members
                </Link>
                .
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>
                Check who changed what —{' '}
                {me.permissions.includes(PERMISSIONS.AUDIT_VIEW) ? (
                  <Link href="/app/audit" className="link-quiet">
                    audit log
                  </Link>
                ) : (
                  'audit log (needs the audit permission)'
                )}
                .
              </span>
            </li>
          </ul>
        </Panel>

        <Panel
          title={`${translate(locale, 'app.notBuiltYet')}: the call queue`}
          description="Coming next"
        >
          <p className="text-sm leading-relaxed text-muted">
            The call queue will sort due and overdue follow-ups into one dialling list, with
            reminders and conversation sync after it. Until then, sort leads by next follow-up and
            use the due-today and overdue counts to plan the day.
          </p>
          <Link href="/app/leads" className="btn-secondary btn-sm mt-5">
            Open leads
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Workspace">
          <dl className="space-y-2.5 text-sm">
            <Row label="Name" value={org.data?.name ?? me.activeOrganization.name} />
            <Row label="Address" value={`/${org.data?.slug ?? me.activeOrganization.slug}`} />
            <Row label="Business" value={org.data?.businessType ?? '—'} />
            <Row label="Team size" value={org.data?.teamSize ?? '—'} />
            <Row label="Time zone" value={org.data?.timezone ?? 'Asia/Kolkata'} />
          </dl>
        </Panel>

        <Panel
          title="Retention"
          description={
            me.permissions.includes(PERMISSIONS.ORG_MANAGE)
              ? 'Change these in settings. Every edit is audited.'
              : 'Owners and admins can change these.'
          }
        >
          {retention.isPending ? (
            <StateLoading />
          ) : retention.error ? (
            <StateError error={retention.error} onRetry={() => retention.refetch()} />
          ) : (
            <dl className="space-y-2.5 text-sm">
              <Row label="Recordings" value={`${retention.data?.recordingDays ?? '—'} days`} />
              <Row label="Transcripts" value={`${retention.data?.transcriptDays ?? '—'} days`} />
              <Row label="Messages" value={`${retention.data?.messageDays ?? '—'} days`} />
              <Row
                label="Leads"
                value={
                  retention.data?.leadDays
                    ? `${retention.data.leadDays} days`
                    : 'Kept until deleted'
                }
              />
            </dl>
          )}
        </Panel>

        <Panel
          title="Pipeline"
          description="Stages you named during onboarding, live on the pipeline board."
        >
          {org.data?.onboarding.pipelineStages.length ? (
            <>
              <ul className="flex flex-wrap gap-2">
                {org.data.onboarding.pipelineStages.map((stage) => (
                  <li key={stage} className="chip">
                    {stage}
                  </li>
                ))}
              </ul>
              <Link href="/app/pipeline" className="btn-secondary btn-sm mt-4">
                Open the board
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </>
          ) : (
            <p className="text-sm leading-relaxed text-muted">
              No stages yet.{' '}
              <Link href="/app/onboarding" className="link-quiet">
                Set them up
              </Link>
              .
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-2 last:border-0 last:pb-0">
      <dt className="text-xs uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd className="truncate text-right font-medium text-ink">{value}</dd>
    </div>
  );
}
