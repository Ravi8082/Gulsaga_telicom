// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  publicLeadFormSubmissionSchema,
  type PublicLeadForm,
  type PublicLeadFormResult,
  type PublicLeadFormSubmissionInput,
} from '@vaani/shared';
import type { AuthedRequest } from '../common/auth.types';
import { AllowAnyOrigin, Public } from '../common/decorators';
import { ZodValidationPipe } from '../common/zod.pipe';
import { LeadFormsService } from './lead-forms.service';

/**
 * The only part of the product a customer's website talks to directly. The token
 * identifies one form; it cannot read or write anything else. Both routes are
 * rate limited per client address.
 */
@Public()
@Controller('public/lead-forms')
export class PublicLeadFormsController {
  constructor(private readonly forms: LeadFormsService) {}

  @Get(':token')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  form(@Param('token') token: string): Promise<PublicLeadForm> {
    return this.forms.publicForm(token);
  }

  @Post(':token/submissions')
  @HttpCode(201)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  // The snippet runs on the customer's own domain, so this one endpoint accepts
  // any Origin. It carries no cookies, no session and no API key.
  @AllowAnyOrigin()
  submit(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(publicLeadFormSubmissionSchema))
    body: PublicLeadFormSubmissionInput,
    @Req() req: AuthedRequest,
  ): Promise<PublicLeadFormResult> {
    return this.forms.submit(token, body, req);
  }
}
