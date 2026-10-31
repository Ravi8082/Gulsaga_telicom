// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { Request } from 'express';
import type { Locale } from '@vaani/shared';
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
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
  /** How this request authenticated. CSRF double-submit applies to cookies only. */
  authMethod?: 'cookie' | 'bearer';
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
