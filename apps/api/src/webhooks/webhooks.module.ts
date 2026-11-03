// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { SecurityModule } from '../security/security.module';
import { WebhooksController } from './webhooks.controller';
import { WebhookOutboxService } from './webhook-outbox.service';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [AuditModule, SecurityModule],
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhookOutboxService],
  exports: [WebhooksService, WebhookOutboxService],
})
export class WebhooksModule {}
