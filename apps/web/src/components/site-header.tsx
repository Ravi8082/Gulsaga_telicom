// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Menu, X } from 'lucide-react';
import type { Locale } from '@vaani/shared';
import { BrandMark } from '@/components/brand-mark';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { publicCopy } from '@/lib/public-copy';
import { NAV_LINKS } from '@/lib/site';
import { cn } from '@/lib/utils';

export function SiteHeader({ locale }: { locale: Locale }) {
  const copy = publicCopy(locale);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const links = NAV_LINKS.map((item) => ({
    href: item.href,
    label: copy[item.key as keyof typeof copy],
  }));

  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-paper/85 backdrop-blur-md">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <BrandMark />

        <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex">
          {links.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-full px-3 py-2 text-sm font-medium transition',
                  active ? 'bg-ink/5 text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink',
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <LocaleSwitcher locale={locale} />
          <ThemeToggle locale={locale} />
          <Link href="/login" className="btn-ghost text-sm">
            {copy.signIn}
          </Link>
          <Link href="/register" className="btn-primary btn-sm">
            {copy.trial}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <ThemeToggle locale={locale} />
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <button
                type="button"
                aria-label={copy.menu}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm" />
              <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-[min(88vw,24rem)] flex-col border-l border-line bg-paper p-6 shadow-lift">
                <div className="flex items-center justify-between">
                  <Dialog.Title className="sr-only">{copy.menu}</Dialog.Title>
                  <BrandMark />
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label={copy.close}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-muted"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </Dialog.Close>
                </div>

                <nav aria-label="Mobile" className="mt-8 flex flex-col gap-1">
                  {links.map((link) => (
                    <Dialog.Close asChild key={link.href}>
                      <Link
                        href={link.href}
                        className="rounded-lg px-3 py-3 font-display text-2xl text-ink transition hover:bg-ink/5"
                      >
                        {link.label}
                      </Link>
                    </Dialog.Close>
                  ))}
                  <Dialog.Close asChild>
                    <Link
                      href="/security"
                      className="rounded-lg px-3 py-3 font-display text-2xl text-ink transition hover:bg-ink/5"
                    >
                      {copy.security}
                    </Link>
                  </Dialog.Close>
                </nav>

                <div className="mt-auto space-y-3 border-t border-line pt-6">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                      {copy.language}
                    </span>
                    <LocaleSwitcher locale={locale} />
                  </div>
                  <Dialog.Close asChild>
                    <Link href="/login" className="btn-secondary w-full">
                      {copy.signIn}
                    </Link>
                  </Dialog.Close>
                  <Dialog.Close asChild>
                    <Link href="/register" className="btn-primary w-full">
                      {copy.trial}
                    </Link>
                  </Dialog.Close>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
