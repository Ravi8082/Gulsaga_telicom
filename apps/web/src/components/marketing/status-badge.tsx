// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { INTEGRATION_STATUS_LABELS, type IntegrationStatus } from '@vaani/shared';
import { cn } from '@/lib/utils';

const TONE: Record<IntegrationStatus, string> = {
  shipped: 'border-accent/30 bg-accent/10 text-accent-strong',
  phase_2: 'border-accent/30 bg-accent/10 text-accent-strong',
  phase_6: 'border-line bg-paper text-muted',
  unverified: 'border-warm/40 bg-warm-soft/50 text-ink/70',
};

export function StatusBadge({
  status,
  className,
}: {
  status: IntegrationStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.12em]',
        TONE[status],
        className,
      )}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {INTEGRATION_STATUS_LABELS[status]}
    </span>
  );
}
