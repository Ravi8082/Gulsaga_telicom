// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  acceptInvitationSchema,
  contactMessageSchema,
  demoRequestSchema,
  toE164,
  verifyEmailSchema,
  PLANS,
  TRIAL_DAYS,
  type AcceptInvitationInput,
  type AuthResponse,
  type ContactMessageInput,
  type DemoRequestInput,
  type InvitationPreview,
} from '@vaani/shared';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/app-error';
import type { AuthedRequest } from '../common/auth.types';
import { setAuthCookies } from '../common/cookies';
import { Public } from '../common/decorators';
import { JsonLogger } from '../common/logger.service';
import { ZodValidationPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { MailService } from '../mail/mail.service';
import { InvitationService } from '../orgs/invitation.service';

@Public()
@Controller('public')
export class PublicController {
  constructor(
    private readonly db: DbService,
    private readonly mail: MailService,
    private readonly invitations: InvitationService,
    private readonly logger: JsonLogger,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('plans')
  plans() {
    return { plans: PLANS, trialDays: TRIAL_DAYS };
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('demo-requests')
  @HttpCode(201)
  async requestDemo(
    @Body(new ZodValidationPipe(demoRequestSchema)) body: DemoRequestInput,
  ): Promise<{ id: string; message: string }> {
    const phone = body.phone ? (toE164(body.phone) ?? body.phone.trim()) : null;
    const id = randomUUID();
    await this.db.identityQuery(
      `INSERT INTO demo_requests (
         id, full_name, work_email, phone, company, team_size, interest, message, consent_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())`,
      [
        id,
        body.fullName,
        body.workEmail,
        phone,
        body.company,
        body.teamSize,
        body.interest,
        body.message ? body.message : null,
      ],
    );
    this.logger.log({ event: 'public.demo_request_created', submissionId: id });
    return { id, message: 'Thank you. Our team will reach out within one working day.' };
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('contact-messages')
  @HttpCode(201)
  async contact(
    @Body(new ZodValidationPipe(contactMessageSchema)) body: ContactMessageInput,
  ): Promise<{ id: string; message: string }> {
    const id = randomUUID();
    await this.db.identityQuery(
      `INSERT INTO contact_messages (id, full_name, email, topic, message, consent_at)
       VALUES ($1,$2,$3,$4,$5, now())`,
      [id, body.fullName, body.email, body.topic, body.message],
    );
    this.logger.log({ event: 'public.contact_message_created', submissionId: id });
    return {
      id,
      message: 'Message received. We reply to support requests within one working day.',
    };
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('invitations/preview')
  @HttpCode(200)
  previewInvitation(
    @Body(new ZodValidationPipe(verifyEmailSchema)) body: { token: string },
  ): Promise<InvitationPreview> {
    return this.invitations.preview(body.token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('invitations/accept')
  @HttpCode(200)
  async acceptInvitation(
    @Body(new ZodValidationPipe(acceptInvitationSchema)) body: AcceptInvitationInput,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse & { organizationName: string }> {
    const { result, organizationName } = await this.invitations.accept(body, req);
    setAuthCookies(res, this.config, result.tokens);
    return { ...result.auth, organizationName };
  }

  /** Development-only inbox for the file mail transport. */
  @Get('dev-mailbox')
  devMailbox(): { messages: ReturnType<MailService['listRecent']> } {
    if (this.config.nodeEnv === 'production') {
      throw new AppError(404, 'NOT_FOUND', 'Not found');
    }
    return { messages: this.mail.listRecent() };
  }
}
