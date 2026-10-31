// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthContext } from './auth.types';

/**
 * Limits follow the signed-in agent, not the IP. A call centre sits behind one office IP, so an
 * IP-only budget would let one handset's runaway sync lock out every teammate. Requests with no
 * session (sign-in, public forms) keep the IP tracker and their own tighter limits.
 *
 * This guard runs after AuthGuard, which only attaches `req.auth` and rejects on public routes.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const auth = req['auth'] as AuthContext | undefined;
    if (auth) return `user:${auth.orgId ?? 'no-org'}:${auth.userId}`;
    return super.getTracker(req);
  }
}
