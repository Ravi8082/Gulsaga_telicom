// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Inject, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  FOLLOW_UP_CHANNEL_LABELS,
  type FollowUpListQuery,
  type FollowUpMessageRow,
  type Paginated,
  type SendFollowUpInput,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { MailService } from '../mail/mail.service';
import { leadScopeFilter, requireOrg, resolveLeadScope } from '../leads/lead-access';

interface FollowUpDbRow {
  id: string;
  lead_id: string;
  lead_name: string;
  channel: FollowUpMessageRow['channel'];
  status: FollowUpMessageRow['status'];
  recipient: string;
  subject: string | null;
  body: string;
  provider: string;
  error_code: string | null;
  sent_at: Date | null;
  created_at: Date;
  sent_by_name: string | null;
}

function mapMessage(row: FollowUpDbRow): FollowUpMessageRow {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    channel: row.channel,
    status: row.status,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    provider: row.provider,
    errorCode: row.error_code,
    sentAt: row.sent_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    sentByName: row.sent_by_name ?? null,
  };
}

/**
 * Sends one follow-up and records the transport's answer. Email uses the same
 * relay as invitations and resets; WhatsApp and SMS have no provider in this
 * build, so they fail before anything is written rather than pretending to send.
 */
@Injectable()
export class FollowUpsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async send(
    auth: AuthContext,
    input: SendFollowUpInput,
    req?: AuthedRequest,
  ): Promise<FollowUpMessageRow> {
    const orgId = requireOrg(auth);
    if (input.channel !== 'email') {
      throw new AppError(
        503,
        'PROVIDER_NOT_CONFIGURED',
        `${FOLLOW_UP_CHANNEL_LABELS[input.channel]} is not connected in this workspace yet. Use email, or copy the message into WhatsApp yourself.`,
      );
    }

    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    const lead = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<{ id: string; email: string | null }>(
        `SELECT l.id, l.email::text AS email
         FROM leads l
         WHERE ${scope.where} AND l.id = $${scope.params.length + 1}
           AND l.status <> 'archived'`,
        [...scope.params, input.leadId],
      );
      return result.rows[0] ?? null;
    });
    if (!lead) throw new AppError(404, 'NOT_FOUND', 'Lead not found');
    if (!lead.email) {
      throw new AppError(422, 'VALIDATION_FAILED', 'This lead has no email address yet', {
        email: ['Add an email address to the lead before sending'],
      });
    }

    const subject = input.subject ?? '';
    const delivery = await this.mail.send({
      to: lead.email,
      subject,
      text: input.body,
      purpose: 'follow_up',
    });

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const inserted = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO follow_up_messages (
           organization_id, lead_id, sent_by, channel, status, recipient,
           subject, body, provider, provider_ref, error_code, sent_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id, created_at`,
        [
          orgId,
          input.leadId,
          auth.userId,
          input.channel,
          delivery.ok ? 'sent' : 'failed',
          lead.email,
          subject,
          input.body,
          this.mailProvider(),
          delivery.ref,
          delivery.ok ? null : (delivery.errorCode ?? 'UNKNOWN'),
          delivery.ok ? new Date() : null,
        ],
      );
      const messageId = inserted.rows[0]?.id;
      if (!messageId) throw new AppError(500, 'INTERNAL', 'The message could not be recorded');

      await client.query(
        `INSERT INTO lead_activities
           (organization_id, lead_id, actor_user_id, kind, summary)
         VALUES ($1,$2,$3,'email',$4)`,
        [
          orgId,
          input.leadId,
          auth.userId,
          delivery.ok
            ? `Email sent: ${subject}`.slice(0, 1000)
            : `Email failed to send: ${subject}`.slice(0, 1000),
        ],
      );
      await client.query(
        'UPDATE leads SET last_activity_at = now() WHERE organization_id = $1 AND id = $2',
        [orgId, input.leadId],
      );

      await this.audit.record(client, orgId, {
        action: delivery.ok ? 'follow_up.sent' : 'follow_up.failed',
        entityType: 'follow_up',
        entityId: messageId,
        // Neither the address nor the body belongs in an audit trail.
        summary: delivery.ok ? 'Follow-up email sent' : 'Follow-up email failed at the mail relay',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { channel: input.channel, provider: this.mailProvider() },
        ...auditRequestMeta(req),
      });

      return this.readOne(client, orgId, messageId);
    });
  }

  async list(auth: AuthContext, query: FollowUpListQuery): Promise<Paginated<FollowUpMessageRow>> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    const params = [...scope.params];
    const filters = [scope.where];
    if (query.leadId) {
      params.push(query.leadId);
      filters.push(`m.lead_id = $${params.length}`);
    }
    if (query.channel) {
      params.push(query.channel);
      filters.push(`m.channel = $${params.length}`);
    }
    const whereSql = filters.join(' AND ');
    const offset = (query.page - 1) * query.pageSize;

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const total = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM follow_up_messages m
         JOIN leads l ON l.id = m.lead_id AND l.organization_id = m.organization_id
         WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query<FollowUpDbRow>(
        `SELECT m.id, m.lead_id, l.name AS lead_name, m.channel, m.status, m.recipient,
                m.subject, m.body, m.provider, m.error_code, m.sent_at, m.created_at,
                u.full_name AS sent_by_name
         FROM follow_up_messages m
         JOIN leads l ON l.id = m.lead_id AND l.organization_id = m.organization_id
         LEFT JOIN users u ON u.id = m.sent_by
         WHERE ${whereSql}
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ${query.pageSize} OFFSET ${offset}`,
        params,
      );
      return {
        items: rows.rows.map(mapMessage),
        total: total.rows[0]?.count ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  private mailProvider(): string {
    return this.config.mailTransport === 'smtp' ? 'smtp' : 'file';
  }

  private async readOne(
    client: PoolClient,
    orgId: string,
    messageId: string,
  ): Promise<FollowUpMessageRow> {
    const result = await client.query<FollowUpDbRow>(
      `SELECT m.id, m.lead_id, l.name AS lead_name, m.channel, m.status, m.recipient,
              m.subject, m.body, m.provider, m.error_code, m.sent_at, m.created_at,
              u.full_name AS sent_by_name
       FROM follow_up_messages m
       JOIN leads l ON l.id = m.lead_id AND l.organization_id = m.organization_id
       LEFT JOIN users u ON u.id = m.sent_by
       WHERE m.organization_id = $1 AND m.id = $2`,
      [orgId, messageId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(500, 'INTERNAL', 'The message could not be read back');
    return mapMessage(row);
  }
}
