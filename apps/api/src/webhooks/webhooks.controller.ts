// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  createWebhookSchema,
  PERMISSIONS,
  type CreateWebhookInput,
  type WebhookEndpointRow,
} from '@vaani/shared';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import type { AuthedRequest } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod.pipe';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
@RequirePermissions(PERMISSIONS.INTEGRATIONS_MANAGE)
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get()
  list(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<WebhookEndpointRow[]> {
    return this.webhooks.list(auth);
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createWebhookSchema)) body: CreateWebhookInput,
    @Req() req: AuthedRequest,
  ): Promise<WebhookEndpointRow & { secret: string }> {
    return this.webhooks.create(auth, body.url, body.eventTypes, req);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) endpointId: string,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    await this.webhooks.remove(auth, endpointId, req);
  }
}
