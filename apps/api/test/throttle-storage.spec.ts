// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  IoredisThrottleCounters,
  RedisThrottlerStorage,
  type ThrottleCounters,
  type ThrottleWindow,
} from '../src/common/redis';
import type { Redis } from 'ioredis';

/** Counts hits the way a fixed Redis window would, and records what the limiter asked for. */
class FakeCounters implements ThrottleCounters {
  readonly asked: { key: string; windowMs: number }[] = [];
  private readonly hits = new Map<string, number>();

  async incrWithWindow(
    key: string,
    windowMs: number,
  ): Promise<{ hits: number; remainingMs: number }> {
    this.asked.push({ key, windowMs });
    const count = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, count);
    return { hits: count, remainingMs: Math.max(0, windowMs - count * 1_000) };
  }
}

describe('phase 4A: Redis-backed throttle storage', () => {
  it('allows exactly the limit and then blocks, reporting the window that is left', async () => {
    const storage = new RedisThrottlerStorage(new FakeCounters());
    const results: ThrottleWindow[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      results.push(await storage.increment('agent-key', 60_000, 3, 0, 'default'));
    }
    expect(results.map((record) => [record.totalHits, record.isBlocked])).toEqual([
      [1, false],
      [2, false],
      [3, false],
      [4, true],
    ]);
    expect(results[3]?.timeToBlockExpire).toBe(0);
    expect(results[0]?.timeToExpire).toBe(59);
    expect(results[3]?.timeToExpire).toBe(56);
  });

  it('keeps separate counters per throttler so one route cannot drain another', async () => {
    const counters = new FakeCounters();
    const storage = new RedisThrottlerStorage(counters);
    await storage.increment('same-agent', 60_000, 3, 0, 'default');
    await storage.increment('same-agent', 60_000, 15, 0, 'callSync');
    expect(counters.asked.map((entry) => entry.key)).toEqual([
      'vaani:throttle:default:same-agent',
      'vaani:throttle:callSync:same-agent',
    ]);
  });

  it('opens the window with INCR, fixes it with PEXPIRE NX and reads it back with PTTL', async () => {
    const calls: string[] = [];
    const chain = {
      incr(key: string) {
        calls.push(`INCR ${key}`);
        return chain;
      },
      pexpire(key: string, ms: number, mode: string) {
        calls.push(`PEXPIRE ${key} ${ms} ${mode}`);
        return chain;
      },
      pttl(key: string) {
        calls.push(`PTTL ${key}`);
        return chain;
      },
      async exec() {
        calls.push('EXEC');
        return [
          [null, 2],
          [null, 1],
          [null, 41_000],
        ];
      },
    };
    const counters = new IoredisThrottleCounters({ multi: () => chain } as unknown as Redis);
    await expect(counters.incrWithWindow('vaani:throttle:default:abc', 60_000)).resolves.toEqual({
      hits: 2,
      remainingMs: 41_000,
    });
    // NX matters: refreshing the TTL on every hit would let a looping client stay blocked forever.
    expect(calls).toEqual([
      'INCR vaani:throttle:default:abc',
      'PEXPIRE vaani:throttle:default:abc 60000 NX',
      'PTTL vaani:throttle:default:abc',
      'EXEC',
    ]);
  });

  it('treats a key that lost its expiry as a fresh full window instead of an eternal one', async () => {
    const chain = {
      incr() {
        return chain;
      },
      pexpire() {
        return chain;
      },
      pttl() {
        return chain;
      },
      async exec() {
        return [
          [null, 1],
          [null, 0],
          [null, -1],
        ];
      },
    };
    const counters = new IoredisThrottleCounters({ multi: () => chain } as unknown as Redis);
    await expect(counters.incrWithWindow('k', 30_000)).resolves.toEqual({
      hits: 1,
      remainingMs: 30_000,
    });
  });

  it('refuses a Redis that cannot fix the window, instead of leaving an eternal counter', async () => {
    const chain = {
      incr() {
        return chain;
      },
      pexpire() {
        return chain;
      },
      pttl() {
        return chain;
      },
      async exec() {
        return [
          [null, 1],
          [new Error("ERR syntax error, 'NX' needs Redis 7"), null],
          [null, -1],
        ];
      },
    };
    const counters = new IoredisThrottleCounters({ multi: () => chain } as unknown as Redis);
    await expect(counters.incrWithWindow('k', 30_000)).rejects.toThrow('syntax error');
  });

  it('surfaces a Redis error rather than failing open', async () => {
    const chain = {
      incr() {
        return chain;
      },
      pexpire() {
        return chain;
      },
      pttl() {
        return chain;
      },
      async exec() {
        return [
          [new Error('READONLY'), null],
          [null, 1],
          [null, 1],
        ];
      },
    };
    const counters = new IoredisThrottleCounters({ multi: () => chain } as unknown as Redis);
    await expect(counters.incrWithWindow('k', 30_000)).rejects.toThrow('READONLY');
  });
});
