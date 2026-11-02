// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { RetentionQueue } from './retention.queue';
import { WebhookQueue } from './webhook.queue';

@Module({
  imports: [StorageModule, WebhooksModule],
  providers: [RetentionQueue, WebhookQueue],
  exports: [RetentionQueue, WebhookQueue],
})
export class QueueModule {}
