// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import pg, { type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { JsonLogger } from '../common/logger.service';

const { Pool } = pg;

/**
 * Two pools with different database roles:
 * - tenant: RLS-enforced, every query runs inside a transaction that sets the
 *   current organization and user. Used for all tenant-owned data.
 * - identity: narrow role for users, sessions, tokens, invitations and public
 *   form inserts. Never used for tenant-owned tables.
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly tenantPool: pg.Pool;
  private readonly identityPool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig, logger: JsonLogger) {
    this.tenantPool = new Pool({
      connectionString: config.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      application_name: 'vaani-api-tenant',
    });
    this.identityPool = new Pool({
      connectionString: config.authDatabaseUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      application_name: 'vaani-api-identity',
    });
    this.tenantPool.on('error', (error) => {
      logger.error({ event: 'db.pool_error', pool: 'tenant', message: error.message });
    });
    this.identityPool.on('error', (error) => {
      logger.error({ event: 'db.pool_error', pool: 'identity', message: error.message });
    });
  }

  async withTenant<T>(
    orgId: string | null,
    userId: string | null,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.tenantPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.current_org_id', $1::text, true), set_config('app.current_user_id', $2::text, true)",
        [orgId ?? '', userId ?? ''],
      );
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async withIdentity<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.identityPool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async identityQuery<T extends QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    return this.identityPool.query<T>(text, params);
  }

  async ready(): Promise<boolean> {
    try {
      await this.identityPool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.tenantPool.end(), this.identityPool.end()]);
  }
}
