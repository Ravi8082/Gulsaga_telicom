// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash } from 'node:crypto';
import type { AuthedRequest } from './auth.types';

/** Only a hash of the client address is stored; the raw address never reaches the database. */
export function auditRequestMeta(req?: AuthedRequest): {
  ipHash: string | null;
  requestId: string | null;
} {
  const ip = req?.ip ?? req?.socket?.remoteAddress ?? '';
  return {
    ipHash: ip ? createHash('sha256').update(ip).digest('hex') : null,
    requestId: req?.requestId ?? null,
  };
}
