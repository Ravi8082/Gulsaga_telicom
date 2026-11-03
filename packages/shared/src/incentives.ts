// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { IncentiveTier } from './types';

export interface IncentiveComputation {
  /** Whole units after the metric has been floored. */
  units: number;
  /** What the slabs paid before the cap. */
  rawAmountInr: number;
  amountInr: number;
  capApplied: boolean;
}

export function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Slabs are (`fromUnits` inclusive, `toUnits` exclusive). Units above the last
 * slab's open end keep earning its rate. `units` is floored because half a
 * connected call is not a thing an agent can be paid for.
 */
export function computeIncentive(
  tiers: readonly IncentiveTier[],
  capInr: number | null,
  units: number,
): IncentiveComputation {
  const wholeUnits = Math.max(0, Math.floor(units));
  let raw = 0;
  for (const tier of tiers) {
    if (wholeUnits <= tier.fromUnits) continue;
    const upper = tier.toUnits ?? Number.POSITIVE_INFINITY;
    const inTier = Math.min(wholeUnits, upper) - tier.fromUnits;
    if (inTier > 0) raw += inTier * tier.ratePerUnitInr;
  }
  const rawAmountInr = roundInr(raw);
  const capped = capInr === null ? rawAmountInr : Math.min(rawAmountInr, capInr);
  return {
    units: wholeUnits,
    rawAmountInr,
    amountInr: roundInr(capped),
    capApplied: capped < rawAmountInr,
  };
}

/**
 * The slabs have to start at zero, meet without a gap or overlap, and end open.
 * Anything else leaves units that silently earn nothing.
 */
export function tiersAreContiguous(tiers: readonly IncentiveTier[]): boolean {
  if (tiers.length === 0) return false;
  let expected = 0;
  for (let index = 0; index < tiers.length; index += 1) {
    const tier = tiers[index];
    if (!tier) return false;
    if (!Number.isInteger(tier.fromUnits) || tier.fromUnits !== expected) return false;
    if (!Number.isFinite(tier.ratePerUnitInr) || tier.ratePerUnitInr < 0) return false;

    if (tier.toUnits === null) {
      if (index !== tiers.length - 1) return false;
      expected = Number.POSITIVE_INFINITY;
    } else {
      if (!Number.isInteger(tier.toUnits) || tier.toUnits <= tier.fromUnits) return false;
      expected = tier.toUnits;
    }
  }
  return expected === Number.POSITIVE_INFINITY;
}
