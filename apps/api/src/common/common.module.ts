// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { Global, Module } from '@nestjs/common';
import { JsonLogger } from './logger.service';

@Global()
@Module({
  providers: [JsonLogger],
  exports: [JsonLogger],
})
export class CommonModule {}
