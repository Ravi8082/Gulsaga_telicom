// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** The hosted lead form is embedded inside someone else's page, so it renders without site chrome. */
export function HideOnEmbed({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith('/f/')) return null;
  return <>{children}</>;
}
