// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

export const JWT_ISSUER = 'vaani-crm';
export const JWT_AUDIENCE = 'vaani-web';

export const ARGON2_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};
