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
  type WebhookOutboxList,
  type WebhookOutboxRow,
} from '@vaani/shared';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import type { AuthedRequest } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod.pipe';
import { WebhookOutboxService } from './webhook-outbox.service';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
@RequirePermissions(PERMISSIONS.INTEGRATIONS_MANAGE)
export class WebhooksController {
  constructor(
    private readonly webhooks: WebhooksService,
    private readonly outbox: WebhookOutboxService,
  ) {}

  @Get()
  list(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<WebhookEndpointRow[]> {
    return this.webhooks.list(auth);
  }

  /** What is still waiting to be delivered, and why a delivery has been stuck. */
  @Get('outbox')
  queue(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<WebhookOutboxList> {
    return this.outbox.list(auth);
  }

  @Post('outbox/:id/replay')
  @HttpCode(200)
  replay(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) outboxId: string,
    @Req() req: AuthedRequest,
  ): Promise<WebhookOutboxRow> {
    return this.outbox.replay(auth, outboxId, req);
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

  @Post(':id/rotate-secret')
  @HttpCode(200)
  rotateSecret(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) endpointId: string,
    @Req() req: AuthedRequest,
  ): Promise<WebhookEndpointRow & { secret: string }> {
    return this.webhooks.rotateSecret(auth, endpointId, req);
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
