// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  LEAD_OUTCOME_LABELS,
  LEAD_SOURCE_LABELS,
  toIndianE164,
  type ActivityKind,
  type AssignLeadInput,
  type CreateLeadInput,
  type LeadActivityRow,
  type LeadBoard,
  type LeadCounts,
  type LeadDetail,
  type LeadExportQuery,
  type LeadListQuery,
  type LeadOutcome,
  type LeadPriority,
  type LeadRow,
  type LeadSourceKey,
  type LeadStatus,
  type LogActivityInput,
  type MoveLeadStageInput,
  type Paginated,
  type StageCategory,
  type UpdateLeadInput,
  type WebhookEventType,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { PushService } from '../devices/push.service';
import { WebhookOutboxService } from '../webhooks/webhook-outbox.service';
import {
  canAssignLeads,
  leadScopeFilter,
  requireOrg,
  resolveLeadScope,
  type ScopeFilter,
} from './lead-access';

interface LeadDbRow {
  id: string;
  name: string;
  phone: string;
  phone_e164: string;
  email: string | null;
  company: string | null;
  city: string | null;
  source: string;
  source_detail: string | null;
  stage_id: string;
  stage_name: string;
  stage_category: string;
  status: string;
  priority: string;
  owner_user_id: string | null;
  owner_name: string | null;
  team_id: string | null;
  team_name: string | null;
  value_paise: string | null;
  notes: string | null;
  next_follow_up_at: Date | null;
  last_activity_at: Date | null;
  last_outcome: string | null;
  created_by: string;
  created_by_name: string | null;
  created_at: Date;
  updated_at: Date;
}

interface ActivityDbRow {
  id: string;
  kind: string;
  outcome: string | null;
  summary: string;
  actor_user_id: string | null;
  actor_name: string | null;
  next_follow_up_at: Date | null;
  occurred_at: Date;
}

interface StageRow {
  id: string;
  name: string;
  category: StageCategory;
}

interface BoardStageRow extends StageRow {
  key: string;
  position: number;
}

interface MemberRow {
  user_id: string;
  team_id: string | null;
  full_name: string;
}

const LEAD_COLUMNS = `
  l.id, l.name, l.phone, l.phone_e164, l.email::text AS email, l.company, l.city,
  l.source, l.source_detail, l.stage_id, s.name AS stage_name, s.category AS stage_category,
  l.status, l.priority, l.owner_user_id, u.full_name AS owner_name,
  l.team_id, t.name AS team_name, l.value_paise::text AS value_paise,
  l.notes, l.next_follow_up_at, l.last_activity_at, l.last_outcome,
  l.created_by, cu.full_name AS created_by_name, l.created_at, l.updated_at`;

const LEAD_FROM = `
  FROM leads l
  JOIN pipeline_stages s ON s.id = l.stage_id
  LEFT JOIN users u ON u.id = l.owner_user_id
  LEFT JOIN teams t ON t.id = l.team_id
  LEFT JOIN users cu ON cu.id = l.created_by`;

const LEAD_SELECT = `SELECT ${LEAD_COLUMNS} ${LEAD_FROM}`;

const SORT_SQL: Record<LeadListQuery['sort'], string> = {
  recent: 'l.last_activity_at DESC NULLS LAST, l.created_at DESC',
  created: 'l.created_at DESC',
  follow_up: 'l.next_follow_up_at ASC NULLS LAST, l.created_at DESC',
  name: 'l.name ASC',
};

/** An export is buffered in memory, so it needs a ceiling. 50k rows is a full SMB book. */
const EXPORT_MAX_ROWS = 50_000;

const EXPORT_HEADER = [
  'Name',
  'Phone',
  'Email',
  'Company',
  'City',
  'Source',
  'Stage',
  'Status',
  'Priority',
  'Owner',
  'Team',
  'Value (INR)',
  'Next follow-up',
  'Last outcome',
  'Created at',
].join(',');

export interface LeadCsvExport {
  csv: string;
  filename: string;
  rowCount: number;
  truncated: boolean;
}

interface ExportDbRow {
  name: string;
  phone: string;
  email: string | null;
  company: string | null;
  city: string | null;
  source: string;
  stage_name: string;
  status: string;
  priority: string;
  owner_name: string | null;
  team_name: string | null;
  value_paise: string | null;
  next_follow_up_at: Date | null;
  last_outcome: string | null;
  created_at: Date;
}

/**
 * Spreadsheet apps treat a leading =, +, - or @ as a formula. A lead name or
 * company is attacker-controlled through the public form, so every cell is
 * prefixed with an apostrophe when it could be read as one.
 */
function csvCell(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  let text = value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function titleCase(value: string): string {
  const spaced = value.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function csvRow(row: ExportDbRow): string {
  return [
    row.name,
    row.phone,
    row.email,
    row.company,
    row.city,
    LEAD_SOURCE_LABELS[row.source as LeadSourceKey] ?? titleCase(row.source),
    row.stage_name,
    titleCase(row.status),
    titleCase(row.priority),
    row.owner_name ?? 'Unassigned',
    row.team_name,
    row.value_paise === null ? '' : (Number(row.value_paise) / 100).toFixed(2),
    row.next_follow_up_at ? row.next_follow_up_at.toISOString() : '',
    row.last_outcome
      ? (LEAD_OUTCOME_LABELS[row.last_outcome as LeadOutcome] ?? titleCase(row.last_outcome))
      : '',
    row.created_at.toISOString(),
  ]
    .map(csvCell)
    .join(',');
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function statusForCategory(category: StageCategory): LeadStatus {
  if (category === 'won') return 'won';
  if (category === 'lost') return 'lost';
  return 'open';
}

function mapLead(row: LeadDbRow): LeadRow {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    phoneE164: row.phone_e164,
    email: row.email,
    company: row.company,
    city: row.city,
    source: row.source as LeadSourceKey,
    sourceDetail: row.source_detail,
    stageId: row.stage_id,
    stageName: row.stage_name,
    stageCategory: row.stage_category as StageCategory,
    status: row.status as LeadStatus,
    priority: row.priority as LeadPriority,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    teamId: row.team_id,
    teamName: row.team_name,
    valuePaise: row.value_paise === null ? null : Number(row.value_paise),
    nextFollowUpAt: row.next_follow_up_at ? row.next_follow_up_at.toISOString() : null,
    lastActivityAt: row.last_activity_at ? row.last_activity_at.toISOString() : null,
    lastOutcome: row.last_outcome as LeadOutcome | null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapActivity(row: ActivityDbRow): LeadActivityRow {
  return {
    id: row.id,
    kind: row.kind as ActivityKind,
    outcome: row.outcome as LeadOutcome | null,
    summary: row.summary,
    actorUserId: row.actor_user_id,
    actorName: row.actor_name,
    nextFollowUpAt: row.next_follow_up_at ? row.next_follow_up_at.toISOString() : null,
    occurredAt: row.occurred_at.toISOString(),
  };
}

interface MutationResult {
  detail: LeadDetail;
  stageChanged: boolean;
  assignmentChanged: boolean;
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookOutboxService,
    private readonly push: PushService,
  ) {}

  // -------------------------------------------------------------------- reads

  async list(auth: AuthContext, query: LeadListQuery): Promise<Paginated<LeadRow>> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const params: unknown[] = [...scope.params];
      const add = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const where = [scope.where];

      if (query.q) {
        const like = add(`%${query.q}%`);
        where.push(
          `(l.name ILIKE ${like} OR l.phone_e164 ILIKE ${like} OR l.company ILIKE ${like} OR l.email::text ILIKE ${like})`,
        );
      }
      if (query.stageId) where.push(`l.stage_id = ${add(query.stageId)}`);
      if (query.ownerUserId) where.push(`l.owner_user_id = ${add(query.ownerUserId)}`);
      if (query.teamId) where.push(`l.team_id = ${add(query.teamId)}`);
      if (query.source) where.push(`l.source = ${add(query.source)}`);
      if (query.priority) where.push(`l.priority = ${add(query.priority)}`);
      where.push(query.status ? `l.status = ${add(query.status)}` : "l.status <> 'archived'");

      const whereSql = where.join(' AND ');
      const total = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM leads l WHERE ${whereSql}`,
        params,
      );

      const limit = add(query.pageSize);
      const offset = add((query.page - 1) * query.pageSize);
      const rows = await client.query<LeadDbRow>(
        `${LEAD_SELECT} WHERE ${whereSql} ORDER BY ${SORT_SQL[query.sort]} LIMIT ${limit} OFFSET ${offset}`,
        params,
      );

      return {
        items: rows.rows.map(mapLead),
        total: total.rows[0]?.count ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  /**
   * The same rows the list shows, capped at EXPORT_MAX_ROWS. Reads go through
   * the tenant transaction so RLS and the role scope both apply, and every run
   * leaves an audit entry because lead data is leaving the product.
   */
  async exportCsv(
    auth: AuthContext,
    query: LeadExportQuery,
    req?: AuthedRequest,
  ): Promise<LeadCsvExport> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const params: unknown[] = [...scope.params];
      const add = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const where = [scope.where];

      if (query.q) {
        const like = add(`%${query.q}%`);
        where.push(
          `(l.name ILIKE ${like} OR l.phone_e164 ILIKE ${like} OR l.company ILIKE ${like} OR l.email::text ILIKE ${like})`,
        );
      }
      if (query.stageId) where.push(`l.stage_id = ${add(query.stageId)}`);
      if (query.ownerUserId) where.push(`l.owner_user_id = ${add(query.ownerUserId)}`);
      if (query.teamId) where.push(`l.team_id = ${add(query.teamId)}`);
      if (query.source) where.push(`l.source = ${add(query.source)}`);
      if (query.priority) where.push(`l.priority = ${add(query.priority)}`);
      where.push(query.status ? `l.status = ${add(query.status)}` : "l.status <> 'archived'");

      // One extra row tells us whether the cap was hit without a second count.
      const result = await client.query<ExportDbRow>(
        `SELECT l.name, l.phone, l.email::text AS email, l.company, l.city, l.source,
                s.name AS stage_name, l.status, l.priority,
                u.full_name AS owner_name, t.name AS team_name,
                l.value_paise::text AS value_paise, l.next_follow_up_at, l.last_outcome,
                l.created_at
         FROM leads l
         JOIN pipeline_stages s ON s.id = l.stage_id
         LEFT JOIN users u ON u.id = l.owner_user_id
         LEFT JOIN teams t ON t.id = l.team_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${SORT_SQL[query.sort]}
         LIMIT ${EXPORT_MAX_ROWS + 1}`,
        params,
      );

      const truncated = result.rows.length > EXPORT_MAX_ROWS;
      const rows = truncated ? result.rows.slice(0, EXPORT_MAX_ROWS) : result.rows;
      const csv = [EXPORT_HEADER, ...rows.map(csvRow)].join('\r\n');
      const filename = `vaani-leads-${new Date().toISOString().slice(0, 10)}.csv`;

      await this.audit.record(client, orgId, {
        action: 'lead.exported',
        entityType: 'lead_export',
        entityId: null,
        summary: `Exported ${rows.length} leads to CSV`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: { rowCount: rows.length, truncated, sort: query.sort },
        ...auditRequestMeta(req),
      });

      return { csv, filename, rowCount: rows.length, truncated };
    });
  }

  async getDetail(auth: AuthContext, leadId: string): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    return this.db.withTenant(orgId, auth.userId, async (client) =>
      this.readDetail(client, orgId, leadId, scope),
    );
  }

  async counts(auth: AuthContext): Promise<LeadCounts> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const org = await client.query<{ timezone: string }>(
        'SELECT timezone FROM organizations WHERE id = $1',
        [orgId],
      );
      const zone = org.rows[0]?.timezone ?? 'Asia/Kolkata';
      const params = [...scope.params, zone];
      const tz = `$${params.length}`;

      const result = await client.query<{
        open: number;
        won: number;
        lost: number;
        due_today: number;
        overdue: number;
        unassigned: number;
      }>(
        `SELECT
           (count(*) FILTER (WHERE l.status = 'open'))::int AS open,
           (count(*) FILTER (WHERE l.status = 'won'))::int AS won,
           (count(*) FILTER (WHERE l.status = 'lost'))::int AS lost,
           (count(*) FILTER (
             WHERE l.status = 'open'
               AND l.next_follow_up_at >= date_trunc('day', now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz}
               AND l.next_follow_up_at < (date_trunc('day', now() AT TIME ZONE ${tz}) + interval '1 day') AT TIME ZONE ${tz}
           ))::int AS due_today,
           (count(*) FILTER (
             WHERE l.status = 'open' AND l.next_follow_up_at < now()
           ))::int AS overdue,
           (count(*) FILTER (
             WHERE l.status = 'open' AND l.owner_user_id IS NULL
           ))::int AS unassigned
         FROM leads l WHERE ${scope.where}`,
        params,
      );
      const row = result.rows[0];
      return {
        open: row?.open ?? 0,
        won: row?.won ?? 0,
        lost: row?.lost ?? 0,
        dueToday: row?.due_today ?? 0,
        overdue: row?.overdue ?? 0,
        unassigned: row?.unassigned ?? 0,
      };
    });
  }

  async board(auth: AuthContext, pipelineId?: string): Promise<LeadBoard> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const pipeline = pipelineId
        ? await client.query<{ id: string }>(
            'SELECT id FROM pipelines WHERE organization_id = $1 AND id = $2',
            [orgId, pipelineId],
          )
        : await client.query<{ id: string }>(
            `SELECT id FROM pipelines WHERE organization_id = $1
             ORDER BY is_default DESC, created_at LIMIT 1`,
            [orgId],
          );
      const pipelineRow = pipeline.rows[0];
      if (!pipelineRow) {
        if (pipelineId) throw new AppError(404, 'NOT_FOUND', 'Pipeline not found');
        return { stages: [], unscheduled: 0 };
      }

      const stages = await client.query<BoardStageRow>(
        `SELECT id, key, name, category, position FROM pipeline_stages
         WHERE organization_id = $1 AND pipeline_id = $2
         ORDER BY position`,
        [orgId, pipelineRow.id],
      );
      if (stages.rows.length === 0) return { stages: [], unscheduled: 0 };

      const params: unknown[] = [...scope.params];
      params.push(stages.rows.map((stage) => stage.id));
      const stageParam = `$${params.length}`;

      const leads = await client.query<LeadDbRow & { rn: string }>(
        `SELECT * FROM (
           SELECT ${LEAD_COLUMNS},
                  row_number() OVER (
                    PARTITION BY l.stage_id
                    ORDER BY l.last_activity_at DESC NULLS LAST, l.created_at DESC
                  ) AS rn
           ${LEAD_FROM}
           WHERE ${scope.where} AND l.status <> 'archived' AND l.stage_id = ANY(${stageParam}::uuid[])
         ) board
         WHERE board.rn <= 50`,
        params,
      );

      const totals = await client.query<{ stage_id: string; total: number; value_paise: string }>(
        `SELECT l.stage_id,
                count(*)::int AS total,
                COALESCE(sum(l.value_paise), 0)::text AS value_paise
         FROM leads l
         WHERE ${scope.where} AND l.status <> 'archived' AND l.stage_id = ANY(${stageParam}::uuid[])
         GROUP BY l.stage_id`,
        params,
      );
      const totalsByStage = new Map(totals.rows.map((row) => [row.stage_id, row]));

      const unscheduled = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM leads l
         WHERE ${scope.where} AND l.status = 'open' AND l.next_follow_up_at IS NULL`,
        scope.params,
      );

      const byStage = new Map<string, LeadRow[]>();
      for (const row of leads.rows) {
        const bucket = byStage.get(row.stage_id) ?? [];
        bucket.push(mapLead(row));
        byStage.set(row.stage_id, bucket);
      }

      return {
        stages: stages.rows.map((stage) => {
          const totalsRow = totalsByStage.get(stage.id);
          return {
            stage: {
              id: stage.id,
              key: stage.key,
              name: stage.name,
              position: stage.position,
              category: stage.category,
            },
            total: totalsRow?.total ?? 0,
            valuePaise: totalsRow ? Number(totalsRow.value_paise) : 0,
            leads: byStage.get(stage.id) ?? [],
          };
        }),
        unscheduled: unscheduled.rows[0]?.count ?? 0,
      };
    });
  }

  // ------------------------------------------------------------------ writes

  async create(
    auth: AuthContext,
    input: CreateLeadInput,
    req?: AuthedRequest,
  ): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const e164 = toIndianE164(input.phone);
    if (!e164) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Enter a valid Indian mobile number', {
        phone: ['Enter a valid Indian mobile number'],
      });
    }
    const canAssign = canAssignLeads(auth);

    const detail = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const stage = await this.resolveStage(client, orgId, input.stageId);

      const ownerId = input.ownerUserId === undefined ? auth.userId : input.ownerUserId;
      if (ownerId && ownerId !== auth.userId && !canAssign) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only leads managers can assign a lead to someone else',
        );
      }
      if (ownerId === null && !canAssign) {
        throw new AppError(403, 'FORBIDDEN', 'Only leads managers can leave a lead unassigned');
      }
      if (input.teamId && !canAssign) {
        throw new AppError(403, 'FORBIDDEN', 'Only leads managers can place a lead in a team');
      }

      let ownerMember: MemberRow | null = null;
      if (ownerId) {
        ownerMember = await this.memberFor(client, orgId, ownerId);
        if (!ownerMember) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Choose a teammate in this workspace', {
            ownerUserId: ['Choose an active teammate'],
          });
        }
      }
      const teamId = input.teamId ?? ownerMember?.team_id ?? null;
      if (teamId) await this.assertTeam(client, orgId, teamId);

      let created: { id: string } | undefined;
      try {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO leads (
             organization_id, name, phone, phone_e164, email, company, city,
             source, source_detail, stage_id, status, priority, owner_user_id, team_id,
             value_paise, notes, next_follow_up_at, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           RETURNING id`,
          [
            orgId,
            input.name,
            e164.slice(3),
            e164,
            input.email ?? null,
            input.company ?? null,
            input.city ?? null,
            input.source,
            input.sourceDetail ?? null,
            stage.id,
            statusForCategory(stage.category),
            input.priority,
            ownerId,
            teamId,
            input.valuePaise ?? null,
            input.notes ?? null,
            input.nextFollowUpAt ?? null,
            auth.userId,
          ],
        );
        created = inserted.rows[0];
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError(409, 'CONFLICT', 'A lead with this phone number already exists');
        }
        throw error;
      }
      if (!created) throw new AppError(500, 'INTERNAL', 'Could not create the lead');

      await this.insertActivity(
        client,
        orgId,
        created.id,
        auth.userId,
        'system',
        `Lead created from ${LEAD_SOURCE_LABELS[input.source]}`,
      );
      await this.audit.record(client, orgId, {
        action: 'lead.created',
        entityType: 'lead',
        entityId: created.id,
        summary: `Lead created (${LEAD_SOURCE_LABELS[input.source]})`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      const snapshot = await this.readDetail(client, orgId, created.id, null);
      await this.queueEvent(client, orgId, 'lead.created', snapshot);
      return snapshot;
    });

    return detail;
  }

  async update(
    auth: AuthContext,
    leadId: string,
    input: UpdateLeadInput,
    req?: AuthedRequest,
  ): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    const canAssign = canAssignLeads(auth);
    const has = (key: keyof UpdateLeadInput) => Object.prototype.hasOwnProperty.call(input, key);

    const result = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadScoped(client, scope, leadId);

      const params: unknown[] = [...scope.params];
      const add = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const sets: string[] = [];
      const set = (column: string, value: unknown) => {
        sets.push(`${column} = ${add(value)}`);
      };

      if (has('name') && input.name !== undefined) set('name', input.name);
      if (has('phone') && input.phone !== undefined) {
        const e164 = toIndianE164(input.phone);
        if (!e164) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Enter a valid Indian mobile number', {
            phone: ['Enter a valid Indian mobile number'],
          });
        }
        set('phone', e164.slice(3));
        set('phone_e164', e164);
      }
      if (has('email')) set('email', input.email ?? null);
      if (has('company') && input.company !== undefined) set('company', input.company);
      if (has('city') && input.city !== undefined) set('city', input.city);
      if (has('source') && input.source !== undefined) set('source', input.source);
      if (has('sourceDetail') && input.sourceDetail !== undefined) {
        set('source_detail', input.sourceDetail);
      }
      if (has('priority') && input.priority !== undefined) set('priority', input.priority);
      if (has('valuePaise')) set('value_paise', input.valuePaise ?? null);
      if (has('notes') && input.notes !== undefined) set('notes', input.notes);
      if (has('nextFollowUpAt')) set('next_follow_up_at', input.nextFollowUpAt ?? null);

      let stageChanged = false;
      let nextStage: StageRow | null = null;
      if (has('stageId') && input.stageId) {
        nextStage = await this.resolveStage(client, orgId, input.stageId);
        if (nextStage.id !== current.stage_id) {
          set('stage_id', nextStage.id);
          stageChanged = true;
        }
      }

      let assignmentChanged = false;
      let nextOwner: MemberRow | null = current.owner_user_id
        ? await this.memberFor(client, orgId, current.owner_user_id)
        : null;
      let nextOwnerId = current.owner_user_id;
      let nextTeamId = current.team_id;

      if (has('ownerUserId')) {
        nextOwnerId = input.ownerUserId ?? null;
        nextOwner = nextOwnerId ? await this.memberFor(client, orgId, nextOwnerId) : null;
        if (nextOwnerId && !nextOwner) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Choose a teammate in this workspace', {
            ownerUserId: ['Choose an active teammate'],
          });
        }
        if (!has('teamId')) nextTeamId = nextOwner?.team_id ?? null;
      }
      if (has('teamId')) nextTeamId = input.teamId ?? null;
      if (nextTeamId) await this.assertTeam(client, orgId, nextTeamId);

      if (nextOwnerId !== current.owner_user_id || nextTeamId !== current.team_id) {
        if (!canAssign) {
          throw new AppError(403, 'FORBIDDEN', 'Only leads managers can reassign a lead');
        }
        assignmentChanged = true;
        set('owner_user_id', nextOwnerId);
        set('team_id', nextTeamId);
      }

      let archivedEvent: 'archived' | 'restored' | null = null;
      if (has('archive') && input.archive !== undefined) {
        if (input.archive) {
          set('status', 'archived');
          set('archived_at', new Date());
          archivedEvent = 'archived';
        } else {
          const category = (nextStage?.category ?? current.stage_category) as StageCategory;
          set('status', statusForCategory(category));
          set('archived_at', null);
          archivedEvent = 'restored';
        }
      } else if (stageChanged && nextStage) {
        set('status', statusForCategory(nextStage.category));
        if (current.status === 'archived') set('archived_at', null);
      }

      if (sets.length === 0) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Nothing to update');
      }

      const idParam = add(leadId);
      try {
        const updated = await client.query(
          `UPDATE leads AS l SET ${sets.join(', ')} WHERE ${scope.where} AND l.id = ${idParam} RETURNING l.id`,
          params,
        );
        if (!updated.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Lead not found');
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError(409, 'CONFLICT', 'A lead with this phone number already exists');
        }
        throw error;
      }

      if (stageChanged && nextStage) {
        await this.insertActivity(
          client,
          orgId,
          leadId,
          auth.userId,
          'stage_change',
          `Stage changed to ${nextStage.name}`,
        );
        await this.recordAudit(
          client,
          orgId,
          auth,
          'lead.stage_changed',
          leadId,
          `Stage changed to ${nextStage.name}`,
          req,
        );
      }
      if (assignmentChanged) {
        await this.insertActivity(
          client,
          orgId,
          leadId,
          auth.userId,
          'assignment',
          nextOwner ? `Assigned to ${nextOwner.full_name}` : 'Lead unassigned',
        );
        await this.recordAudit(
          client,
          orgId,
          auth,
          'lead.assigned',
          leadId,
          'Lead assignment changed',
          req,
        );
      }
      if (archivedEvent) {
        await this.insertActivity(
          client,
          orgId,
          leadId,
          auth.userId,
          'system',
          archivedEvent === 'archived' ? 'Lead archived' : 'Lead restored',
        );
      }
      if (!stageChanged && !assignmentChanged && !archivedEvent) {
        await this.recordAudit(
          client,
          orgId,
          auth,
          'lead.updated',
          leadId,
          'Lead details updated',
          req,
        );
      }
      if (archivedEvent) {
        await this.recordAudit(
          client,
          orgId,
          auth,
          archivedEvent === 'archived' ? 'lead.archived' : 'lead.restored',
          leadId,
          archivedEvent === 'archived' ? 'Lead archived' : 'Lead restored',
          req,
        );
      }

      const snapshot = await this.readDetail(client, orgId, leadId, null);
      if (stageChanged) await this.queueEvent(client, orgId, 'lead.stage_changed', snapshot);
      if (assignmentChanged) await this.queueEvent(client, orgId, 'lead.assigned', snapshot);

      return {
        detail: snapshot,
        stageChanged,
        assignmentChanged,
      } satisfies MutationResult;
    });

    return result.detail;
  }

  async moveStage(
    auth: AuthContext,
    leadId: string,
    input: MoveLeadStageInput,
    req?: AuthedRequest,
  ): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));

    const detail = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadScoped(client, scope, leadId);
      const stage = await this.resolveStage(client, orgId, input.stageId);
      if (stage.id === current.stage_id) {
        return this.readDetail(client, orgId, leadId, null);
      }

      await client.query(
        `UPDATE leads SET stage_id = $1, status = $2, archived_at = NULL
         WHERE organization_id = $3 AND id = $4`,
        [stage.id, statusForCategory(stage.category), orgId, leadId],
      );
      await this.insertActivity(
        client,
        orgId,
        leadId,
        auth.userId,
        'stage_change',
        `Stage changed to ${stage.name}`,
      );
      await this.recordAudit(
        client,
        orgId,
        auth,
        'lead.stage_changed',
        leadId,
        `Stage changed to ${stage.name}`,
        req,
      );
      const snapshot = await this.readDetail(client, orgId, leadId, null);
      await this.queueEvent(client, orgId, 'lead.stage_changed', snapshot);
      return snapshot;
    });

    return detail;
  }

  async assign(
    auth: AuthContext,
    leadId: string,
    input: AssignLeadInput,
    req?: AuthedRequest,
  ): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    let assignedTo: string | null = null;

    const detail = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadScoped(client, scope, leadId);

      const owner = input.ownerUserId
        ? await this.memberFor(client, orgId, input.ownerUserId)
        : null;
      if (input.ownerUserId && !owner) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose a teammate in this workspace', {
          ownerUserId: ['Choose an active teammate'],
        });
      }
      const teamId = input.teamId === undefined ? (owner?.team_id ?? null) : input.teamId;
      if (teamId) await this.assertTeam(client, orgId, teamId);

      if (input.ownerUserId === current.owner_user_id && teamId === current.team_id) {
        return this.readDetail(client, orgId, leadId, null);
      }

      await client.query(
        'UPDATE leads SET owner_user_id = $1, team_id = $2 WHERE organization_id = $3 AND id = $4',
        [owner?.user_id ?? null, teamId, orgId, leadId],
      );
      assignedTo = owner?.user_id ?? null;
      await this.insertActivity(
        client,
        orgId,
        leadId,
        auth.userId,
        'assignment',
        owner ? `Assigned to ${owner.full_name}` : 'Lead unassigned',
      );
      await this.recordAudit(
        client,
        orgId,
        auth,
        'lead.assigned',
        leadId,
        owner ? 'Lead assigned to a teammate' : 'Lead unassigned',
        req,
      );
      const snapshot = await this.readDetail(client, orgId, leadId, null);
      await this.queueEvent(client, orgId, 'lead.assigned', snapshot);
      return snapshot;
    });

    // Lock-screen notifications never carry a name or number; the app loads the
    // lead after the agent opens it.
    if (assignedTo && assignedTo !== auth.userId) {
      void this.push
        .sendToUser(orgId, assignedTo, {
          title: 'New lead assigned',
          body: 'A lead was assigned to you. Open the app to see it.',
          data: { type: 'lead_assigned', leadId },
        })
        .catch(() => undefined);
    }
    return detail;
  }

  async logActivity(
    auth: AuthContext,
    leadId: string,
    input: LogActivityInput,
    req?: AuthedRequest,
  ): Promise<LeadDetail> {
    const orgId = requireOrg(auth);
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    const hasFollowUp = Object.prototype.hasOwnProperty.call(input, 'nextFollowUpAt');

    const detail = await this.db.withTenant(orgId, auth.userId, async (client) => {
      await this.loadScoped(client, scope, leadId);

      await this.insertActivity(client, orgId, leadId, auth.userId, input.kind, input.summary, {
        outcome: input.outcome ?? null,
        nextFollowUpAt: input.nextFollowUpAt ?? null,
      });

      if (hasFollowUp) {
        await client.query(
          `UPDATE leads SET last_activity_at = now(), last_outcome = COALESCE($1, last_outcome),
             next_follow_up_at = $2
           WHERE organization_id = $3 AND id = $4`,
          [input.outcome ?? null, input.nextFollowUpAt ?? null, orgId, leadId],
        );
      } else {
        await client.query(
          `UPDATE leads SET last_activity_at = now(), last_outcome = COALESCE($1, last_outcome)
           WHERE organization_id = $2 AND id = $3`,
          [input.outcome ?? null, orgId, leadId],
        );
      }

      const label =
        input.kind === 'call'
          ? `Call logged${input.outcome ? ` (${LEAD_OUTCOME_LABELS[input.outcome]})` : ''}`
          : `${input.kind.charAt(0).toUpperCase()}${input.kind.slice(1)} logged`;
      await this.recordAudit(client, orgId, auth, 'lead.activity_logged', leadId, label, req);

      return this.readDetail(client, orgId, leadId, null);
    });

    return detail;
  }

  // ----------------------------------------------------------------- helpers

  private async readDetail(
    client: PoolClient,
    orgId: string,
    leadId: string,
    scope: ScopeFilter | null,
  ): Promise<LeadDetail> {
    const where = scope
      ? `${scope.where} AND l.id = $${scope.params.length + 1}`
      : 'l.organization_id = $1 AND l.id = $2';
    const params = scope ? [...scope.params, leadId] : [orgId, leadId];

    const result = await client.query<LeadDbRow>(`${LEAD_SELECT} WHERE ${where}`, params);
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Lead not found');

    const activities = await client.query<ActivityDbRow>(
      `SELECT a.id, a.kind, a.outcome, a.summary, a.actor_user_id,
              COALESCE(u.full_name, 'System') AS actor_name,
              a.next_follow_up_at, a.occurred_at
       FROM lead_activities a
       LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.lead_id = $1 AND a.organization_id = $2
       ORDER BY a.occurred_at DESC, a.id DESC
       LIMIT 100`,
      [leadId, orgId],
    );

    return {
      ...mapLead(row),
      notes: row.notes,
      createdByName: row.created_by_name,
      activities: activities.rows.map(mapActivity),
    };
  }

  private async loadScoped(
    client: PoolClient,
    scope: ScopeFilter,
    leadId: string,
  ): Promise<LeadDbRow> {
    const result = await client.query<LeadDbRow>(
      `${LEAD_SELECT} WHERE ${scope.where} AND l.id = $${scope.params.length + 1}`,
      [...scope.params, leadId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Lead not found');
    return row;
  }

  private async resolveStage(
    client: PoolClient,
    orgId: string,
    stageId?: string,
  ): Promise<StageRow> {
    if (stageId) {
      const result = await client.query<StageRow>(
        'SELECT id, name, category FROM pipeline_stages WHERE organization_id = $1 AND id = $2',
        [orgId, stageId],
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose a stage from this workspace', {
          stageId: ['Choose a stage from this workspace'],
        });
      }
      return row;
    }

    const result = await client.query<StageRow>(
      `SELECT s.id, s.name, s.category
       FROM pipeline_stages s
       JOIN pipelines p ON p.id = s.pipeline_id
       WHERE s.organization_id = $1
       ORDER BY p.is_default DESC, p.created_at, s.position
       LIMIT 1`,
      [orgId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(500, 'INTERNAL', 'This workspace has no pipeline stages');
    return row;
  }

  private async memberFor(
    client: PoolClient,
    orgId: string,
    userId: string,
  ): Promise<MemberRow | null> {
    const result = await client.query<MemberRow>(
      `SELECT m.user_id, m.team_id, u.full_name
       FROM organization_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1 AND m.user_id = $2 AND m.status = 'active'`,
      [orgId, userId],
    );
    return result.rows[0] ?? null;
  }

  private async assertTeam(client: PoolClient, orgId: string, teamId: string): Promise<void> {
    const result = await client.query(
      'SELECT 1 FROM teams WHERE organization_id = $1 AND id = $2',
      [orgId, teamId],
    );
    if (!result.rows[0]) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Choose a team from this workspace', {
        teamId: ['Choose a team from this workspace'],
      });
    }
  }

  private async insertActivity(
    client: PoolClient,
    orgId: string,
    leadId: string,
    actorUserId: string | null,
    kind: ActivityKind,
    summary: string,
    options?: {
      outcome?: LeadOutcome | null;
      nextFollowUpAt?: string | null;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO lead_activities
         (organization_id, lead_id, actor_user_id, kind, outcome, summary, next_follow_up_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        orgId,
        leadId,
        actorUserId,
        kind,
        options?.outcome ?? null,
        summary,
        options?.nextFollowUpAt ?? null,
      ],
    );
  }

  private async recordAudit(
    client: PoolClient,
    orgId: string,
    auth: AuthContext,
    action: string,
    leadId: string,
    summary: string,
    req?: AuthedRequest,
  ): Promise<void> {
    await this.audit.record(client, orgId, {
      action,
      entityType: 'lead',
      entityId: leadId,
      summary,
      actorUserId: auth.userId,
      actorEmail: auth.email,
      ...auditRequestMeta(req),
    });
  }

  /**
   * Queues the outbound event on the caller's own transaction, so a committed lead
   * change always has a queued notification and a rolled back one queues nothing.
   */
  private queueEvent(
    client: PoolClient,
    orgId: string,
    eventType: WebhookEventType,
    lead: LeadRow,
  ): Promise<number> {
    return this.webhooks.enqueue(
      client,
      orgId,
      eventType,
      {
        id: randomUUID(),
        event: eventType,
        occurredAt: new Date().toISOString(),
        data: {
          lead: {
            id: lead.id,
            name: lead.name,
            phoneE164: lead.phoneE164,
            email: lead.email,
            company: lead.company,
            city: lead.city,
            source: lead.source,
            stageId: lead.stageId,
            stageName: lead.stageName,
            status: lead.status,
            priority: lead.priority,
            ownerUserId: lead.ownerUserId,
            teamId: lead.teamId,
            valuePaise: lead.valuePaise,
          },
        },
      },
      lead.id,
    );
  }
}
