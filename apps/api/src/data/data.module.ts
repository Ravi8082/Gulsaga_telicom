// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../storage/storage.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { DataProtectionController } from './data-protection.controller';
import { DataProtectionService } from './data-protection.service';

@Module({
  imports: [AuditModule, StorageModule, WebhooksModule],
  controllers: [DataProtectionController],
  providers: [DataProtectionService],
})
export class DataModule {}
