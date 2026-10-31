// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/config';

/**
 * The API only ever returns JSON, audio and octet-stream, so a browser should never execute
 * anything it served. Helmet's defaults were turned off in main.ts because they are written for
 * document-serving apps; this is the policy for an API: nothing may load, and nothing may be
 * framed.
 *
 * `img-src`/`media-src` keep `'self'` for one reason: an operator or an agent pasting a recording
 * URL into the address bar opens the browser's own media viewer, and `default-src 'none'` makes
 * Chrome refuse to play it.
 */
export function apiContentSecurityPolicy(config: AppConfig): string {
  const directives = [
    "default-src 'none'",
    "img-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  if (config.nodeEnv === 'production') directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

export function contentSecurityPolicy(config: AppConfig): RequestHandler {
  const policy = apiContentSecurityPolicy(config);
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', policy);
    next();
  };
}
