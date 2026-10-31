// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { AuthContext } from './auth.types';
import { timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import type { AppConfig } from '../config/config';

export const ACCESS_COOKIE = 'vaani_at';
export const REFRESH_COOKIE = 'vaani_rt';
export const CSRF_COOKIE = 'vaani_csrf';
/** Refresh cookies are only sent to auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  refreshExpiresAt: Date;
}

export function setAuthCookies(res: Response, config: AppConfig, tokens: AuthTokens): void {
  const common = {
    secure: config.cookieSecure,
    sameSite: 'lax' as const,
    domain: config.cookieDomain,
    path: '/',
  };
  res.cookie(ACCESS_COOKIE, tokens.accessToken, {
    ...common,
    httpOnly: true,
    maxAge: config.accessTtlSeconds * 1000,
  });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...common,
    httpOnly: true,
    path: REFRESH_COOKIE_PATH,
    expires: tokens.refreshExpiresAt,
  });
  res.cookie(CSRF_COOKIE, tokens.csrfToken, {
    ...common,
    httpOnly: false,
    expires: tokens.refreshExpiresAt,
  });
}

export function clearAuthCookies(res: Response, config: AppConfig): void {
  const common = {
    secure: config.cookieSecure,
    sameSite: 'lax' as const,
    domain: config.cookieDomain,
  };
  res.clearCookie(ACCESS_COOKIE, { ...common, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...common, path: REFRESH_COOKIE_PATH });
  res.clearCookie(CSRF_COOKIE, { ...common, path: '/' });
}

export function safeEquals(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export function toPublicAuth(auth: AuthContext): AuthContext {
  return { ...auth };
}
