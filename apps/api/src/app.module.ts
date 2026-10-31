// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { CallsModule } from './calls/calls.module';
import { CommonModule } from './common/common.module';
import { CsrfGuard } from './common/csrf.guard';
import { PermissionsGuard } from './common/decorators';
import { RequestContextMiddleware } from './common/request-context.middleware';
import { AppConfigModule } from './config/config.module';
import { DashboardsModule } from './dashboards/dashboards.module';
import { DbModule } from './db/db.module';
import { DevicesModule } from './devices/devices.module';
import { HealthModule } from './health/health.module';
import { ImportsModule } from './imports/imports.module';
import { LeadsModule } from './leads/leads.module';
import { OrgModule } from './orgs/org.module';
import { PipelinesModule } from './pipelines/pipelines.module';
import { PublicModule } from './public/public.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    AppConfigModule,
    CommonModule,
    DbModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    HealthModule,
    AuthModule,
    OrgModule,
    PipelinesModule,
    LeadsModule,
    CallsModule,
    DashboardsModule,
    DevicesModule,
    ImportsModule,
    WebhooksModule,
    PublicModule,
    AuditModule,
  ],
  providers: [
    RequestContextMiddleware,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*splat');
  }
}
