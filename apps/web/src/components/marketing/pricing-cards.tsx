// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { PLANS, annualSavingPercent, type Plan } from '@vaani/shared';
import { cn } from '@/lib/utils';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function priceLine(plan: Plan, annual: boolean) {
  const monthly = plan.priceMonthlyPerSeatInr;
  const yearly = plan.priceAnnualPerSeatInr;
  if (monthly === null || yearly === null) {
    return { amount: 'Custom', note: 'Talk to us about seats and terms' };
  }
  return annual
    ? { amount: inr.format(yearly), note: 'per agent / month, billed yearly' }
    : { amount: inr.format(monthly), note: 'per agent / month, billed monthly' };
}

export function PricingCards({ showCompare = true }: { showCompare?: boolean }) {
  const [annual, setAnnual] = useState(true);

  return (
    <div>
      <div className="flex flex-col items-center gap-3">
        <div
          role="group"
          aria-label="Billing period"
          className="inline-flex rounded-full border border-line bg-raised p-1"
        >
          <button
            type="button"
            aria-pressed={!annual}
            onClick={() => setAnnual(false)}
            className={cn(
              'rounded-full px-4 py-2 text-xs font-semibold transition',
              annual ? 'text-muted hover:text-ink' : 'bg-ink text-paper',
            )}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={annual}
            onClick={() => setAnnual(true)}
            className={cn(
              'rounded-full px-4 py-2 text-xs font-semibold transition',
              annual ? 'bg-ink text-paper' : 'text-muted hover:text-ink',
            )}
          >
            Annual
            <span className="ml-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.1em] text-warm">
              save 20%
            </span>
          </button>
        </div>
        <p className="text-xs text-muted">
          Prices in INR, excluding GST. 14-day trial on every plan.
        </p>
      </div>

      <div className="mt-10 grid gap-5 lg:grid-cols-4">
        {PLANS.map((plan) => {
          const price = priceLine(plan, annual);
          const saving = annualSavingPercent(plan);
          return (
            <article
              key={plan.key}
              className={cn(
                'relative flex flex-col rounded-2xl border bg-raised/80 p-6',
                plan.highlighted ? 'border-accent/60 shadow-lift' : 'border-line',
              )}
            >
              {plan.highlighted ? (
                <span className="absolute -top-3 left-6 inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-accent-ink">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Most chosen
                </span>
              ) : null}

              <h2 className="font-display text-2xl">{plan.name}</h2>
              <p className="mt-2 min-h-[3.5rem] text-sm leading-relaxed text-muted">
                {plan.tagline}
              </p>

              <div className="mt-5 border-y border-line py-4">
                <p className="flex items-baseline gap-1.5">
                  <span className="font-display text-3xl text-ink">{price.amount}</span>
                </p>
                <p className="mt-1 text-xs text-muted">{price.note}</p>
                {annual && saving !== null ? (
                  <p className="mt-1 text-xs font-medium text-accent">Save {saving}% vs monthly</p>
                ) : null}
              </div>

              <p className="mt-4 text-xs leading-relaxed text-muted">
                {plan.limits.minSeats}–{plan.limits.maxSeats ?? '∞'} agents
                {plan.limits.aiMinutesPerSeat > 0
                  ? ` · ${plan.limits.aiMinutesPerSeat.toLocaleString('en-IN')} AI min/agent`
                  : ' · no AI minutes'}
              </p>

              <ul className="mt-5 flex-1 space-y-2.5">
                {plan.includes.map((item) => (
                  <li key={item} className="flex gap-2.5 text-sm leading-snug text-ink/85">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>

              <Link
                href={plan.priceMonthlyPerSeatInr === null ? '/contact' : '/register'}
                className={cn('mt-7 w-full', plan.highlighted ? 'btn-primary' : 'btn-secondary')}
              >
                {plan.priceMonthlyPerSeatInr === null ? 'Talk to sales' : 'Start free trial'}
              </Link>
            </article>
          );
        })}
      </div>

      {showCompare ? (
        <div className="mt-14 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <caption className="sr-only">Plan limits at a glance</caption>
            <thead>
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className="py-3 pr-4 text-xs font-semibold uppercase tracking-[0.14em] text-muted"
                >
                  Limit
                </th>
                {PLANS.map((plan) => (
                  <th
                    key={plan.key}
                    scope="col"
                    className="px-4 py-3 font-display text-base font-medium"
                  >
                    {plan.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <Row
                label="Agent seats"
                values={PLANS.map((p) => `${p.limits.minSeats}–${p.limits.maxSeats ?? '∞'}`)}
              />
              <Row
                label="AI minutes / agent / month"
                values={PLANS.map((p) =>
                  p.limits.aiMinutesPerSeat === 0
                    ? '—'
                    : p.limits.aiMinutesPerSeat.toLocaleString('en-IN'),
                )}
              />
              <Row
                label="WhatsApp messages / agent / month"
                values={PLANS.map((p) =>
                  p.limits.whatsappMessagesPerSeat === 0
                    ? '—'
                    : p.limits.whatsappMessagesPerSeat.toLocaleString('en-IN'),
                )}
              />
              <Row label="Storage" values={PLANS.map((p) => `${p.limits.storageGb} GB`)} />
              <Row
                label="API access"
                values={PLANS.map((p) => (p.limits.apiAccess ? 'Included' : '—'))}
              />
              <Row
                label="Single sign-on"
                values={PLANS.map((p) => (p.limits.sso ? 'Included' : '—'))}
              />
            </tbody>
          </table>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            Limits are catalogue values today; enforcement lands with the billing module. Checkout
            itself is a Phase 7 item, and plans are provisioned by the team during the pilot.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, values }: { label: string; values: string[] }) {
  return (
    <tr>
      <th scope="row" className="py-3 pr-4 font-normal text-muted">
        {label}
      </th>
      {values.map((value, index) => (
        <td key={index} className="px-4 py-3 text-ink/85">
          {value}
        </td>
      ))}
    </tr>
  );
}
