// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/', '/app', '/invite/'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: `${base}/`,
  };
}
