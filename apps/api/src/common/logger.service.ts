// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { LoggerService } from '@nestjs/common';

/**
 * Minimal structured logger. Callers pass explicit fields; request bodies,
 * cookies, tokens and customer data are never logged here.
 */
export class JsonLogger implements LoggerService {
  private write(level: string, payload: unknown, fallbackContext?: string): void {
    const base: Record<string, unknown> =
      payload && typeof payload === 'object'
        ? { level, time: new Date().toISOString(), ...(payload as Record<string, unknown>) }
        : { level, time: new Date().toISOString(), message: String(payload) };
    if (fallbackContext && !('context' in base)) base.context = fallbackContext;
    process.stdout.write(`${JSON.stringify(base)}\n`);
  }

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, context?: string): void {
    this.write('error', message, context);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  fatal(message: unknown, context?: string): void {
    this.write('fatal', message, context);
  }
}
