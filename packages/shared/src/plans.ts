// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export type PlanKey = 'focus' | 'growth' | 'scale' | 'enterprise';

export interface PlanLimits {
  minSeats: number;
  maxSeats: number | null;
  aiMinutesPerSeat: number;
  whatsappMessagesPerSeat: number;
  storageGb: number;
  apiAccess: boolean;
  sso: boolean;
}

export interface Plan {
  key: PlanKey;
  name: string;
  tagline: string;
  priceMonthlyPerSeatInr: number | null;
  priceAnnualPerSeatInr: number | null;
  highlighted: boolean;
  includes: readonly string[];
  limits: PlanLimits;
}

/**
 * Single source of truth for the public pricing page and the `subscription_plans`
 * seed. Billing (checkout, invoices, metering) ships in Phase 7.
 */
export const PLANS: readonly Plan[] = [
  {
    key: 'focus',
    name: 'Focus',
    tagline: 'For a first calling team that needs the basics done properly.',
    priceMonthlyPerSeatInr: 549,
    priceAnnualPerSeatInr: 439,
    highlighted: false,
    includes: [
      'Lead list, pipeline and follow-ups',
      'Post-call wrap-up form',
      'Planned — email templates with manual approval',
      'My Day priorities for every agent',
      'Basic team and agent reports',
    ],
    limits: {
      minSeats: 2,
      maxSeats: 15,
      aiMinutesPerSeat: 0,
      whatsappMessagesPerSeat: 0,
      storageGb: 5,
      apiAccess: false,
      sso: false,
    },
  },
  {
    key: 'growth',
    name: 'Growth',
    tagline: 'For teams that live on the phone and want the admin load off their backs.',
    priceMonthlyPerSeatInr: 849,
    priceAnnualPerSeatInr: 679,
    highlighted: true,
    includes: [
      'Everything in Focus',
      'Round-robin campaign distribution; least-open-lead is planned',
      'Planned — automatic follow-up sequences',
      'Planned — AI transcription and draft wrap-ups (no provider configured)',
      'Planned — private AI coach for agents',
      'Incentive estimates from versioned rules (no payouts)',
    ],
    limits: {
      minSeats: 5,
      maxSeats: 60,
      aiMinutesPerSeat: 600,
      whatsappMessagesPerSeat: 1000,
      storageGb: 25,
      apiAccess: true,
      sso: false,
    },
  },
  {
    key: 'scale',
    name: 'Scale',
    tagline: 'For multi-team floors that need QA, fairness reporting and admin control.',
    priceMonthlyPerSeatInr: 1299,
    priceAnnualPerSeatInr: 1039,
    highlighted: false,
    includes: [
      'Everything in Growth',
      'QA scorecards with a fixed rubric; rubric versioning and disputes are planned',
      'Planned — calibration and blind re-scoring samples',
      'Planned — fatigue guard and workload balancing',
      'Retention controls; audit log export is planned',
      'Priority support with a named contact',
    ],
    limits: {
      minSeats: 20,
      maxSeats: null,
      aiMinutesPerSeat: 1200,
      whatsappMessagesPerSeat: 2500,
      storageGb: 100,
      apiAccess: true,
      sso: true,
    },
  },
  {
    key: 'enterprise',
    name: 'Enterprise',
    tagline: 'For 200+ seats, procurement reviews and custom data agreements.',
    priceMonthlyPerSeatInr: null,
    priceAnnualPerSeatInr: null,
    highlighted: false,
    includes: [
      'Everything in Scale',
      'Custom retention and residency terms',
      'Dedicated onboarding and migration help',
      'Single sign-on and SCIM (planned)',
      'Contractual uptime and support terms',
    ],
    limits: {
      minSeats: 200,
      maxSeats: null,
      aiMinutesPerSeat: 1200,
      whatsappMessagesPerSeat: 2500,
      storageGb: 500,
      apiAccess: true,
      sso: true,
    },
  },
];

export const TRIAL_DAYS = 14;

export function planByKey(key: string): Plan | undefined {
  return PLANS.find((plan) => plan.key === key);
}

export function annualSavingPercent(plan: Plan): number | null {
  const monthly = plan.priceMonthlyPerSeatInr;
  const annual = plan.priceAnnualPerSeatInr;
  if (monthly === null || annual === null || monthly === 0) return null;
  return Math.round(((monthly - annual) / monthly) * 100);
}
