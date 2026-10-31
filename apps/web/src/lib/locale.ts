// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { cookies } from 'next/headers';
import type { Locale } from '@vaani/shared';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';

export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  return store.get(LOCALE_COOKIE)?.value === 'hi' ? 'hi' : 'en';
}
