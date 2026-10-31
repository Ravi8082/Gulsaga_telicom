// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Controller, Get, Query } from '@nestjs/common';
import {
  paginationSchema,
  PERMISSIONS,
  type AuditLogRow,
  type Paginated,
  type PaginationInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { OrgService } from './org.service';

@Controller('orgs/audit')
export class AuditController {
  constructor(private readonly orgs: OrgService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_VIEW)
  list(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Query(new ZodValidationPipe(paginationSchema)) pagination: PaginationInput,
  ): Promise<Paginated<AuditLogRow>> {
    return this.orgs.listAudit(auth, pagination.page, pagination.pageSize);
  }
}
