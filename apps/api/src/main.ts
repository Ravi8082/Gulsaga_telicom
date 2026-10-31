// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { RECORDING_MAX_BYTES } from '@vaani/shared';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/errors.filter';
import { JsonLogger } from './common/logger.service';
import { contentSecurityPolicy } from './common/security-headers';
import { APP_CONFIG, findRepoRoot, type AppConfig } from './config/config';

async function bootstrap(): Promise<void> {
  try {
    process.loadEnvFile(path.join(findRepoRoot(process.cwd()), '.env'));
  } catch {
    // The file is optional when the environment is provided by the platform.
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const config = app.get<AppConfig>(APP_CONFIG);
  const logger = app.get(JsonLogger);

  app.useLogger(logger);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(contentSecurityPolicy(config));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  // Recording uploads are raw audio bodies, not JSON. The MIME allowlist and the
  // 25 MB cap are enforced again in the calls service and by the database.
  app.use('/api/v1/calls', express.raw({ type: 'audio/*', limit: RECORDING_MAX_BYTES }));
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: config.webOrigin,
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });
  if (config.trustProxy) app.set('trust proxy', 1);
  app.useGlobalFilters(new AllExceptionsFilter(logger));
  app.enableShutdownHooks();

  await app.listen(config.port);
  logger.log({ event: 'api.started', port: config.port, env: config.nodeEnv });
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    `${JSON.stringify({ level: 'fatal', event: 'api.start_failed', message })}\n`,
  );
  process.exit(1);
});
