// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  PERMISSIONS,
  registerPushTokenSchema,
  unregisterPushTokenSchema,
  type RegisterPushTokenInput,
} from '@vaani/shared';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import type { AuthContext } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DevicesService } from './devices.service';

@Controller('devices')
@RequirePermissions(PERMISSIONS.ORG_VIEW)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('push-token')
  @HttpCode(200)
  async register(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(registerPushTokenSchema)) body: RegisterPushTokenInput,
  ): Promise<{ registered: true }> {
    await this.devices.register(auth, body);
    return { registered: true };
  }

  @Post('push-token/remove')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(unregisterPushTokenSchema)) body: { token: string },
  ): Promise<void> {
    await this.devices.remove(auth, body.token);
  }
}
