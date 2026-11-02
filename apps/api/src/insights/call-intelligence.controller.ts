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
  Put,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  PERMISSIONS,
  qaReviewSchema,
  type CallIntelligence,
  type QaReviewInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireAnyPermissions, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CallIntelligenceService } from './call-intelligence.service';

const CALL_VIEW_PERMISSIONS = [
  PERMISSIONS.CALLS_VIEW_OWN,
  PERMISSIONS.CALLS_VIEW_TEAM,
  PERMISSIONS.CALLS_VIEW_ALL,
] as const;

@Controller('calls')
@RequireAnyPermissions(...CALL_VIEW_PERMISSIONS)
export class CallIntelligenceController {
  constructor(private readonly intelligence: CallIntelligenceService) {}

  @Get(':id/intelligence')
  get(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
  ): Promise<CallIntelligence> {
    return this.intelligence.get(auth, callId);
  }

  @Post(':id/analyse')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions(PERMISSIONS.CALLS_ANALYSE)
  analyse(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Req() req: AuthedRequest,
  ): Promise<CallIntelligence> {
    return this.intelligence.analyse(auth, callId, req);
  }

  @Put(':id/qa')
  @RequirePermissions(PERMISSIONS.QA_REVIEW)
  review(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body(new ZodValidationPipe(qaReviewSchema)) body: QaReviewInput,
    @Req() req: AuthedRequest,
  ): Promise<CallIntelligence> {
    return this.intelligence.review(auth, callId, body, req);
  }
}
