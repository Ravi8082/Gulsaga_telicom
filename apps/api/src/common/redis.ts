// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Redis } from 'ioredis';
import type { ThrottlerStorage } from '@nestjs/throttler';

/** Same shape the package's in-memory storage returns (the type itself is not exported). */
export interface ThrottleWindow {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Only the commands the rate limiter needs, so the storage can be tested without a server.
 * `incrWithWindow` must be atomic: a counter that survives its window would lock an agent out
 * for the wrong length of time.
 */
export interface ThrottleCounters {
  incrWithWindow(key: string, windowMs: number): Promise<{ hits: number; remainingMs: number }>;
}

export function createRedis(url: string, forQueue = false): Redis {
  return new Redis(url, {
    // BullMQ requires requests to wait for a reconnect instead of failing after 20 retries.
    maxRetriesPerRequest: forQueue ? null : 2,
    enableOfflineQueue: !forQueue,
    connectTimeout: 5_000,
    retryStrategy: (attempt: number) => Math.min(attempt * 200, 5_000),
  });
}

const PREFIX = 'vaani:throttle:';

export class IoredisThrottleCounters implements ThrottleCounters {
  constructor(private readonly redis: Redis) {}

  async incrWithWindow(
    key: string,
    windowMs: number,
  ): Promise<{ hits: number; remainingMs: number }> {
    const reply = await this.redis.multi().incr(key).pexpire(key, windowMs, 'NX').pttl(key).exec();
    if (!reply) throw new Error('Redis transaction had no reply');
    const [hitsError, hits] = reply[0] ?? [new Error('Redis INCR had no reply'), 0];
    if (hitsError) throw hitsError;
    // PEXPIRE … NX needs Redis 7. If it is refused the counter would never expire, so an agent that
    // trips the limit once stays blocked forever — say so loudly instead of silently.
    const [windowError] = reply[1] ?? [];
    if (windowError) throw windowError;
    const [, pttl] = reply[2] ?? [null, windowMs];
    return {
      hits: Number(hits),
      // -1 means the key somehow has no expiry, so treat the whole window as remaining.
      remainingMs: Number(pttl) > 0 ? Number(pttl) : windowMs,
    };
  }
}

export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly counters: ThrottleCounters) {}

  private key(key: string, throttlerName: string): string {
    return `${PREFIX}${throttlerName}:${key}`;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottleWindow> {
    const { hits, remainingMs } = await this.counters.incrWithWindow(
      this.key(key, throttlerName),
      ttl,
    );
    const timeToExpire = Math.max(0, Math.ceil(remainingMs / 1000));
    const blocked = hits > limit;
    return {
      totalHits: hits,
      timeToExpire,
      isBlocked: blocked,
      // No route here sets blockDuration, so a block always lifts with the window itself.
      timeToBlockExpire: blocked && blockDuration > 0 ? Math.ceil(blockDuration / 1000) : 0,
    };
  }
}
