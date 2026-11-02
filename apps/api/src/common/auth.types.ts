// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { Request } from 'express';
import type { ApiKeyScope, Locale } from '@vaani/shared';
import type { Permission } from '@vaani/shared';

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  locale: Locale;
  timezone: string;
  orgId: string | null;
  roleKey: string | null;
  permissions: Permission[];
  /** Present only for tenant API keys. Routes must explicitly opt in to them. */
  apiScopes?: readonly ApiKeyScope[];
  apiKeyId?: string;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
  /** How this request authenticated. CSRF double-submit applies to cookies only. */
  authMethod?: 'cookie' | 'bearer';
  /** Set when the bearer token was a tenant API key rather than a session. */
  apiKeyId?: string;
  requestId: string;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  org: string | null;
  iss: string;
  aud: string;
  iat?: number;
  exp?: number;
}
