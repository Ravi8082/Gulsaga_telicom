// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { describe, expect, it } from 'vitest';
import { DEFAULT_COUNTRY, formatPhone, maskPhone, toE164 } from './phone';

describe('toE164', () => {
  it('defaults to India and accepts a bare ten-digit mobile', () => {
    expect(DEFAULT_COUNTRY).toBe('IN');
    expect(toE164('9876543210')).toBe('+919876543210');
  });

  it('strips spaces, brackets, dots and hyphens before parsing', () => {
    expect(toE164('+91 (98765) 43210')).toBe('+919876543210');
    expect(toE164('0091-98765-43210')).toBe('+919876543210');
  });

  it('honours an explicit country for local-format numbers', () => {
    expect(toE164('020 7946 0018', 'GB')).toBe('+442079460018');
  });

  it('rejects input that is not a plausible phone number', () => {
    expect(toE164('')).toBeNull();
    expect(toE164(null)).toBeNull();
    expect(toE164(undefined)).toBeNull();
    expect(toE164('12345')).toBeNull();
    expect(toE164('not-a-number')).toBeNull();
    expect(toE164('0'.repeat(20))).toBeNull();
    expect(toE164('9876543210', 'XX')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('groups Indian mobiles so agents can read them on a call', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
  });

  it('falls back to the stored value when it cannot parse', () => {
    expect(formatPhone('9876543210')).toBe('9876543210');
  });
});

describe('maskPhone', () => {
  it('keeps only the last two digits, so logs cannot reveal a subscriber number', () => {
    expect(maskPhone('+919876543210')).toBe('+••••••10');
    expect(maskPhone('98765 432 10')).toBe('+••••••10');
    expect(maskPhone('12')).toBe('***');
    expect(maskPhone('')).toBeNull();
    expect(maskPhone(null)).toBeNull();
  });
});
