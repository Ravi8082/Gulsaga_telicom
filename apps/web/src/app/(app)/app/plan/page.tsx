// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { PERMISSIONS, PLANS, TRIAL_DAYS, planByKey, type PlanSummary } from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied, StateError, StateLoading } from '@/components/app/state';
import { usePlan } from '@/lib/org';
import { usePermissions } from '@/lib/session';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function money(value: number | null): string {
  return value === null ? 'Talk to us' : `${inr.format(value)} / seat / month`;
}

export default function PlanPage() {
  const permissions = usePermissions();
  const canView = permissions.has(PERMISSIONS.BILLING_VIEW);
  const plan = usePlan(canView);

  if (!canView) return <StateDenied />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan and trial"
        description="What your workspace is on, what that includes, and what is honest about billing today."
      />

      <Panel title="Current plan">
        {plan.isPending ? (
          <StateLoading />
        ) : plan.isError ? (
          <StateError error={plan.error} onRetry={() => void plan.refetch()} />
        ) : (
          <CurrentPlan row={plan.data} />
        )}
      </Panel>

      <Panel
        title="Plans"
        description="The same table the public pricing page renders — one source of truth in the shared package."
      >
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <caption className="sr-only">Plan comparison</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                <th scope="col" className="px-2 py-2 font-semibold">
                  Plan
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Price
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Seats
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  AI minutes / seat
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Storage
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  API access
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {PLANS.map((item) => (
                <tr key={item.key}>
                  <th scope="row" className="px-2 py-3 text-left">
                    <span className="block font-medium text-ink">{item.name}</span>
                    <span className="mt-0.5 block max-w-xs text-xs font-normal text-muted">
                      {item.tagline}
                    </span>
                  </th>
                  <td className="px-2 py-3 text-muted">{money(item.priceMonthlyPerSeatInr)}</td>
                  <td className="px-2 py-3 text-muted">
                    {item.limits.minSeats}
                    {item.limits.maxSeats === null ? '+' : `–${item.limits.maxSeats}`}
                  </td>
                  <td className="px-2 py-3 text-muted">
                    {item.limits.aiMinutesPerSeat === 0 ? '—' : item.limits.aiMinutesPerSeat}
                  </td>
                  <td className="px-2 py-3 text-muted">{item.limits.storageGb} GB</td>
                  <td className="px-2 py-3 text-muted">{item.limits.apiAccess ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="What billing can do today">
        <ul className="space-y-2 text-sm leading-relaxed text-muted">
          <li>
            · A trial subscription is created when you open a workspace: {TRIAL_DAYS} days, Growth
            plan, seats estimated from your team size.
          </li>
          <li>· Plan and seat changes are manual — we provision them for you during the pilot.</li>
          <li>
            · There is no checkout, no GST invoice generation and no usage metering yet; that is
            Phase 7.
          </li>
          <li>
            · Nothing is suspended automatically when the trial date passes, because the enforcement
            job is not built. We will email you instead — and email sending itself is Phase 6.
          </li>
        </ul>
        <p className="mt-4 text-sm">
          Need a quote or a different seat count?{' '}
          <Link href="/contact" className="link-quiet">
            Contact us
          </Link>{' '}
          and mention your workspace slug.
        </p>
      </Panel>
    </div>
  );
}

function CurrentPlan({ row }: { row: PlanSummary | undefined }) {
  if (!row || row.status === 'none') {
    return (
      <p className="text-sm text-muted">
        No subscription record exists for this workspace yet. During the pilot we provision plans by
        hand — use the contact link below.
      </p>
    );
  }

  const catalogue = planByKey(row.key);
  const trialEnd = row.trialEndsAt ? new Date(row.trialEndsAt) : null;
  const daysLeft = trialEnd
    ? Math.max(0, Math.ceil((trialEnd.getTime() - Date.now()) / 86_400_000))
    : null;

  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Stat label="Plan" value={row.name} hint={catalogue?.tagline ?? 'Custom arrangement'} />
      <Stat
        label="Status"
        value={row.status}
        hint={row.status === 'trialing' && daysLeft !== null ? `${daysLeft} days left` : undefined}
      />
      <Stat label="Seats" value={String(row.seats)} hint="Estimated from your team size" />
      <Stat
        label="AI minutes included"
        value={row.aiMinutesIncluded.toLocaleString('en-IN')}
        hint="Transcription and coach usage — metering ships with Phase 5"
      />
    </dl>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper/60 p-4">
      <dt className="text-xs uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className="mt-1 font-display text-xl leading-snug text-ink first-letter:capitalize">
        {value}
      </dd>
      {hint ? <dd className="mt-1 text-xs leading-relaxed text-muted">{hint}</dd> : null}
    </div>
  );
}
