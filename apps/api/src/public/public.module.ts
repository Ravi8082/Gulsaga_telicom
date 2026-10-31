// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { OrgModule } from '../orgs/org.module';
import { PublicController } from './public.controller';

@Module({
  imports: [MailModule, OrgModule],
  controllers: [PublicController],
})
export class PublicModule {}
