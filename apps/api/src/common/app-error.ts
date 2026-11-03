// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'LOCKED'
  | 'EMAIL_NOT_VERIFIED'
  | 'ACCOUNT_SUSPENDED'
  | 'NO_ACTIVE_ORG'
  | 'TOKEN_INVALID'
  | 'PHASE_NOT_AVAILABLE'
  | 'REQUIRE_SIGN_IN'
  | 'ALREADY_MEMBER'
  | 'CONSENT_REQUIRED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_STATE'
  | 'NO_MATCHING_LEADS'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'CREDENTIALS_UNCONFIGURED'
  | 'RECORDING_REQUIRED'
  | 'ERASURE_PENDING'
  | 'ALREADY_DECIDED'
  | 'INTERNAL';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
