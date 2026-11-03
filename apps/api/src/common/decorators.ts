// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  type CanActivate,
  type ExecutionContext as NestExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ApiKeyScope, Permission } from '@vaani/shared';
import { AppError } from './app-error';
import type { AuthContext, AuthedRequest } from './auth.types';

export const IS_PUBLIC_KEY = 'vaani:isPublic';
export const PERMISSIONS_KEY = 'vaani:permissions';
export const ANY_PERMISSIONS_KEY = 'vaani:anyPermissions';
export const API_SCOPES_KEY = 'vaani:apiScopes';
export const ALLOW_ANY_ORIGIN_KEY = 'vaani:allowAnyOrigin';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Opts an unauthenticated endpoint out of the same-origin CSRF check so it can be
 * called from a customer's own website. Only meaningful together with `@Public()`
 * and with CORS explicitly opened for the same path in main.ts.
 */
export const AllowAnyOrigin = (): MethodDecorator => SetMetadata(ALLOW_ANY_ORIGIN_KEY, true);

export const RequirePermissions = (
  ...permissions: Permission[]
): MethodDecorator & ClassDecorator => SetMetadata(PERMISSIONS_KEY, permissions);

/** Succeeds when the caller holds at least one of the listed permissions. */
export const RequireAnyPermissions = (
  ...permissions: Permission[]
): MethodDecorator & ClassDecorator => SetMetadata(ANY_PERMISSIONS_KEY, permissions);

/**
 * Marks an endpoint a tenant API key may call, provided the key holds every
 * listed scope. API keys are denied everywhere else, including routes that have
 * no permission requirement at all — opt-in only.
 */
export const RequireApiScopes = (...scopes: ApiKeyScope[]): MethodDecorator & ClassDecorator =>
  SetMetadata(API_SCOPES_KEY, scopes);

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (!request.auth) throw new AppError(401, 'UNAUTHORIZED', 'Sign in to continue');
    return request.auth;
  },
);

export const RequestId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    return request.requestId ?? 'unknown';
  },
);

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: NestExecutionContext): boolean {
    const apiScopes = this.reflector.getAllAndOverride<ApiKeyScope[]>(API_SCOPES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const anyOf = this.reflector.getAllAndOverride<Permission[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const auth = request.auth;

    // A key's scopes replace role permissions entirely. Without an explicit
    // endpoint opt-in the key is refused, even where no permission is needed.
    if (auth?.apiScopes) {
      if (!auth.orgId) {
        throw new AppError(403, 'NO_ACTIVE_ORG', 'Create or join an organization first');
      }
      const allowed =
        apiScopes &&
        apiScopes.length > 0 &&
        apiScopes.every((scope) => auth.apiScopes?.includes(scope));
      if (!allowed) {
        throw new AppError(403, 'FORBIDDEN', 'This API key is not allowed to call this endpoint.');
      }
      return true;
    }

    const needsAll = required && required.length > 0;
    const needsAny = anyOf && anyOf.length > 0;
    if (!needsAll && !needsAny) return true;

    if (!auth) throw new AppError(401, 'UNAUTHORIZED', 'Sign in to continue');
    if (!auth.orgId) {
      throw new AppError(403, 'NO_ACTIVE_ORG', 'Create or join an organization first');
    }
    if (required && required.some((permission) => !auth.permissions.includes(permission))) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this area.');
    }
    if (anyOf && !anyOf.some((permission) => auth.permissions.includes(permission))) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this area.');
    }
    return true;
  }
}
