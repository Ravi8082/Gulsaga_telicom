// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Controller, Get } from '@nestjs/common';
import { PERMISSIONS, type PipelineSummary } from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequireAnyPermissions } from '../common/decorators';
import { PipelinesService } from './pipelines.service';

@Controller('pipelines')
export class PipelinesController {
  constructor(private readonly pipelines: PipelinesService) {}

  @Get()
  @RequireAnyPermissions(
    PERMISSIONS.LEADS_VIEW_OWN,
    PERMISSIONS.LEADS_VIEW_TEAM,
    PERMISSIONS.LEADS_VIEW_ALL,
  )
  list(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<PipelineSummary[]> {
    return this.pipelines.list(auth);
  }
}
