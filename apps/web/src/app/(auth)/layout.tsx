// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import type { ReactNode } from 'react';
import { QueryProvider } from '@/components/query-provider';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <QueryProvider>{children}</QueryProvider>;
}
