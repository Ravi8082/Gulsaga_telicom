// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { LeadPriority, LeadStatus } from '@vaani/shared';
import { LEAD_PRIORITY_LABELS, LEAD_STATUS_LABELS } from '@/lib/lead-format';

const STATUS_TONE: Record<LeadStatus, string> = {
  open: 'border-accent/40 bg-accent/10 text-accent-strong',
  won: 'border-accent/50 bg-accent/15 text-accent-strong',
  lost: 'border-danger/30 bg-danger/5 text-danger',
  archived: 'border-line text-muted',
};

const PRIORITY_TONE: Record<LeadPriority, string> = {
  high: 'border-danger/30 bg-danger/5 text-danger',
  normal: 'border-line text-muted',
  low: 'border-line text-muted/80',
};

export function StatusPill({ status }: { status: LeadStatus }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs ${STATUS_TONE[status]}`}
    >
      {LEAD_STATUS_LABELS[status]}
    </span>
  );
}

export function PriorityPill({ priority }: { priority: LeadPriority }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[0.68rem] uppercase tracking-[0.08em] ${PRIORITY_TONE[priority]}`}
    >
      {LEAD_PRIORITY_LABELS[priority]}
    </span>
  );
}
