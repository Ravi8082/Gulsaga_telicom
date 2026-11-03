// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { HideOnEmbed } from '@/components/hide-on-embed';
import { getLocale } from '@/lib/locale';
import { SITE_NAME, SITE_TAGLINE, siteUrl } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: `${SITE_NAME} — ${SITE_TAGLINE}`,
    template: `%s · ${SITE_NAME}`,
  },
  description:
    'Vaani CRM is an India-first, call-led sales CRM for teams of 5 to 200 agents: lead management, follow-ups, fair distribution, QA and incentive tracking without surveillance.',
  applicationName: SITE_NAME,
  keywords: [
    'telecalling CRM',
    'sales CRM India',
    'call centre software',
    'lead management',
    'follow-up software',
    'sales CRM for small business',
  ],
  authors: [{ name: 'Vaani CRM' }],
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: siteUrl(),
    siteName: SITE_NAME,
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description:
      'Lead management, calling workflows, automatic follow-ups, QA and fair incentives for Indian sales floors.',
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description:
      'Lead management, calling workflows, automatic follow-ups, QA and fair incentives for Indian sales floors.',
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F2E8' },
    { media: '(prefers-color-scheme: dark)', color: '#121210' },
  ],
};

const THEME_SCRIPT = `(function(){try{var stored=localStorage.getItem('vaani-theme');var dark=window.matchMedia('(prefers-color-scheme: dark)').matches;var theme=stored==='light'||stored==='dark'?stored:(dark?'dark':'light');document.documentElement.setAttribute('data-theme',theme);}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();

  return (
    <html lang={locale === 'hi' ? 'hi' : 'en'} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-paper"
        >
          Skip to content
        </a>
        <div className="flex min-h-screen flex-col">
          <HideOnEmbed>
            <SiteHeader locale={locale} />
          </HideOnEmbed>
          <main id="main" className="flex-1">
            {children}
          </main>
          <HideOnEmbed>
            <SiteFooter />
          </HideOnEmbed>
        </div>
      </body>
    </html>
  );
}
