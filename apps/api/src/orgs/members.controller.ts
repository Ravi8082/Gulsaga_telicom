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
  inviteMemberSchema,
  updateMemberRoleSchema,
  updateMemberStatusSchema,
  PERMISSIONS,
  type InvitationRow,
  type InviteMemberInput,
  type MemberRow,
  type RoleOption,
  type UpdateMemberRoleInput,
  type UpdateMemberStatusInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { OrgService } from './org.service';

@Controller('orgs')
export class MembersController {
  constructor(private readonly orgs: OrgService) {}

  @Get('members')
  @RequirePermissions(PERMISSIONS.MEMBERS_VIEW)
  members(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<MemberRow[]> {
    return this.orgs.listMembers(auth);
  }

  @Patch('members/:id/role')
  @RequirePermissions(PERMISSIONS.MEMBERS_MANAGE)
  changeRole(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) memberId: string,
    @Body(new ZodValidationPipe(updateMemberRoleSchema)) body: UpdateMemberRoleInput,
    @Req() req: AuthedRequest,
  ): Promise<MemberRow> {
    return this.orgs.updateMemberRole(auth, memberId, body, req);
  }

  @Patch('members/:id/status')
  @RequirePermissions(PERMISSIONS.MEMBERS_MANAGE)
  changeStatus(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) memberId: string,
    @Body(new ZodValidationPipe(updateMemberStatusSchema)) body: UpdateMemberStatusInput,
    @Req() req: AuthedRequest,
  ): Promise<MemberRow> {
    return this.orgs.updateMemberStatus(auth, memberId, body, req);
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.MEMBERS_VIEW)
  roles(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<RoleOption[]> {
    return this.orgs.listRoles(auth);
  }

  @Get('invitations')
  @RequirePermissions(PERMISSIONS.MEMBERS_VIEW)
  invitations(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<InvitationRow[]> {
    return this.orgs.listInvitations(auth);
  }

  @Post('invitations')
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.MEMBERS_INVITE)
  invite(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(inviteMemberSchema)) body: InviteMemberInput,
    @Req() req: AuthedRequest,
  ): Promise<InvitationRow> {
    return this.orgs.inviteMember(auth, body, req);
  }

  @Delete('invitations/:id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.MEMBERS_INVITE)
  async revoke(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) invitationId: string,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    await this.orgs.revokeInvitation(auth, invitationId, req);
  }
}
