// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { findRepoRoot } from './config/config';
import { WebhookOutboxService, type WebhookDrainReport } from './webhooks/webhook-outbox.service';

/** How many batches one manual run may claim before it stops and reports a backlog. */
const MAX_ROUNDS = 50;

/**
 * Manual outbound-webhook drain. Safe alongside a running API: the claim function
 * leases rows, so two drains never deliver the same event. Run it from a host cron
 * when WEBHOOK_AUTO_DRAIN=false, or by hand after fixing a receiver.
 */
async function main(): Promise<void> {
  try {
    process.loadEnvFile(path.join(findRepoRoot(process.cwd()), '.env'));
  } catch {
    // The environment may come from the platform instead.
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const outbox = app.get(WebhookOutboxService);

  const totals: WebhookDrainReport & { rounds: number } = {
    claimed: 0,
    delivered: 0,
    retrying: 0,
    dead: 0,
    rounds: 0,
  };
  let more = true;
  while (more && totals.rounds < MAX_ROUNDS) {
    const report = await outbox.drainOnce();
    totals.rounds += 1;
    totals.claimed += report.claimed;
    totals.delivered += report.delivered;
    totals.retrying += report.retrying;
    totals.dead += report.dead;
    more = report.claimed > 0;
  }

  process.stdout.write(
    `${JSON.stringify({ ...totals, drainSchedule: outbox.schedule(), ranAt: new Date().toISOString() })}\n`,
  );
  await app.close();
}

main().catch((error: unknown) => {
  process.stderr.write(`webhook drain failed: ${error instanceof Error ? error.message : error}\n`);
  process.exitCode = 1;
});
