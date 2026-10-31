// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import 'reflect-metadata';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/errors.filter';
import { JsonLogger } from './common/logger.service';
import { APP_CONFIG, findRepoRoot, type AppConfig } from './config/config';

async function bootstrap(): Promise<void> {
  try {
    process.loadEnvFile(path.join(findRepoRoot(process.cwd()), '.env'));
  } catch {
    // The file is optional when the environment is provided by the platform.
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const config = app.get<AppConfig>(APP_CONFIG);
  const logger = app.get(JsonLogger);

  app.useLogger(logger);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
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
