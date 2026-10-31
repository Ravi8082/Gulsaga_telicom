// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export const SITE_NAME = 'Vaani CRM';
export const SITE_TAGLINE = 'The call-led CRM for Indian sales floors';

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export const NAV_LINKS = [
  { href: '/features', key: 'product' },
  { href: '/use-cases', key: 'useCases' },
  { href: '/pricing', key: 'pricing' },
  { href: '/integrations', key: 'integrations' },
  { href: '/help', key: 'help' },
] as const;

export const FOOTER_COLUMNS = [
  {
    title: 'Product',
    links: [
      { href: '/features', label: 'Features' },
      { href: '/use-cases', label: 'Use cases' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/integrations', label: 'Integrations' },
      { href: '/security', label: 'Security' },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/demo', label: 'Book a demo' },
      { href: '/contact', label: 'Contact sales' },
      { href: '/help', label: 'Help center' },
      { href: '/register', label: 'Start free trial' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/legal/privacy', label: 'Privacy policy' },
      { href: '/legal/terms', label: 'Terms of service' },
      { href: '/legal/cookies', label: 'Cookie notice' },
      { href: '/legal/dpa', label: 'Data processing' },
    ],
  },
] as const;

export const CONTACT_EMAIL = 'hello@vaani.example';
export const PRIVACY_EMAIL = 'privacy@vaani.example';
export const SECURITY_EMAIL = 'security@vaani.example';
