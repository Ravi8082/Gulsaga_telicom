// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMemo } from 'react';
import type { Locale } from '@vaani/shared';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';

export function useClientLocale(): Locale {
  return useMemo<Locale>(() => {
    const match = document.cookie.match(new RegExp(`${LOCALE_COOKIE}=([^;]+)`));
    return match?.[1] === 'hi' ? 'hi' : 'en';
  }, []);
}
