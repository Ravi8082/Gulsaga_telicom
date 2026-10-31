// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  PERMISSIONS,
  callListQuerySchema,
  callLogSyncSchema,
  createCallSchema,
  updateCallSchema,
  type CallDetail,
  type CallListQuery,
  type CallLogSyncResult,
  type CallRecordingInfo,
  type CallRow,
  type CreateCallInput,
  type Paginated,
  type UpdateCallInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireAnyPermissions, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CallsService } from './calls.service';

const CALL_VIEW_PERMISSIONS = [
  PERMISSIONS.CALLS_VIEW_OWN,
  PERMISSIONS.CALLS_VIEW_TEAM,
  PERMISSIONS.CALLS_VIEW_ALL,
] as const;

/**
 * Per-agent budgets, on top of the global limit. A handset syncs every six hours, so 15/min only
 * a runaway loop can reach; 60/min for wrap-ups leaves room to flush a day's queue after an outage.
 */
const CALL_SYNC_LIMIT_PER_MINUTE = 15;
const CALL_WRITE_LIMIT_PER_MINUTE = 60;

@Controller('calls')
@RequireAnyPermissions(...CALL_VIEW_PERMISSIONS)
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  @Get()
  list(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(callListQuerySchema)) query: CallListQuery,
  ): Promise<Paginated<CallRow>> {
    return this.calls.list(auth, query);
  }

  @Get(':id')
  detail(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
  ): Promise<CallDetail> {
    return this.calls.getDetail(auth, callId);
  }

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: CALL_WRITE_LIMIT_PER_MINUTE, ttl: 60_000 } })
  @RequirePermissions(PERMISSIONS.CALLS_LOG)
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createCallSchema)) body: CreateCallInput,
    @Req() req: AuthedRequest,
  ): Promise<CallDetail> {
    return this.calls.create(auth, body, req);
  }

  @Patch(':id')
  @HttpCode(200)
  @Throttle({ default: { limit: CALL_WRITE_LIMIT_PER_MINUTE, ttl: 60_000 } })
  @RequirePermissions(PERMISSIONS.CALLS_LOG)
  update(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body(new ZodValidationPipe(updateCallSchema)) body: UpdateCallInput,
    @Req() req: AuthedRequest,
  ): Promise<CallDetail> {
    return this.calls.update(auth, callId, body, req);
  }

  @Post('sync')
  @HttpCode(200)
  @Throttle({ default: { limit: CALL_SYNC_LIMIT_PER_MINUTE, ttl: 60_000 } })
  @RequirePermissions(PERMISSIONS.CALLS_LOG)
  sync(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(callLogSyncSchema)) body: { entries: unknown[] },
    @Req() req: AuthedRequest,
  ): Promise<CallLogSyncResult> {
    return this.calls.syncCallLog(auth, body.entries, req);
  }

  @Put(':id/recording')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.RECORDINGS_UPLOAD)
  uploadRecording(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Req() req: AuthedRequest,
  ): Promise<CallRecordingInfo> {
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const mimeType = (req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const consent = req.header('x-recording-consent') === 'confirmed';
    return this.calls.uploadRecording(auth, callId, mimeType, data, consent, req);
  }

  @Get(':id/recording')
  @RequirePermissions(PERMISSIONS.RECORDINGS_LISTEN)
  async downloadRecording(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | void> {
    const file = await this.calls.playRecording(auth, callId, req);
    if (file.kind === 'url') {
      // The bucket serves the bytes; this response only carries the pointer.
      res.setHeader('Cache-Control', 'private, no-store');
      res.redirect(307, file.url);
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('Content-Disposition', `inline; filename="call-${callId}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.stream);
  }

  @Delete(':id/recording')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.RECORDINGS_UPLOAD)
  async removeRecording(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    await this.calls.deleteRecording(auth, callId, req);
  }
}
