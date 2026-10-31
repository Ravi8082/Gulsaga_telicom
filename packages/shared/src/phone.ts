// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export const DEFAULT_COUNTRY: CountryCode = 'IN';

/**
 * Normalizes a user-entered number to E.164. Returns null when the number cannot
 * be parsed or is not valid for its region. Never guesses beyond `defaultCountry`.
 */
export function toE164(
  raw: string | null | undefined,
  defaultCountry: CountryCode = DEFAULT_COUNTRY,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return null;

  const compact = trimmed.replace(/[\s().-]/g, '');
  if (!/^\+?\d{6,16}$/.test(compact)) return null;

  const parsed = parsePhoneNumberFromString(compact, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** Indian mobile numbers only: the leads table stores +91 plus ten digits. */
export function toIndianE164(raw: string | null | undefined): string | null {
  const e164 = toE164(raw);
  return e164 && /^\+91[0-9]{10}$/.test(e164) ? e164 : null;
}

/** Human display for Indian numbers, international format otherwise. */
export function formatPhone(e164: string): string {
  if (!e164.startsWith('+')) return e164;
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return e164;
  if (parsed.country === 'IN') {
    const n = parsed.nationalNumber;
    if (n.length === 10) return `+91 ${n.slice(0, 5)} ${n.slice(5)}`;
  }
  return parsed.formatInternational();
}

/** Safe for logs and audit metadata: keeps only the last two digits. */
export function maskPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `+••••••${digits.slice(-2)}`;
}
