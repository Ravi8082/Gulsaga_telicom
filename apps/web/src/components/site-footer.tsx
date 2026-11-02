// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';
import { FOOTER_COLUMNS, SITE_NAME } from '@/lib/site';

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-raised/50">
      <div className="container-page py-14">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-sm">
            <BrandMark />
            <p className="mt-4 text-sm leading-relaxed text-muted">
              A call-led sales CRM built for Indian floors: fewer manual updates, fairer
              distribution, and follow-ups that actually happen.
            </p>
            <p className="mt-6 rounded-lg border border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted">
              Vaani CRM is in active development. Every integration and AI feature is labelled with
              its real availability — no invented connectors, no fabricated customer claims.
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-ink/80 transition hover:text-ink"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-line pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} Ravi Pal · {SITE_NAME}. Built in India for Indian sales
            teams.
          </p>
          <p>Prices in INR, excluding GST. 14-day trial. No card required during the pilot.</p>
        </div>
      </div>
    </footer>
  );
}
