// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import { createRedis } from '../common/redis';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { WebhookOutboxService, type WebhookDrainReport } from '../webhooks/webhook-outbox.service';

export const WEBHOOK_QUEUE = 'vaani-webhooks';

/**
 * Drains the outbound webhook queue on a timer.
 *
 * With REDIS_URL set, BullMQ owns the schedule so N API replicas produce one timer and the
 * queue survives a restart. Without Redis the same drain runs on an in-process interval, which
 * is why the events live in Postgres rather than in the queue: the timer is disposable, the
 * outbox is not. Disabled while `WEBHOOK_AUTO_DRAIN=false` or in tests, which drain by hand.
 */
@Injectable()
export class WebhookQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebhookQueue.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly outbox: WebhookOutboxService,
  ) {}

  /** Which scheduler this process started with. */
  status(): { driver: 'bullmq' | 'timer' | 'off'; pollSeconds: number } {
    if (!this.config.webhookAutoDrain)
      return { driver: 'off', pollSeconds: this.config.webhookPollSeconds };
    if (this.config.redisUrl !== '')
      return { driver: 'bullmq', pollSeconds: this.config.webhookPollSeconds };
    return { driver: 'timer', pollSeconds: this.config.webhookPollSeconds };
  }

  async onModuleInit(): Promise<void> {
    const driver = this.status().driver;
    if (driver === 'off') {
      this.logger.log('Webhook drain is off; queued events stay in Postgres until a drain runs');
      return;
    }

    if (driver === 'timer') {
      const pollMs = this.config.webhookPollSeconds * 1000;
      this.timer = setInterval(() => void this.drain(), pollMs);
      // Never hold the process open for a background timer.
      this.timer.unref();
      this.logger.log(
        `Webhook drain scheduled in-process: every ${this.config.webhookPollSeconds}s`,
      );
      return;
    }

    const queueConnection = createRedis(this.config.redisUrl, true);
    const workerConnection = createRedis(this.config.redisUrl, true);
    this.queue = new Queue(WEBHOOK_QUEUE, { connection: queueConnection });
    await this.queue.upsertJobScheduler(
      'webhook-drain',
      { every: this.config.webhookPollSeconds * 1000 },
      {
        name: 'drain',
        data: {},
        opts: { removeOnComplete: 50, removeOnFail: 50 },
      },
    );
    this.worker = new Worker(WEBHOOK_QUEUE, () => this.drain(), {
      connection: workerConnection,
      concurrency: 1,
    });
    this.worker.on('failed', (job: Job | undefined, error: Error) => {
      // Job data holds no customer content, so the message is safe to log.
      this.logger.error(`Webhook drain failed (${job?.id ?? 'unknown'}): ${error.message}`);
    });
    this.logger.log(`Webhook drain scheduled on BullMQ: every ${this.config.webhookPollSeconds}s`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const worker = this.worker;
    const queue = this.queue;
    this.worker = null;
    this.queue = null;
    await worker?.close();
    await queue?.close();
  }

  /** One pass over the queue, never two at once in the same process. */
  async drain(): Promise<WebhookDrainReport | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const report = await this.outbox.drainOnce();
      if (report.claimed > 0) {
        this.logger.log(
          `Webhook drain sent ${report.delivered}, queued ${report.retrying}, dead ${report.dead}`,
        );
      }
      return report;
    } finally {
      this.running = false;
    }
  }
}
