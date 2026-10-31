// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { NextConfig } from 'next';

const development = process.env.NODE_ENV !== 'production';

/** Where the browser calls the API from. Kept in one place so the CSP cannot drift from api.ts. */
function apiOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';
  try {
    return new URL(configured).origin;
  } catch {
    return 'http://localhost:3001';
  }
}

function contentSecurityPolicy(): string {
  const directives = [
    "default-src 'self'",
    // The App Router streams its payload through inline <script> tags, so without a per-request
    // nonce (Next still treats that as experimental) script execution needs 'unsafe-inline'.
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''}`,
    // React inline styles (progress bars, charts) are per-element style attributes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin()}${development ? ' ws://localhost:* wss://localhost:*' : ''}`,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];
  if (!development) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@vaani/shared'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
