// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import { Queue } from 'bullmq';
import { createRedis } from '../common/redis';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { RecordingRetentionService, type RetentionReport } from '../storage/retention.service';

export const RETENTION_QUEUE = 'vaani-retention';

/**
 * The daily recording sweep, on a queue instead of a host cron.
 *
 * Disabled while REDIS_URL is empty, so a laptop or the test suite never needs Redis; `npm run
 * retention` stays the fallback for those installs. Repeatable jobs are keyed by name and pattern,
 * so several API replicas scheduling the same sweep produce one schedule, not several.
 */
@Injectable()
export class RetentionQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionQueue.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly retention: RecordingRetentionService,
  ) {}

  get enabled(): boolean {
    return this.config.redisUrl !== '';
  }

  /** What this process is doing right now; read by the startup log and the queue tests. */
  status(): { enabled: boolean; queue: string; cron: string; worker: boolean } {
    return {
      enabled: this.enabled,
      queue: RETENTION_QUEUE,
      cron: this.config.retentionCron,
      worker: this.worker !== null,
    };
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.log('Retention sweep runs only through "npm run retention" (REDIS_URL is empty)');
      return;
    }
    const queueConnection = createRedis(this.config.redisUrl, true);
    const workerConnection = createRedis(this.config.redisUrl, true);
    this.queue = new Queue(RETENTION_QUEUE, { connection: queueConnection });
    // Upserting by id means a restart — or a second replica — keeps one schedule, not many.
    await this.queue.upsertJobScheduler(
      'retention-sweep',
      { pattern: this.config.retentionCron, tz: this.config.retentionTimezone },
      {
        name: 'sweep',
        data: { batch: this.config.retentionBatch },
        opts: { removeOnComplete: 50, removeOnFail: 50 },
      },
    );
    this.worker = new Worker(RETENTION_QUEUE, (job: Job) => this.sweep(job), {
      connection: workerConnection,
      concurrency: 1,
    });
    this.worker.on('failed', (job: Job | undefined, error: Error) => {
      // Job data holds no customer content, so the message is safe to log.
      this.logger.error(`Retention sweep failed (${job?.id ?? 'unknown'}): ${error.message}`);
    });
    this.logger.log(`Retention sweep scheduled: ${this.config.retentionCron}`);
  }

  async onModuleDestroy(): Promise<void> {
    const worker = this.worker;
    const queue = this.queue;
    this.worker = null;
    this.queue = null;
    await worker?.close();
    await queue?.close();
  }

  private async sweep(job: Job): Promise<{ recordingsRemoved: number; organizations: number }> {
    const batch = readBatch(job.data, this.config.retentionBatch);
    const report: RetentionReport = await this.retention.run(batch);
    this.logger.log(
      `Retention sweep removed ${report.recordingsRemoved} recording(s), ${report.messagesRemoved} message(s) and ${report.transcriptsRemoved} transcript(s) across ${report.organizations} organization(s)`,
    );
    return { recordingsRemoved: report.recordingsRemoved, organizations: report.organizations };
  }
}

function readBatch(data: unknown, fallback: number): number {
  const batch = (data as { batch?: unknown } | undefined)?.batch;
  return typeof batch === 'number' && Number.isInteger(batch) && batch >= 1 && batch <= 1000
    ? batch
    : fallback;
}
