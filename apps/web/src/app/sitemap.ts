// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

const ROUTES: {
  path: string;
  priority: number;
  frequency: MetadataRoute.Sitemap[number]['changeFrequency'];
}[] = [
  { path: '/', priority: 1, frequency: 'weekly' },
  { path: '/features', priority: 0.9, frequency: 'weekly' },
  { path: '/pricing', priority: 0.9, frequency: 'monthly' },
  { path: '/use-cases', priority: 0.8, frequency: 'monthly' },
  { path: '/integrations', priority: 0.8, frequency: 'weekly' },
  { path: '/security', priority: 0.7, frequency: 'monthly' },
  { path: '/demo', priority: 0.7, frequency: 'monthly' },
  { path: '/contact', priority: 0.6, frequency: 'yearly' },
  { path: '/help', priority: 0.6, frequency: 'weekly' },
  { path: '/legal', priority: 0.4, frequency: 'yearly' },
  { path: '/legal/privacy', priority: 0.3, frequency: 'yearly' },
  { path: '/legal/terms', priority: 0.3, frequency: 'yearly' },
  { path: '/legal/cookies', priority: 0.3, frequency: 'yearly' },
  { path: '/legal/dpa', priority: 0.3, frequency: 'yearly' },
  { path: '/login', priority: 0.5, frequency: 'yearly' },
  { path: '/register', priority: 0.5, frequency: 'monthly' },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return ROUTES.map((route) => ({
    url: `${base}${route.path}`,
    lastModified: new Date(),
    changeFrequency: route.frequency,
    priority: route.priority,
  }));
}
