// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  importRowsSchema,
  PERMISSIONS,
  type ImportPreviewResult,
  type ImportResult,
  type ImportRowsInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireAnyPermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { ImportsService } from './imports.service';

@Controller('imports')
@RequireAnyPermissions(
  PERMISSIONS.LEADS_VIEW_OWN,
  PERMISSIONS.LEADS_VIEW_TEAM,
  PERMISSIONS.LEADS_VIEW_ALL,
)
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post('preview')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  preview(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(importRowsSchema)) body: ImportRowsInput,
    @Req() req: AuthedRequest,
  ): Promise<ImportPreviewResult> {
    return this.imports.preview(auth, body, req);
  }

  @Post(':id/commit')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  commit(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) importId: string,
    @Req() req: AuthedRequest,
  ): Promise<ImportResult> {
    return this.imports.commit(auth, importId, req);
  }
}
