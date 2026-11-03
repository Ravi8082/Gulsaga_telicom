// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  PERMISSIONS,
  addIncentiveRuleVersionSchema,
  createIncentiveRuleSchema,
  incentivePreviewQuerySchema,
  updateIncentiveRuleSchema,
  type AddIncentiveRuleVersionInput,
  type CreateIncentiveRuleInput,
  type IncentivePreview,
  type IncentivePreviewQuery,
  type IncentiveRuleDetail,
  type IncentiveRuleRow,
  type UpdateIncentiveRuleInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { IncentivesService } from './incentives.service';

/**
 * Reading estimates is open to every member within their scope; changing the
 * rules is an owner/admin action. Neither route creates a payout.
 */
@Controller('incentives')
@RequirePermissions(PERMISSIONS.INCENTIVES_VIEW)
export class IncentivesController {
  constructor(private readonly incentives: IncentivesService) {}

  @Get('rules')
  listRules(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<IncentiveRuleRow[]> {
    return this.incentives.listRules(auth);
  }

  @Get('rules/:id')
  getRule(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) ruleId: string,
  ): Promise<IncentiveRuleDetail> {
    return this.incentives.getRule(auth, ruleId);
  }

  @Post('rules')
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.INCENTIVES_MANAGE)
  createRule(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createIncentiveRuleSchema)) body: CreateIncentiveRuleInput,
    @Req() req: AuthedRequest,
  ): Promise<IncentiveRuleDetail> {
    return this.incentives.createRule(auth, body, req);
  }

  @Patch('rules/:id')
  @RequirePermissions(PERMISSIONS.INCENTIVES_MANAGE)
  updateRule(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) ruleId: string,
    @Body(new ZodValidationPipe(updateIncentiveRuleSchema)) body: UpdateIncentiveRuleInput,
    @Req() req: AuthedRequest,
  ): Promise<IncentiveRuleDetail> {
    return this.incentives.updateRule(auth, ruleId, body, req);
  }

  @Post('rules/:id/versions')
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.INCENTIVES_MANAGE)
  addVersion(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) ruleId: string,
    @Body(new ZodValidationPipe(addIncentiveRuleVersionSchema))
    body: AddIncentiveRuleVersionInput,
    @Req() req: AuthedRequest,
  ): Promise<IncentiveRuleDetail> {
    return this.incentives.addVersion(auth, ruleId, body, req);
  }

  @Get('preview')
  preview(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(incentivePreviewQuerySchema)) query: IncentivePreviewQuery,
  ): Promise<IncentivePreview> {
    return this.incentives.preview(auth, query);
  }
}
