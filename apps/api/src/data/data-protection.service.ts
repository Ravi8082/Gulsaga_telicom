// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  DATA_EXPORT_ROW_LIMIT,
  DATA_EXPORT_VERSION,
  ERASURE_REQUEST_LIST_LIMIT,
  type CreateErasureRequestInput,
  type DataExportMeta,
  type ErasureRemovalCounts,
  type ErasureRequestRow,
  type ErasureResult,
  type OrganizationDataExport,
  type RejectErasureRequestInput,
} from '@vaani/shared';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { AppError } from '../common/app-error';
import { JsonLogger } from '../common/logger.service';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { leadScopeFilter, requireOrg, resolveLeadScope } from '../leads/lead-access';
import { StorageService } from '../storage/storage.service';
import { WebhookOutboxService } from '../webhooks/webhook-outbox.service';

type Row = Record<string, unknown>;

interface ErasureDbRow {
  id: string;
  lead_id: string;
  lead_name: string | null;
  reason: string;
  status: string;
  requested_by_name: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  decided_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
}

interface ErasureCountRow {
  activities: number;
  calls: number;
  recordings: number;
  follow_ups: number;
  tasks: number;
  campaign_links: number;
  form_submissions: number;
}

interface PendingRequestRow {
  id: string;
  lead_id: string;
  status: string;
}

const ERASURE_COLUMNS = `r.id, r.lead_id, r.lead_name, r.reason, r.status,
        requester.full_name AS requested_by_name,
        decider.full_name AS decided_by_name,
        r.decision_note, r.decided_at, r.completed_at, r.created_at`;

const ERASURE_JOINS = `
 LEFT JOIN users requester ON requester.id = r.requested_by
 LEFT JOIN users decider ON decider.id = r.decided_by`;

const ERASURE_SELECT = `SELECT ${ERASURE_COLUMNS}
 FROM data_erasure_requests r
 ${ERASURE_JOINS}`;

function mapErasure(row: ErasureDbRow): ErasureRequestRow {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    reason: row.reason,
    status: row.status as ErasureRequestRow['status'],
    requestedByName: row.requested_by_name,
    decidedByName: row.decided_by_name,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

function mapCounts(row: ErasureCountRow): ErasureRemovalCounts {
  return {
    activities: row.activities,
    calls: row.calls,
    recordings: row.recordings,
    followUps: row.follow_ups,
    tasks: row.tasks,
    campaignLinks: row.campaign_links,
    formSubmissions: row.form_submissions,
  };
}

@Injectable()
export class DataProtectionService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly logger: JsonLogger,
    private readonly outbox: WebhookOutboxService,
  ) {}

  // ----------------------------------------------------------------- export

  /**
   * A portable JSON copy of everything this workspace holds. Secrets never enter
   * the bundle: no password hashes, key hashes, webhook signing secrets or
   * recording storage keys. Each table is capped so one huge workspace cannot
   * exhaust API memory, and the cut is named in meta.truncated.
   */
  async exportOrganization(
    auth: AuthContext,
    req?: AuthedRequest,
  ): Promise<{ filename: string; json: string }> {
    const orgId = requireOrg(auth);

    const outcome = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const truncated: string[] = [];
      const collect = async (
        label: string,
        sql: string,
        params: unknown[] = [orgId],
      ): Promise<Row[]> => {
        const result = await client.query<Row>(`${sql} LIMIT $${params.length + 1}`, [
          ...params,
          DATA_EXPORT_ROW_LIMIT + 1,
        ]);
        if (result.rows.length > DATA_EXPORT_ROW_LIMIT) {
          truncated.push(label);
          return result.rows.slice(0, DATA_EXPORT_ROW_LIMIT);
        }
        return result.rows;
      };

      const organization = await client.query<Row>(
        `SELECT id, name, slug::text AS slug, business_type, team_size, timezone,
                working_hours, onboarding_progress, status, created_at, updated_at
         FROM organizations WHERE id = $1`,
        [orgId],
      );

      const teams = await collect(
        'teams',
        'SELECT id, name, created_at FROM teams WHERE organization_id = $1 ORDER BY created_at',
      );
      const members = await collect(
        'members',
        `SELECT m.id, m.user_id, u.email::text AS email, u.full_name,
                r.key AS role_key, r.name AS role_name, t.name AS team_name,
                m.status, m.joined_at, m.suspended_at, m.created_at
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
         JOIN roles r ON r.id = m.role_id
         LEFT JOIN teams t ON t.id = m.team_id
         WHERE m.organization_id = $1
         ORDER BY m.created_at`,
      );
      const pipelines = await collect(
        'pipelines',
        'SELECT id, name, is_default, created_at FROM pipelines WHERE organization_id = $1 ORDER BY created_at',
      );
      const stages = await collect(
        'stages',
        `SELECT id, pipeline_id, key, name, position, category, created_at
         FROM pipeline_stages WHERE organization_id = $1 ORDER BY pipeline_id, position`,
      );
      const leads = await collect(
        'leads',
        `SELECT id, name, phone, phone_e164, email::text AS email, company, city,
                source, source_detail, stage_id, status, priority, owner_user_id,
                team_id, value_paise::text AS value_paise, notes, next_follow_up_at,
                last_activity_at, last_outcome, created_by, created_at, updated_at, archived_at
         FROM leads WHERE organization_id = $1 ORDER BY created_at`,
      );
      const activities = await collect(
        'activities',
        `SELECT id, lead_id, actor_user_id, kind, outcome, summary, next_follow_up_at,
                occurred_at, created_at
         FROM lead_activities WHERE organization_id = $1 ORDER BY occurred_at`,
      );
      const imports = await collect(
        'imports',
        `SELECT id, created_by, file_name, status, total_rows, imported_rows,
                skipped_rows, failed_rows, mapping, errors, created_at, committed_at
         FROM lead_imports WHERE organization_id = $1 ORDER BY created_at`,
      );
      const tasks = await collect(
        'tasks',
        `SELECT id, lead_id, title, notes, due_at, priority, status, assigned_user_id,
                created_by, completed_at, created_at, updated_at
         FROM tasks WHERE organization_id = $1 ORDER BY created_at`,
      );
      const calls = await collect(
        'calls',
        `SELECT id, lead_id, agent_user_id, direction, source, started_at, ended_at,
                duration_seconds, outcome, disposition, notes, recording_status,
                next_follow_up_at, created_at
         FROM calls WHERE organization_id = $1 ORDER BY started_at`,
      );
      const recordings = await collect(
        'recordings',
        `SELECT id, call_id, mime_type, size_bytes, sha256, consent_confirmed_at,
                uploaded_by, created_at
         FROM call_recordings WHERE organization_id = $1 ORDER BY created_at`,
      );
      const transcripts = await collect(
        'transcripts',
        `SELECT id, call_id, provider, language, transcript, created_at, updated_at
         FROM call_transcripts WHERE organization_id = $1 ORDER BY created_at`,
      );
      const insights = await collect(
        'insights',
        `SELECT id, call_id, provider, model, summary, suggested_disposition, sentiment,
                score, created_at, updated_at
         FROM call_insights WHERE organization_id = $1 ORDER BY created_at`,
      );
      const qaReviews = await collect(
        'qaReviews',
        `SELECT id, call_id, reviewer_user_id, score, checklist, notes, created_at, updated_at
         FROM qa_reviews WHERE organization_id = $1 ORDER BY created_at`,
      );
      const followUps = await collect(
        'followUps',
        `SELECT id, lead_id, sent_by, channel, status, recipient, subject, body, provider,
                sent_at, created_at
         FROM follow_up_messages WHERE organization_id = $1 ORDER BY created_at`,
      );
      const campaigns = await collect(
        'campaigns',
        `SELECT id, name, status, assignment_mode, stage_id, source, priority, max_leads,
                created_by, started_at, completed_at, created_at
         FROM dialler_campaigns WHERE organization_id = $1 ORDER BY created_at`,
      );
      const campaignLeads = await collect(
        'campaignLeads',
        `SELECT campaign_id, lead_id, assigned_user_id, assigned_at
         FROM campaign_leads WHERE organization_id = $1 ORDER BY assigned_at`,
      );
      const auditLogs = await collect(
        'auditLogs',
        `SELECT id, actor_user_id, actor_email::text AS actor_email, action, entity_type,
                entity_id, summary, metadata, request_id, created_at
         FROM audit_logs WHERE organization_id = $1 ORDER BY created_at DESC`,
      );
      const retention = await client.query<Row>(
        `SELECT recording_days, transcript_days, message_days, lead_days,
                updated_by, updated_at
         FROM data_retention_policies WHERE organization_id = $1`,
        [orgId],
      );
      const apiKeys = await collect(
        'apiKeys',
        `SELECT id, name, key_prefix, scopes, created_by, last_used_at, expires_at,
                revoked_at, created_at
         FROM api_keys WHERE organization_id = $1 ORDER BY created_at`,
      );
      const webhooks = await collect(
        'webhooks',
        `SELECT id, url, event_types, is_active, last_success_at, last_failure_at,
                failure_count, created_by, created_at, updated_at
         FROM webhook_endpoints WHERE organization_id = $1 ORDER BY created_at`,
      );
      const webhookDeliveries = await collect(
        'webhookDeliveries',
        `SELECT id, endpoint_id, event_type, payload, attempt, status_code, error,
                duration_ms, created_at
         FROM webhook_deliveries WHERE organization_id = $1 ORDER BY created_at`,
      );
      const erasureRequests = await collect(
        'erasureRequests',
        `SELECT id, lead_id, lead_name, reason, status, requested_by, decided_by,
                decision_note, decided_at, completed_at, created_at
         FROM data_erasure_requests WHERE organization_id = $1 ORDER BY created_at DESC`,
      );
      const leadForms = await collect(
        'leadForms',
        `SELECT id, name, stage_id, owner_user_id, is_active, submission_count,
                created_by, created_at, updated_at
         FROM lead_forms WHERE organization_id = $1 ORDER BY created_at`,
      );
      const leadFormSubmissions = await collect(
        'leadFormSubmissions',
        `SELECT id, form_id, lead_id, outcome, detail, name, phone_e164, created_at
         FROM lead_form_submissions WHERE organization_id = $1 ORDER BY created_at`,
      );
      const incentiveRules = await collect(
        'incentiveRules',
        `SELECT id, name, description, metric, is_active, created_by, created_at, updated_at
         FROM incentive_rules WHERE organization_id = $1 ORDER BY created_at`,
      );
      const incentiveRuleVersions = await collect(
        'incentiveRuleVersions',
        `SELECT id, rule_id, version, tiers, cap_inr, effective_from, created_by, created_at
         FROM incentive_rule_versions WHERE organization_id = $1 ORDER BY created_at`,
      );

      const orgRow = organization.rows[0] ?? null;
      const slug =
        typeof orgRow?.slug === 'string' ? orgRow.slug.replace(/[^a-z0-9-]/gi, '-') : 'workspace';
      const meta: DataExportMeta = {
        version: DATA_EXPORT_VERSION,
        generatedAt: new Date().toISOString(),
        organizationId: orgId,
        truncated,
      };

      const bundle: OrganizationDataExport = {
        meta,
        organization: orgRow,
        teams,
        members,
        pipelines,
        stages,
        leads,
        activities,
        imports,
        tasks,
        calls,
        recordings,
        transcripts,
        insights,
        qaReviews,
        followUps,
        campaigns,
        campaignLeads,
        auditLogs,
        retention: retention.rows[0] ?? null,
        apiKeys,
        webhooks,
        webhookDeliveries,
        erasureRequests,
        leadForms,
        leadFormSubmissions,
        incentiveRules,
        incentiveRuleVersions,
      };

      const rowCount = [
        teams,
        members,
        pipelines,
        stages,
        leads,
        activities,
        imports,
        tasks,
        calls,
        recordings,
        transcripts,
        insights,
        qaReviews,
        followUps,
        campaigns,
        campaignLeads,
        auditLogs,
        apiKeys,
        webhooks,
        webhookDeliveries,
        erasureRequests,
        leadForms,
        leadFormSubmissions,
        incentiveRules,
        incentiveRuleVersions,
      ].reduce((total, rows) => total + rows.length, 0);

      await this.audit.record(client, orgId, {
        action: 'data.exported',
        entityType: 'organization',
        entityId: orgId,
        summary: 'Organization data exported',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { version: DATA_EXPORT_VERSION, rows: rowCount, truncated },
        ...auditRequestMeta(req),
      });

      return { slug, bundle };
    });

    const date = new Date().toISOString().slice(0, 10);
    return {
      filename: `vaani-export-${outcome.slug || 'workspace'}-${date}.json`,
      json: JSON.stringify(outcome.bundle, null, 2),
    };
  }

  // ---------------------------------------------------------------- erasure

  /** Any member who can see the lead may ask; the decision belongs to an owner. */
  async requestErasure(
    auth: AuthContext,
    input: CreateErasureRequestInput,
    req?: AuthedRequest,
  ): Promise<ErasureRequestRow> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const lead = await client.query<{ name: string }>(
        `SELECT l.name FROM leads l WHERE ${scope.where} AND l.id = $${scope.params.length + 1}`,
        [...scope.params, input.leadId],
      );
      const leadRow = lead.rows[0];
      if (!leadRow) throw new AppError(404, 'NOT_FOUND', 'Lead not found');

      const pending = await client.query(
        `SELECT 1 FROM data_erasure_requests
         WHERE organization_id = $1 AND lead_id = $2 AND status = 'pending'`,
        [orgId, input.leadId],
      );
      if (pending.rows[0]) {
        throw new AppError(
          409,
          'ERASURE_PENDING',
          'An erasure request for this lead is already waiting for a decision.',
        );
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO data_erasure_requests
           (organization_id, lead_id, lead_name, reason, requested_by)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING id`,
        [orgId, input.leadId, leadRow.name, input.reason, auth.userId],
      );
      const requestId = inserted.rows[0]?.id;
      if (!requestId) throw new AppError(500, 'INTERNAL', 'Could not record the request');

      const created = await client.query<ErasureDbRow>(
        `${ERASURE_SELECT} WHERE r.organization_id = $1 AND r.id = $2`,
        [orgId, requestId],
      );
      const row = created.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not load the request');

      await this.audit.record(client, orgId, {
        action: 'data.erasure_requested',
        entityType: 'lead',
        entityId: input.leadId,
        summary: 'Erasure requested for a lead',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { requestId },
        ...auditRequestMeta(req),
      });
      return mapErasure(row);
    });
  }

  async listErasureRequests(auth: AuthContext): Promise<ErasureRequestRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<ErasureDbRow>(
        `${ERASURE_SELECT} WHERE r.organization_id = $1
         ORDER BY (r.status = 'pending') DESC, r.created_at DESC
         LIMIT $2`,
        [orgId, ERASURE_REQUEST_LIST_LIMIT],
      );
      return result.rows.map(mapErasure);
    });
  }

  /**
   * Deletes the lead and everything hanging off it. Recording files are removed
   * from the storage driver after the transaction commits, because a file delete
   * cannot be rolled back. FK cascades clear activities, calls, transcripts,
   * insights, QA reviews, follow-ups, tasks and campaign links. Form submissions
   * are scrubbed of the person rather than deleted, matching the delivery log.
   */
  async approveErasure(
    auth: AuthContext,
    requestId: string,
    req?: AuthedRequest,
  ): Promise<ErasureResult> {
    const orgId = requireOrg(auth);

    const outcome = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const request = await this.lockPending(client, orgId, requestId);
      const leadId = request.lead_id;

      const counted = await client.query<ErasureCountRow>(
        `SELECT
           (SELECT count(*) FROM lead_activities
             WHERE organization_id = $1 AND lead_id = $2)::int AS activities,
           (SELECT count(*) FROM calls
             WHERE organization_id = $1 AND lead_id = $2)::int AS calls,
           (SELECT count(*) FROM call_recordings r
             JOIN calls c ON c.organization_id = r.organization_id AND c.id = r.call_id
             WHERE c.organization_id = $1 AND c.lead_id = $2)::int AS recordings,
           (SELECT count(*) FROM follow_up_messages
             WHERE organization_id = $1 AND lead_id = $2)::int AS follow_ups,
           (SELECT count(*) FROM tasks
             WHERE organization_id = $1 AND lead_id = $2)::int AS tasks,
           (SELECT count(*) FROM campaign_leads
             WHERE organization_id = $1 AND lead_id = $2)::int AS campaign_links,
           (SELECT count(*) FROM lead_form_submissions
             WHERE organization_id = $1 AND lead_id = $2)::int AS form_submissions`,
        [orgId, leadId],
      );
      const counts = counted.rows[0];
      if (!counts) throw new AppError(500, 'INTERNAL', 'Could not count the lead’s records');
      const removed = mapCounts(counts);

      const keys = await client.query<{ storage_key: string }>(
        `SELECT r.storage_key
         FROM call_recordings r
         JOIN calls c ON c.organization_id = r.organization_id AND c.id = r.call_id
         WHERE c.organization_id = $1 AND c.lead_id = $2`,
        [orgId, leadId],
      );

      // Form submissions keep the row and lose the person: the lead delete below
      // would otherwise leave a copy of the name and phone behind its back.
      await client.query(
        `UPDATE lead_form_submissions SET name = NULL, phone_e164 = NULL
         WHERE organization_id = $1 AND lead_id = $2`,
        [orgId, leadId],
      );

      const deleted = await client.query<{ id: string }>(
        'DELETE FROM leads WHERE organization_id = $1 AND id = $2 RETURNING id',
        [orgId, leadId],
      );
      const leadErased = deleted.rowCount === 1;
      const queued = await this.outbox.cancelForLead(client, orgId, leadId);
      const logged = await this.outbox.redactForLead(client, orgId, leadId);

      const completed = await client.query<ErasureDbRow>(
        `WITH changed AS (
           UPDATE data_erasure_requests
           SET status = 'completed', decided_by = $3, decided_at = now(),
               completed_at = now(), lead_name = NULL
           WHERE organization_id = $1 AND id = $2
           RETURNING *
         )
         SELECT ${ERASURE_COLUMNS}
         FROM changed r
         ${ERASURE_JOINS}`,
        [orgId, requestId, auth.userId],
      );
      const row = completed.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not close the request');

      await this.audit.record(client, orgId, {
        action: 'data.erasure_completed',
        entityType: 'lead',
        entityId: leadId,
        summary: leadErased ? 'Lead data erased' : 'Erasure completed; lead was already gone',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: {
          requestId,
          removed,
          leadErased,
          queuedEventsCancelled: queued,
          deliveryLogsRedacted: logged,
        },
        ...auditRequestMeta(req),
      });

      return {
        request: mapErasure(row),
        removed,
        storageKeys: keys.rows.map((key) => key.storage_key),
      };
    });

    await Promise.all(
      outcome.storageKeys.map((key) =>
        this.storage.remove(key).catch(() => {
          this.logger.warn({ event: 'data.erasure_recording_remove_failed' });
        }),
      ),
    );

    return { request: outcome.request, removed: outcome.removed };
  }

  async rejectErasure(
    auth: AuthContext,
    requestId: string,
    input: RejectErasureRequestInput,
    req?: AuthedRequest,
  ): Promise<ErasureRequestRow> {
    const orgId = requireOrg(auth);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const request = await this.lockPending(client, orgId, requestId);

      const rejected = await client.query<ErasureDbRow>(
        `WITH changed AS (
           UPDATE data_erasure_requests
           SET status = 'rejected', decided_by = $3, decided_at = now(), decision_note = $4
           WHERE organization_id = $1 AND id = $2
           RETURNING *
         )
         SELECT ${ERASURE_COLUMNS}
         FROM changed r
         ${ERASURE_JOINS}`,
        [orgId, requestId, auth.userId, input.note ?? null],
      );
      const row = rejected.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not close the request');

      await this.audit.record(client, orgId, {
        action: 'data.erasure_rejected',
        entityType: 'lead',
        entityId: request.lead_id,
        summary: 'Erasure request rejected',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { requestId },
        ...auditRequestMeta(req),
      });
      return mapErasure(row);
    });
  }

  private async lockPending(
    client: PoolClient,
    orgId: string,
    requestId: string,
  ): Promise<PendingRequestRow> {
    const found = await client.query<PendingRequestRow>(
      `SELECT id, lead_id, status FROM data_erasure_requests
       WHERE organization_id = $1 AND id = $2
       FOR UPDATE`,
      [orgId, requestId],
    );
    const row = found.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Erasure request not found');
    if (row.status !== 'pending') {
      throw new AppError(409, 'ALREADY_DECIDED', 'This request has already been decided');
    }
    return row;
  }
}
