// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { ArrowUpRight, Clock3, Mail, Phone } from 'lucide-react';

const QUEUE = [
  {
    time: '09:30',
    name: 'Ananya Sharma',
    context: 'Site visit · 3BHK, Wakad',
    tag: 'Call now',
    tone: 'accent' as const,
    icon: Phone,
  },
  {
    time: '10:10',
    name: 'Rohit Menon',
    context: 'Follow-up · fee structure',
    tag: 'Due today',
    tone: 'warm' as const,
    icon: Clock3,
  },
  {
    time: '11:00',
    name: 'Kavya Iyer',
    context: 'Replied to pricing email',
    tag: 'Reply',
    tone: 'line' as const,
    icon: Mail,
  },
  {
    time: '12:15',
    name: 'Imran Qureshi',
    context: 'New lead · Meta campaign',
    tag: 'Unassigned',
    tone: 'line' as const,
    icon: Phone,
  },
];

const TONE = {
  accent: 'border-accent/30 bg-accent/10 text-accent-strong',
  warm: 'border-warm/40 bg-warm-soft/60 text-ink/75',
  line: 'border-line bg-paper text-muted',
};

export function MyDayPreview() {
  return (
    <figure className="relative">
      <div className="card-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-paper/60 px-5 py-4">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted">
              My Day
            </p>
            <p className="mt-0.5 font-display text-lg">Tuesday, 28 October</p>
          </div>
          <div className="text-right">
            <p className="font-display text-2xl leading-none">18</p>
            <p className="text-[0.65rem] uppercase tracking-[0.12em] text-muted">in queue</p>
          </div>
        </div>

        <div className="grid grid-cols-[2.6rem_1fr] divide-x divide-line">
          <div className="rule-grid flex flex-col items-center justify-between py-4 text-[0.6rem] text-muted">
            {['09', '10', '11', '12', '13'].map((hour) => (
              <span key={hour}>{hour}</span>
            ))}
          </div>

          <ul className="divide-y divide-line">
            {QUEUE.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.name} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-9 shrink-0 text-xs font-medium tabular-nums text-muted">
                    {item.time}
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-paper text-ink/70">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
                    <span className="block truncate text-xs text-muted">{item.context}</span>
                  </span>
                  <span
                    className={`hidden shrink-0 rounded-full border px-2 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.08em] sm:inline-flex ${TONE[item.tone]}`}
                  >
                    {item.tag}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex items-center justify-between border-t border-line bg-paper/60 px-5 py-3 text-xs text-muted">
          <span>4 follow-ups due · 2 new replies</span>
          <span className="inline-flex items-center gap-1 font-medium text-ink">
            Open queue
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </span>
        </div>
      </div>

      <figcaption className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted">
        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warm" aria-hidden="true" />
        Illustrative preview with sample data. My Day is a live screen; this is artwork, not a
        customer screenshot.
      </figcaption>
    </figure>
  );
}

const OUTCOMES = [
  'Interested',
  'Callback promised',
  'Not reachable',
  'Wrong number',
  'Not interested',
];

export function WrapUpPreview() {
  return (
    <figure className="relative">
      <div className="card-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-paper/60 px-5 py-4">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted">
              Post-call wrap-up
            </p>
            <p className="mt-0.5 font-display text-lg">Rohit Menon · 03:12</p>
          </div>
          <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.1em] text-accent-strong">
            4 taps
          </span>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <p className="text-xs font-medium text-ink">Outcome</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {OUTCOMES.map((outcome, index) => (
                <span
                  key={outcome}
                  className={`rounded-full border px-2.5 py-1 text-[0.68rem] ${
                    index === 1
                      ? 'border-accent bg-accent/10 font-semibold text-accent-strong'
                      : 'border-line bg-paper text-muted'
                  }`}
                >
                  {outcome}
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-ink">Next step</p>
              <p className="mt-2 rounded-lg border border-line bg-paper px-3 py-2.5 text-sm text-ink/85">
                Send fee structure
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-ink">Due</p>
              <p className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2.5 text-sm text-ink/85">
                <Clock3 className="h-3.5 w-3.5 text-warm" aria-hidden="true" />
                Fri, 31 Oct · 11:00
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-ink">Note</p>
            <p className="mt-2 rounded-lg border border-line bg-paper px-3 py-2.5 text-sm leading-relaxed text-ink/85">
              Comparing two batches. Wife decides. Asked about EMI — send the brochure, not the fee
              card first.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-line bg-paper/60 px-5 py-3 text-xs">
          <span className="text-muted">Saved to the lead timeline</span>
          <span className="font-medium text-ink">Next call queued for Friday</span>
        </div>
      </div>

      <figcaption className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted">
        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warm" aria-hidden="true" />
        Illustrative preview. The wrap-up form is the discipline that makes follow-up reporting
        possible, and it ships today.
      </figcaption>
    </figure>
  );
}
