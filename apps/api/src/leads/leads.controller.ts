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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  assignLeadSchema,
  createLeadSchema,
  leadBoardQuerySchema,
  leadExportQuerySchema,
  leadListQuerySchema,
  logActivitySchema,
  moveLeadStageSchema,
  PERMISSIONS,
  updateLeadSchema,
  type AssignLeadInput,
  type CreateLeadInput,
  type LeadBoard,
  type LeadBoardQuery,
  type LeadCounts,
  type LeadDetail,
  type LeadExportQuery,
  type LeadListQuery,
  type LeadRow,
  type LogActivityInput,
  type MoveLeadStageInput,
  type Paginated,
  type UpdateLeadInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import {
  CurrentAuth,
  RequireAnyPermissions,
  RequireApiScopes,
  RequirePermissions,
} from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { LeadsService } from './leads.service';

const LEAD_VIEW_PERMISSIONS = [
  PERMISSIONS.LEADS_VIEW_OWN,
  PERMISSIONS.LEADS_VIEW_TEAM,
  PERMISSIONS.LEADS_VIEW_ALL,
] as const;

@Controller('leads')
@RequireAnyPermissions(...LEAD_VIEW_PERMISSIONS)
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @RequireApiScopes('leads:read')
  list(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(leadListQuerySchema)) query: LeadListQuery,
  ): Promise<Paginated<LeadRow>> {
    return this.leads.list(auth, query);
  }

  @Get('counts')
  @RequireApiScopes('leads:read')
  counts(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<LeadCounts> {
    return this.leads.counts(auth);
  }

  @Get('board')
  @RequireApiScopes('leads:read')
  board(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(leadBoardQuerySchema)) query: LeadBoardQuery,
  ): Promise<LeadBoard> {
    return this.leads.board(auth, query.pipelineId);
  }

  @Get('export')
  @RequirePermissions(PERMISSIONS.LEADS_EXPORT)
  @RequireApiScopes('leads:read')
  async exportCsv(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(leadExportQuerySchema)) query: LeadExportQuery,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const result = await this.leads.exportCsv(auth, query, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Row-Count', String(result.rowCount));
    if (result.truncated) res.setHeader('X-Export-Truncated', 'true');
    // The BOM makes Excel read the file as UTF-8, so Indian names survive the round trip.
    return `\uFEFF${result.csv}`;
  }

  @Get(':id')
  @RequireApiScopes('leads:read')
  detail(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) leadId: string,
  ): Promise<LeadDetail> {
    return this.leads.getDetail(auth, leadId);
  }

  @Post()
  @HttpCode(201)
  @RequireApiScopes('leads:write')
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createLeadSchema)) body: CreateLeadInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadDetail> {
    return this.leads.create(auth, body, req);
  }

  @Patch(':id')
  @RequireApiScopes('leads:write')
  update(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body(new ZodValidationPipe(updateLeadSchema)) body: UpdateLeadInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadDetail> {
    return this.leads.update(auth, leadId, body, req);
  }

  @Post(':id/stage')
  @HttpCode(200)
  @RequireApiScopes('leads:write')
  moveStage(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body(new ZodValidationPipe(moveLeadStageSchema)) body: MoveLeadStageInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadDetail> {
    return this.leads.moveStage(auth, leadId, body, req);
  }

  @Post(':id/assign')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.LEADS_ASSIGN)
  assign(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body(new ZodValidationPipe(assignLeadSchema)) body: AssignLeadInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadDetail> {
    return this.leads.assign(auth, leadId, body, req);
  }

  @Post(':id/activities')
  @HttpCode(200)
  @RequireApiScopes('leads:write')
  logActivity(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body(new ZodValidationPipe(logActivitySchema)) body: LogActivityInput,
    @Req() req: AuthedRequest,
  ): Promise<LeadDetail> {
    return this.leads.logActivity(auth, leadId, body, req);
  }
}
