// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';

@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
