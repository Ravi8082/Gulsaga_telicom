// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { RecordingRetentionService } from './retention.service';
import { StorageService } from './storage.service';

@Module({
  imports: [AuditModule],
  providers: [StorageService, RecordingRetentionService],
  exports: [StorageService, RecordingRetentionService],
})
export class StorageModule {}
