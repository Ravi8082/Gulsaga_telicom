// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { PushService } from './push.service';

@Module({
  controllers: [DevicesController],
  providers: [DevicesService, PushService],
  exports: [PushService],
})
export class DevicesModule {}
