// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, HttpCode, Patch, Post, Req } from '@nestjs/common';
import {
  changePasswordSchema,
  updateProfileSchema,
  type AuthResponse,
  type ChangePasswordInput,
  type UpdateProfileInput,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthedRequest } from '../common/auth.types';
import { CSRF_COOKIE } from '../common/cookies';
import { CurrentAuth } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';

@Controller('me')
export class MeController {
  constructor(private readonly authService: AuthService) {}

  @Patch('profile')
  async updateProfile(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
    @Req() req: AuthedRequest,
  ): Promise<AuthResponse> {
    const me = await this.authService.updateProfile(auth, body);
    const csrf = (req.cookies?.[CSRF_COOKIE] as string | undefined) ?? '';
    return { ...me, csrfToken: csrf };
  }

  @Post('change-password')
  @HttpCode(204)
  async changePassword(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordInput,
  ): Promise<void> {
    if (!auth.emailVerified) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email first');
    }
    await this.authService.changePassword(auth, body);
  }
}
