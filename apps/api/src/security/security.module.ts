// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { CredentialsService } from './credentials.service';

@Module({
  providers: [CredentialsService],
  exports: [CredentialsService],
})
export class SecurityModule {}
