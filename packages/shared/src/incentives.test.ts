// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { describe, expect, it } from 'vitest';
import { computeIncentive, tiersAreContiguous } from './incentives';
import type { IncentiveTier } from './types';

const SLABS: IncentiveTier[] = [
  { fromUnits: 0, toUnits: 50, ratePerUnitInr: 10 },
  { fromUnits: 50, toUnits: 100, ratePerUnitInr: 20 },
  { fromUnits: 100, toUnits: null, ratePerUnitInr: 30 },
];

describe('computeIncentive', () => {
  it('pays each unit at the slab it falls in', () => {
    expect(computeIncentive(SLABS, null, 120)).toEqual({
      units: 120,
      rawAmountInr: 50 * 10 + 50 * 20 + 20 * 30,
      amountInr: 2100,
      capApplied: false,
    });
  });

  it('stops at the exact slab boundary', () => {
    expect(computeIncentive(SLABS, null, 50).rawAmountInr).toBe(500);
  });

  it('floors fractional units: half a connected call earns nothing', () => {
    expect(computeIncentive(SLABS, null, 49.9).units).toBe(49);
  });

  it('never pays a negative unit count', () => {
    expect(computeIncentive(SLABS, null, -5)).toMatchObject({
      units: 0,
      rawAmountInr: 0,
      amountInr: 0,
    });
  });

  it('applies the cap and says so', () => {
    expect(computeIncentive(SLABS, 900, 120)).toEqual({
      units: 120,
      rawAmountInr: 2100,
      amountInr: 900,
      capApplied: true,
    });
  });

  it('keeps two decimals when a rate has paise', () => {
    const tiers: IncentiveTier[] = [{ fromUnits: 0, toUnits: null, ratePerUnitInr: 12.345 }];
    expect(computeIncentive(tiers, null, 3).amountInr).toBe(37.04);
  });
});

describe('tiersAreContiguous', () => {
  it('accepts slabs that start at zero and end open', () => {
    expect(tiersAreContiguous(SLABS)).toBe(true);
  });

  it('rejects an empty set', () => {
    expect(tiersAreContiguous([])).toBe(false);
  });

  it('rejects a gap', () => {
    expect(
      tiersAreContiguous([
        { fromUnits: 0, toUnits: 10, ratePerUnitInr: 5 },
        { fromUnits: 11, toUnits: null, ratePerUnitInr: 5 },
      ]),
    ).toBe(false);
  });

  it('rejects an overlap', () => {
    expect(
      tiersAreContiguous([
        { fromUnits: 0, toUnits: 10, ratePerUnitInr: 5 },
        { fromUnits: 9, toUnits: null, ratePerUnitInr: 5 },
      ]),
    ).toBe(false);
  });

  it('rejects a closed final slab, which would leave units unpaid', () => {
    expect(tiersAreContiguous([{ fromUnits: 0, toUnits: 10, ratePerUnitInr: 5 }])).toBe(false);
  });

  it('rejects a non-final open slab', () => {
    expect(
      tiersAreContiguous([
        { fromUnits: 0, toUnits: null, ratePerUnitInr: 5 },
        { fromUnits: 10, toUnits: null, ratePerUnitInr: 6 },
      ]),
    ).toBe(false);
  });
});
