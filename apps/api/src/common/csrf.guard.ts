// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { AuthedRequest } from './auth.types';
import { AppError } from './app-error';
import { CSRF_COOKIE, safeEquals } from './cookies';
import { APP_CONFIG, type AppConfig } from '../config/config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Two independent checks on cookie-authenticated browsers:
 * 1. Any mutating request with an Origin header must come from the web app.
 * 2. Authenticated mutations need the double-submit CSRF token.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (SAFE_METHODS.has(request.method)) return true;

    const origin = request.header('origin');
    if (origin && origin !== this.config.webOrigin) {
      throw new AppError(403, 'FORBIDDEN', 'Request origin is not allowed');
    }

    if (!request.auth) return true;

    const header = request.header('x-csrf-token');
    const cookie = request.cookies?.[CSRF_COOKIE] as string | undefined;
    if (!header || !cookie || !safeEquals(header, cookie)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Security check failed. Refresh the page and try again.',
      );
    }
    return true;
  }
}
