// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { AuditController } from './audit.controller';
import { InvitationService } from './invitation.service';
import { MembersController } from './members.controller';
import { OrgController } from './org.controller';
import { OrgService } from './org.service';

@Module({
  imports: [AuditModule, AuthModule, MailModule],
  controllers: [OrgController, MembersController, AuditController],
  providers: [OrgService, InvitationService],
  exports: [OrgService, InvitationService],
})
export class OrgModule {}
