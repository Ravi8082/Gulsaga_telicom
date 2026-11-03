// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { CallsModule } from './calls/calls.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { CommonModule } from './common/common.module';
import { CsrfGuard } from './common/csrf.guard';
import { PermissionsGuard } from './common/decorators';
import { AppThrottlerGuard } from './common/rate-limit.guard';
import { createRedis, IoredisThrottleCounters, RedisThrottlerStorage } from './common/redis';
import { RequestContextMiddleware } from './common/request-context.middleware';
import { APP_CONFIG, type AppConfig } from './config/config';
import { AppConfigModule } from './config/config.module';
import { DashboardsModule } from './dashboards/dashboards.module';
import { DbModule } from './db/db.module';
import { DataModule } from './data/data.module';
import { DevicesModule } from './devices/devices.module';
import { FollowUpsModule } from './follow-ups/follow-ups.module';
import { HealthModule } from './health/health.module';
import { ImportsModule } from './imports/imports.module';
import { IncentivesModule } from './incentives/incentives.module';
import { InsightsModule } from './insights/insights.module';
import { LeadFormsModule } from './lead-forms/lead-forms.module';
import { LeadsModule } from './leads/leads.module';
import { OrgModule } from './orgs/org.module';
import { PipelinesModule } from './pipelines/pipelines.module';
import { PublicModule } from './public/public.module';
import { QueueModule } from './queue/queue.module';
import { TasksModule } from './tasks/tasks.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    AppConfigModule,
    CommonModule,
    DbModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): ThrottlerModuleOptions => ({
        throttlers: [{ ttl: 60_000, limit: config.rateLimitPerMinute }],
        storage: config.redisUrl
          ? new RedisThrottlerStorage(new IoredisThrottleCounters(createRedis(config.redisUrl)))
          : undefined,
      }),
    }),
    HealthModule,
    AuthModule,
    OrgModule,
    PipelinesModule,
    LeadsModule,
    LeadFormsModule,
    CallsModule,
    FollowUpsModule,
    CampaignsModule,
    InsightsModule,
    IncentivesModule,
    DashboardsModule,
    DevicesModule,
    ImportsModule,
    QueueModule,
    TasksModule,
    WebhooksModule,
    PublicModule,
    AuditModule,
    ApiKeysModule,
    DataModule,
  ],
  providers: [
    RequestContextMiddleware,
    // AuthGuard first: the rate limiter keys on the signed-in agent, not the office IP.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*splat');
  }
}
