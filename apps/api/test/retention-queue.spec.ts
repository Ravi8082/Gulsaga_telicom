// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

jest.mock('bullmq', () => {
  const scheduled: unknown[][] = [];
  const closed: string[] = [];
  const handlers: { run: (job: { data: unknown }) => Promise<unknown> }[] = [];
  const queueNames: string[] = [];

  class Queue {
    constructor(name: string) {
      queueNames.push(name);
    }
    async upsertJobScheduler(...args: unknown[]): Promise<unknown> {
      scheduled.push(args);
      return {};
    }
    async close(): Promise<void> {
      closed.push('queue');
    }
  }

  class Worker {
    constructor(name: string, handler: (job: { data: unknown }) => Promise<unknown>) {
      queueNames.push(name);
      handlers.push({ run: handler });
    }
    on(): void {}
    async close(): Promise<void> {
      closed.push('worker');
    }
  }

  return {
    Queue,
    Worker,
    __scheduled: scheduled,
    __closed: closed,
    __handlers: handlers,
    __names: queueNames,
  };
});

// A real Redis client would start connecting to a host that does not exist in this environment.
jest.mock('../src/common/redis', () => ({ createRedis: () => ({}) }));

import type { AppConfig } from '../src/config/config';
import type { RecordingRetentionService, RetentionReport } from '../src/storage/retention.service';
import { RETENTION_QUEUE, RetentionQueue } from '../src/queue/retention.queue';

interface BullmqMock {
  __scheduled: unknown[][];
  __closed: string[];
  __handlers: { run: (job: { data: unknown }) => Promise<unknown> }[];
  __names: string[];
}

const bullmq = jest.requireMock('bullmq') as BullmqMock;

function queueConfig(overrides: Partial<AppConfig>): AppConfig {
  return {
    redisUrl: '',
    retentionCron: '10 2 * * *',
    retentionTimezone: 'Asia/Kolkata',
    retentionBatch: 200,
    ...overrides,
  } as AppConfig;
}

class FakeRetention {
  readonly batches: number[] = [];
  async run(batch: number): Promise<RetentionReport> {
    this.batches.push(batch);
    return {
      driver: 'local',
      recordingsRemoved: 4,
      messagesRemoved: 0,
      transcriptsRemoved: 0,
      organizations: 2,
    };
  }
}

describe('phase 4A: BullMQ retention sweep', () => {
  let retention: FakeRetention;

  beforeEach(() => {
    bullmq.__scheduled.length = 0;
    bullmq.__closed.length = 0;
    bullmq.__handlers.length = 0;
    bullmq.__names.length = 0;
    retention = new FakeRetention();
  });

  it('stays inert while REDIS_URL is empty, which is how the tests and a laptop run', async () => {
    const queue = new RetentionQueue(
      queueConfig({}),
      retention as unknown as RecordingRetentionService,
    );
    expect(queue.enabled).toBe(false);
    await queue.onModuleInit();
    expect(bullmq.__names).toEqual([]);
    expect(bullmq.__scheduled).toEqual([]);
    expect(queue.status()).toEqual({
      enabled: false,
      queue: RETENTION_QUEUE,
      cron: '10 2 * * *',
      worker: false,
    });
  });

  it('schedules one upserted sweep, so a restart or a second replica cannot pile up crons', async () => {
    const queue = new RetentionQueue(
      queueConfig({ redisUrl: 'redis://127.0.0.1:6379', retentionCron: '30 1 * * *' }),
      retention as unknown as RecordingRetentionService,
    );
    await queue.onModuleInit();

    expect(bullmq.__names).toEqual([RETENTION_QUEUE, RETENTION_QUEUE]);
    expect(bullmq.__scheduled).toHaveLength(1);
    const [schedulerId, repeat, template] = bullmq.__scheduled[0] ?? [];
    expect(schedulerId).toBe('retention-sweep');
    expect(repeat).toEqual({ pattern: '30 1 * * *', tz: 'Asia/Kolkata' });
    expect(template).toEqual({
      name: 'sweep',
      data: { batch: 200 },
      opts: { removeOnComplete: 50, removeOnFail: 50 },
    });
    expect(queue.status().worker).toBe(true);
  });

  it('runs the sweep when the worker takes the job and returns a summary without customer data', async () => {
    const queue = new RetentionQueue(
      queueConfig({ redisUrl: 'redis://127.0.0.1:6379' }),
      retention as unknown as RecordingRetentionService,
    );
    await queue.onModuleInit();
    const handler = bullmq.__handlers[0];
    expect(handler).toBeDefined();

    await expect(handler?.run({ data: { batch: 75 } })).resolves.toEqual({
      recordingsRemoved: 4,
      organizations: 2,
    });
    expect(retention.batches).toEqual([75]);
  });

  it('falls back to the configured batch when job data is missing or out of range', async () => {
    const queue = new RetentionQueue(
      queueConfig({ redisUrl: 'redis://127.0.0.1:6379', retentionBatch: 120 }),
      retention as unknown as RecordingRetentionService,
    );
    await queue.onModuleInit();
    const handler = bullmq.__handlers[0];
    await handler?.run({ data: {} });
    await handler?.run({ data: { batch: 5000 } });
    await handler?.run({ data: undefined });
    expect(retention.batches).toEqual([120, 120, 120]);
  });

  it('closes the worker and the queue on shutdown', async () => {
    const queue = new RetentionQueue(
      queueConfig({ redisUrl: 'redis://127.0.0.1:6379' }),
      retention as unknown as RecordingRetentionService,
    );
    await queue.onModuleInit();
    await queue.onModuleDestroy();
    expect(bullmq.__closed).toEqual(['worker', 'queue']);
    expect(queue.status().worker).toBe(false);
    await queue.onModuleDestroy();
  });
});
