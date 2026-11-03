// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from './auth.types';
import { AppError } from './app-error';
import { CSRF_COOKIE, safeEquals } from './cookies';
import { ALLOW_ANY_ORIGIN_KEY } from './decorators';
import { APP_CONFIG, type AppConfig } from '../config/config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Two independent checks on cookie-authenticated browsers:
 * 1. Any mutating request with an Origin header must come from the web app.
 * 2. Authenticated mutations need the double-submit CSRF token.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (SAFE_METHODS.has(request.method)) return true;

    const anyOrigin = this.reflector.getAllAndOverride<boolean>(ALLOW_ANY_ORIGIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const origin = request.header('origin');
    if (origin && origin !== this.config.webOrigin && !anyOrigin) {
      throw new AppError(403, 'FORBIDDEN', 'Request origin is not allowed');
    }

    if (!request.auth) return true;
    // Bearer requests carry no ambient authority, so there is nothing for a
    // cross-site page to borrow. The double-submit check stays for cookies.
    if (request.authMethod === 'bearer') return true;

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
