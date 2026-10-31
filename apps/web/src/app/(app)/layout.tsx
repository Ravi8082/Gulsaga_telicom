// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { AppShell } from '@/components/app/app-shell';
import { QueryProvider } from '@/components/query-provider';
import { getLocale } from '@/lib/locale';

export const metadata = {
  title: 'Workspace',
  robots: { index: false, follow: false },
};

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  return (
    <QueryProvider>
      <AppShell locale={locale}>{children}</AppShell>
    </QueryProvider>
  );
}
