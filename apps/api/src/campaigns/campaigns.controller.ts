// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  campaignActionSchema,
  createCampaignSchema,
  type CampaignActionInput,
  type CampaignDetail,
  type CampaignRow,
  type CreateCampaignInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CampaignsService } from './campaigns.service';

@Controller('campaigns')
@RequirePermissions(PERMISSIONS.CAMPAIGNS_MANAGE)
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  list(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<CampaignRow[]> {
    return this.campaigns.list(auth);
  }

  @Get(':id')
  detail(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) campaignId: string,
  ): Promise<CampaignDetail> {
    return this.campaigns.getDetail(auth, campaignId);
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createCampaignSchema)) body: CreateCampaignInput,
    @Req() req: AuthedRequest,
  ): Promise<CampaignDetail> {
    return this.campaigns.create(auth, body, req);
  }

  @Post(':id/action')
  @HttpCode(200)
  act(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) campaignId: string,
    @Body(new ZodValidationPipe(campaignActionSchema)) body: CampaignActionInput,
    @Req() req: AuthedRequest,
  ): Promise<CampaignDetail> {
    return this.campaigns.act(auth, campaignId, body, req);
  }
}
