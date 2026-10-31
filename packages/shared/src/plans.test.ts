// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { describe, expect, it } from 'vitest';
import { PLANS, TRIAL_DAYS, annualSavingPercent, planByKey } from './plans';

describe('PLANS', () => {
  it('keeps one highlighted plan for the pricing page', () => {
    expect(PLANS.filter((plan) => plan.highlighted).map((plan) => plan.key)).toEqual(['growth']);
  });

  it('uses unique keys and never repeats a plan', () => {
    const keys = PLANS.map((plan) => plan.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(['focus', 'growth', 'scale', 'enterprise']);
  });

  it('rises in storage and AI allowance as seats rise', () => {
    const focus = planByKey('focus');
    const growth = planByKey('growth');
    const scale = planByKey('scale');
    expect(focus?.limits.storageGb).toBeLessThan(growth?.limits.storageGb ?? 0);
    expect(growth?.limits.aiMinutesPerSeat).toBeLessThan(scale?.limits.aiMinutesPerSeat ?? 0);
    expect(focus?.limits.apiAccess).toBe(false);
    expect(growth?.limits.apiAccess).toBe(true);
  });

  it('leaves the top of the seat range open for scale and enterprise', () => {
    expect(planByKey('scale')?.limits.maxSeats).toBeNull();
    expect(planByKey('enterprise')?.limits.maxSeats).toBeNull();
    expect(planByKey('enterprise')?.priceMonthlyPerSeatInr).toBeNull();
  });

  it('describes what each plan includes instead of leaving it blank', () => {
    for (const plan of PLANS) {
      expect(plan.includes.length).toBeGreaterThan(2);
      expect(plan.tagline.length).toBeGreaterThan(10);
    }
  });

  it('returns undefined for a plan we do not sell', () => {
    expect(planByKey('starter')).toBeUndefined();
  });
});

describe('annualSavingPercent', () => {
  it('rounds the per-seat saving the pricing page advertises', () => {
    const focus = planByKey('focus');
    expect(focus).toBeDefined();
    if (!focus) return;
    expect(annualSavingPercent(focus)).toBe(Math.round(((549 - 439) / 549) * 100));
  });

  it('is null when there is no published price', () => {
    const enterprise = planByKey('enterprise');
    expect(enterprise && annualSavingPercent(enterprise)).toBeNull();
  });
});

it('starts every new workspace on the fourteen-day trial', () => {
  expect(TRIAL_DAYS).toBe(14);
});
