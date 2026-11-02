// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import {
  PERMISSIONS,
  createApiKeySchema,
  type ApiKeyRow,
  type CreateApiKeyInput,
  type CreatedApiKey,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { ApiKeysService } from './api-keys.service';

/**
 * Managing keys stays a browser action. Keys themselves can never reach this
 * controller: no endpoint opts in to a key scope.
 */
@Controller('api-keys')
@RequirePermissions(PERMISSIONS.API_KEYS_MANAGE)
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @Get()
  list(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>): Promise<ApiKeyRow[]> {
    return this.keys.list(auth);
  }

  @Post()
  @HttpCode(201)
  create(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(createApiKeySchema)) body: CreateApiKeyInput,
    @Req() req: AuthedRequest,
  ): Promise<CreatedApiKey> {
    return this.keys.create(auth, body, req);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  revoke(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Param('id', ParseUUIDPipe) keyId: string,
    @Req() req: AuthedRequest,
  ): Promise<ApiKeyRow> {
    return this.keys.revoke(auth, keyId, req);
  }
}
