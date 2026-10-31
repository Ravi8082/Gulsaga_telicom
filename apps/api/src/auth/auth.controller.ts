// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, Header, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  mobileLogoutSchema,
  mobileRefreshSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  switchOrganizationSchema,
  verifyEmailSchema,
  type AuthResponse,
  type MeResponse,
  type MobileAuthResponse,
} from '@vaani/shared';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/app-error';
import type { AuthedRequest } from '../common/auth.types';
import { clearAuthCookies, CSRF_COOKIE, setAuthCookies } from '../common/cookies';
import { CurrentAuth, Public, RequestId } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AuthService, type AuthResult } from './auth.service';

@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private respond(res: Response, result: AuthResult): AuthResponse {
    setAuthCookies(res, this.config, result.tokens);
    return result.auth;
  }

  private withCsrf(me: MeResponse, req: AuthedRequest): AuthResponse {
    const csrf = (req.cookies?.[CSRF_COOKIE] as string | undefined) ?? '';
    return { ...me, csrfToken: csrf };
  }

  /** The Android app cannot use httpOnly cookies, so it receives the same session as tokens. */
  private mobile(result: AuthResult): MobileAuthResponse {
    return {
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
      expiresIn: this.config.accessTtlSeconds,
      refreshExpiresAt: result.tokens.refreshExpiresAt.toISOString(),
      me: {
        user: result.auth.user,
        organizations: result.auth.organizations,
        activeOrganization: result.auth.activeOrganization,
        permissions: result.auth.permissions,
        onboardingStep: result.auth.onboardingStep,
      },
    };
  }

  @Public()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('auth/register')
  @HttpCode(201)
  async register(
    @Body(new ZodValidationPipe(registerSchema))
    body: {
      fullName: string;
      email: string;
      password: string;
      acceptTerms: true;
    },
  ): Promise<{ message: string }> {
    return this.authService.register(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/verify-email')
  @HttpCode(200)
  async verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) body: { token: string },
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.verifyEmail(body.token, req);
    return this.respond(res, result);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('auth/resend-verification')
  @HttpCode(202)
  async resendVerification(
    @Body(new ZodValidationPipe(resendVerificationSchema)) body: { email: string },
  ): Promise<{ message: string }> {
    return this.authService.resendVerification(body.email);
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: { email: string; password: string },
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.login(body, req);
    return this.respond(res, result);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.refresh(req);
    return this.respond(res, result);
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout(req);
    clearAuthCookies(res, this.config);
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Header('cache-control', 'no-store')
  @Post('auth/mobile/login')
  @HttpCode(200)
  async mobileLogin(
    @Body(new ZodValidationPipe(loginSchema)) body: { email: string; password: string },
    @Req() req: AuthedRequest,
  ): Promise<MobileAuthResponse> {
    return this.mobile(await this.authService.login(body, req));
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('cache-control', 'no-store')
  @Post('auth/mobile/refresh')
  @HttpCode(200)
  async mobileRefresh(
    @Body(new ZodValidationPipe(mobileRefreshSchema)) body: { refreshToken: string },
    @Req() req: AuthedRequest,
  ): Promise<MobileAuthResponse> {
    return this.mobile(await this.authService.refreshWithToken(body.refreshToken, req));
  }

  @Post('auth/mobile/logout')
  @HttpCode(204)
  async mobileLogout(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(mobileLogoutSchema)) body: { refreshToken?: string },
  ): Promise<void> {
    await this.authService.revokeSession(auth.sessionId);
    if (body.refreshToken) await this.authService.revokeRefreshToken(body.refreshToken);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('auth/forgot-password')
  @HttpCode(202)
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: { email: string },
  ): Promise<{ message: string }> {
    return this.authService.forgotPassword(body.email);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/reset-password')
  @HttpCode(204)
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: {
      token: string;
      password: string;
    },
  ): Promise<void> {
    await this.authService.resetPassword(body.token, body.password);
  }

  @Get('auth/me')
  async me(@CurrentAuth() auth: NonNullable<AuthedRequest['auth']>, @Req() req: AuthedRequest) {
    const me = await this.authService.me(auth);
    return this.withCsrf(me, req);
  }

  @Post('auth/switch-org')
  @HttpCode(200)
  async switchOrganization(
    @CurrentAuth() auth: NonNullable<AuthedRequest['auth']>,
    @Body(new ZodValidationPipe(switchOrganizationSchema)) body: { orgId: string },
    @Req() req: AuthedRequest,
  ): Promise<AuthResponse> {
    const me = await this.authService.switchOrganization(auth, body.orgId);
    return this.withCsrf(me, req);
  }
}
