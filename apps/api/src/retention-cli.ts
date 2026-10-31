// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { findRepoRoot } from './config/config';
import { RecordingRetentionService } from './storage/retention.service';

/**
 * Recording retention sweep. Run it from a host cron once a day; it is
 * idempotent and reports how much it removed.
 */
async function main(): Promise<void> {
  try {
    process.loadEnvFile(path.join(findRepoRoot(process.cwd()), '.env'));
  } catch {
    // The environment may come from the platform instead.
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const batch = Number(process.env.RETENTION_BATCH ?? 200);
  if (!Number.isInteger(batch) || batch < 1 || batch > 1000) {
    throw new Error('RETENTION_BATCH must be an integer between 1 and 1000');
  }

  const report = await app.get(RecordingRetentionService).run(batch);
  process.stdout.write(
    `${JSON.stringify({ ...report, ranAt: new Date().toISOString(), batch })}\n`,
  );
  await app.close();
}

main().catch((error: unknown) => {
  process.stderr.write(
    `retention sweep failed: ${error instanceof Error ? error.message : error}\n`,
  );
  process.exitCode = 1;
});
