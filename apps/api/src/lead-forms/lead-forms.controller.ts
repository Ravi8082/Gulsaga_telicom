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
  Req,
} from '@nestjs/common';
import {
  PERMISSIONS,
  createLeadFormSchema,
  updateLeadFormSchema,
  type CreateLeadFormInput,
  type LeadFormDetail,
  type LeadFormRow,
  type UpdateLeadFormInput,
} from '@vaani/shared';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { LeadFormsService } from './lead-forms.service';

@Controller('lead-forms')
@RequirePermissions(PERMISSIONS.INTEGRATIONS_MANAGE)
export class LeadFormsController {
  constructor(private readonly forms: LeadFormsService) {}

  @Get()
  list(@CurrentAuth() auth: AuthContext): Promise<LeadFormRow[]> {
    return this.forms.list(auth);
  }

  @Get(':id')
  detail(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) formId: string,
  ): Promise<LeadFormDetail> {
    return this.forms.detail(auth, formId);
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createLeadFormSchema)) body: CreateLeadFormInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadFormRow> {
    return this.forms.create(auth, body, req);
  }

  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) formId: string,
    @Body(new ZodValidationPipe(updateLeadFormSchema)) body: UpdateLeadFormInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadFormDetail> {
    return this.forms.update(auth, formId, body, req);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) formId: string,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    await this.forms.remove(auth, formId, req);
  }
}
