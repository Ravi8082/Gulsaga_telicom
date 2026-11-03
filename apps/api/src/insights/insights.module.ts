// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../storage/storage.module';
import { CallAiProviders } from './call-ai.provider';
import { CallIntelligenceController } from './call-intelligence.controller';
import { CallIntelligenceService } from './call-intelligence.service';

@Module({
  imports: [AuditModule, StorageModule],
  controllers: [CallIntelligenceController],
  providers: [CallAiProviders, CallIntelligenceService],
})
export class InsightsModule {}
