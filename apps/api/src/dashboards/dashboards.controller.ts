// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Controller, Get, Query } from '@nestjs/common';
import {
  PERMISSIONS,
  operationsQuerySchema,
  type MyDayDashboard,
  type OperationsDashboard,
  type OperationsQuery,
  type TeamDashboard,
} from '@vaani/shared';
import {
  CurrentAuth,
  RequireAnyPermissions,
  RequireApiScopes,
  RequirePermissions,
} from '../common/decorators';
import type { AuthContext } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DashboardsService } from './dashboards.service';

@Controller('dashboards')
export class DashboardsController {
  constructor(private readonly dashboards: DashboardsService) {}

  @Get('my-day')
  @RequirePermissions(PERMISSIONS.ORG_VIEW)
  myDay(@CurrentAuth() auth: AuthContext): Promise<MyDayDashboard> {
    return this.dashboards.myDay(auth);
  }

  @Get('team')
  @RequireAnyPermissions(PERMISSIONS.REPORTS_VIEW, PERMISSIONS.CALLS_VIEW_TEAM)
  team(@CurrentAuth() auth: AuthContext): Promise<TeamDashboard> {
    return this.dashboards.team(auth);
  }

  @Get('operations')
  @RequirePermissions(PERMISSIONS.REPORTS_VIEW, PERMISSIONS.CALLS_VIEW_ALL)
  @RequireApiScopes('reports:read')
  operations(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(operationsQuerySchema)) query: OperationsQuery,
  ): Promise<OperationsDashboard> {
    return this.dashboards.operations(auth, query);
  }
}
