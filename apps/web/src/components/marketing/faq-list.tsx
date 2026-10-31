// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import * as Accordion from '@radix-ui/react-accordion';
import { Plus } from 'lucide-react';

export interface FaqItem {
  question: string;
  answer: string;
}

export function FaqList({ items }: { items: readonly FaqItem[] }) {
  return (
    <Accordion.Root type="single" collapsible className="divide-y divide-line border-y border-line">
      {items.map((item, index) => (
        <Accordion.Item key={item.question} value={`item-${index}`} className="group">
          <Accordion.Header>
            <Accordion.Trigger className="flex w-full items-start justify-between gap-6 py-5 text-left">
              <span className="font-display text-lg leading-snug text-ink sm:text-xl">
                {item.question}
              </span>
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-muted transition group-data-[state=open]:rotate-45 group-data-[state=open]:border-accent group-data-[state=open]:text-accent">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Content className="overflow-hidden data-[state=closed]:animate-[fade_150ms_ease-out] data-[state=open]:animate-[fade_200ms_ease-out]">
            <p className="max-w-2xl pb-6 pr-10 text-sm leading-relaxed text-muted">{item.answer}</p>
          </Accordion.Content>
        </Accordion.Item>
      ))}
    </Accordion.Root>
  );
}
