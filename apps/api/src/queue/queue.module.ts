// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { RetentionQueue } from './retention.queue';

@Module({
  imports: [StorageModule],
  providers: [RetentionQueue],
  exports: [RetentionQueue],
})
export class QueueModule {}
