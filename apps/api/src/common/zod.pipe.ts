// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { ZodTypeAny } from 'zod';
import type { PipeTransform } from '@nestjs/common';
import { AppError } from './app-error';

/** Validates and strips input with a shared Zod schema. */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodTypeAny) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      const details: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join('.') : '_';
        const bucket = details[key] ?? [];
        bucket.push(issue.message);
        details[key] = bucket;
      }
      throw new AppError(422, 'VALIDATION_FAILED', 'Please check the highlighted fields', details);
    }
    return result.data;
  }
}
