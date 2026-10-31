// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, HttpCode, Patch, Post, Put, Req } from '@nestjs/common';
import {
  createOrganizationSchema,
  onboardingUpdateSchema,
  retentionUpdateSchema,
  updateOrganizationSchema,
  type AuthResponse,
  type CreateOrganizationInput,
  type OnboardingUpdateInput,
  type OrganizationDetail,
  type PlanSummary,
  type RetentionPolicyRow,
  type RetentionUpdateInput,
  type UpdateOrganizationInput,
  PERMISSIONS,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CSRF_COOKIE } from '../common/cookies';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AuthService } from '../auth/auth.service';
import { OrgService } from './org.service';

@Controller('orgs')
export class OrgController {
  constructor(
    private readonly orgs: OrgService,
    private readonly authService: AuthService,
  ) {}

  @Post()
  @HttpCode(201)
  async create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createOrganizationSchema)) body: CreateOrganizationInput,
    @Req() req: AuthedRequest,
  ): Promise<AuthResponse> {
    const { orgId } = await this.orgs.createOrganization(auth, body, req);
    const me = await this.authService.switchOrganization(auth, orgId);
    const csrf = (req.cookies?.[CSRF_COOKIE] as string | undefined) ?? '';
    return { ...me, csrfToken: csrf };
  }

  @Get('active')
  @RequirePermissions(PERMISSIONS.ORG_VIEW)
  active(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<OrganizationDetail> {
    return this.orgs.getDetail(auth);
  }

  @Patch('active')
  @RequirePermissions(PERMISSIONS.ORG_MANAGE)
  update(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(updateOrganizationSchema)) body: UpdateOrganizationInput,
    @Req() req: AuthedRequest,
  ): Promise<OrganizationDetail> {
    return this.orgs.updateOrganization(auth, body, req);
  }

  @Post('active/onboarding')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.ORG_MANAGE)
  onboarding(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(onboardingUpdateSchema)) body: OnboardingUpdateInput,
    @Req() req: AuthedRequest,
  ): Promise<OrganizationDetail> {
    return this.orgs.updateOnboarding(auth, body, req);
  }

  @Get('active/plan')
  @RequirePermissions(PERMISSIONS.BILLING_VIEW)
  plan(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<PlanSummary> {
    return this.orgs.getPlan(auth);
  }

  @Get('active/retention')
  @RequirePermissions(PERMISSIONS.ORG_VIEW)
  retention(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<RetentionPolicyRow> {
    return this.orgs.getRetention(auth);
  }

  @Put('active/retention')
  @RequirePermissions(PERMISSIONS.ORG_MANAGE)
  updateRetention(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(retentionUpdateSchema)) body: RetentionUpdateInput,
    @Req() req: AuthedRequest,
  ): Promise<RetentionPolicyRow> {
    return this.orgs.updateRetention(auth, body, req);
  }
}
