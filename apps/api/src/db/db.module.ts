// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { Global, Module } from '@nestjs/common';
import { DbService } from './db.service';

@Global()
@Module({
  providers: [DbService],
  exports: [DbService],
})
export class DbModule {}
