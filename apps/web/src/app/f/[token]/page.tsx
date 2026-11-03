// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { Metadata } from 'next';
import { AlertTriangle } from 'lucide-react';
import type { PublicLeadForm } from '@vaani/shared';
import { EmbeddedLeadForm } from '@/components/marketing/embedded-lead-form';
import { API_BASE } from '@/lib/api';

export const metadata: Metadata = {
  title: 'Lead form',
  robots: { index: false, follow: false },
};

async function loadForm(token: string): Promise<PublicLeadForm | null> {
  try {
    const response = await fetch(`${API_BASE}/public/lead-forms/${encodeURIComponent(token)}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicLeadForm;
  } catch {
    return null;
  }
}

export default async function HostedLeadFormPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const form = await loadForm(token);

  return (
    <section className="container-page flex min-h-[75vh] items-center justify-center py-12">
      {form ? (
        <EmbeddedLeadForm token={token} form={form} />
      ) : (
        <div role="status" className="card-surface w-full max-w-xl p-8">
          <AlertTriangle className="h-7 w-7 text-muted" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl">This form is not available</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Ask the business for a new link. It may have been paused or removed.
          </p>
        </div>
      )}
    </section>
  );
}
