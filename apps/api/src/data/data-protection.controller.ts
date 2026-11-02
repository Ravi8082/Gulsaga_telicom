// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  PERMISSIONS,
  createErasureRequestSchema,
  rejectErasureRequestSchema,
  type CreateErasureRequestInput,
  type ErasureRequestRow,
  type ErasureResult,
  type RejectErasureRequestInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DataProtectionService } from './data-protection.service';

/**
 * Export is a browser download; the erasure queue is decision-making. API keys
 * get neither: no route here opts in to an API scope.
 */
@Controller('data')
export class DataProtectionController {
  constructor(private readonly data: DataProtectionService) {}

  @Get('export')
  @RequirePermissions(PERMISSIONS.DATA_EXPORT)
  async export(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const result = await this.data.exportOrganization(auth, req);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return result.json;
  }

  @Get('erasure-requests')
  @RequirePermissions(PERMISSIONS.DATA_DELETE)
  listErasureRequests(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
  ): Promise<ErasureRequestRow[]> {
    return this.data.listErasureRequests(auth);
  }

  /** Any member can raise a request for a lead they can see; only owners decide. */
  @Post('erasure-requests')
  @HttpCode(201)
  requestErasure(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createErasureRequestSchema)) body: CreateErasureRequestInput,
    @Req() req: AuthedRequest,
  ): Promise<ErasureRequestRow> {
    return this.data.requestErasure(auth, body, req);
  }

  @Post('erasure-requests/:id/approve')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DATA_DELETE)
  approve(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) requestId: string,
    @Req() req: AuthedRequest,
  ): Promise<ErasureResult> {
    return this.data.approveErasure(auth, requestId, req);
  }

  @Post('erasure-requests/:id/reject')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DATA_DELETE)
  reject(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(rejectErasureRequestSchema)) body: RejectErasureRequestInput,
    @Req() req: AuthedRequest,
  ): Promise<ErasureRequestRow> {
    return this.data.rejectErasure(auth, requestId, body, req);
  }
}
