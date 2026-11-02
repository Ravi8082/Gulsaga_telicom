// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  PERMISSIONS,
  followUpListQuerySchema,
  sendFollowUpSchema,
  type FollowUpListQuery,
  type FollowUpMessageRow,
  type Paginated,
  type SendFollowUpInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireAnyPermissions, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { FollowUpsService } from './follow-ups.service';

const LEAD_VIEW_PERMISSIONS = [
  PERMISSIONS.LEADS_VIEW_OWN,
  PERMISSIONS.LEADS_VIEW_TEAM,
  PERMISSIONS.LEADS_VIEW_ALL,
] as const;

@Controller('follow-ups')
@RequireAnyPermissions(...LEAD_VIEW_PERMISSIONS)
export class FollowUpsController {
  constructor(private readonly followUps: FollowUpsService) {}

  @Get()
  list(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(followUpListQuerySchema)) query: FollowUpListQuery,
  ): Promise<Paginated<FollowUpMessageRow>> {
    return this.followUps.list(auth, query);
  }

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @RequirePermissions(PERMISSIONS.FOLLOW_UPS_SEND)
  send(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(sendFollowUpSchema)) body: SendFollowUpInput,
    @Req() req: AuthedRequest,
  ): Promise<FollowUpMessageRow> {
    return this.followUps.send(auth, body, req);
  }
}
