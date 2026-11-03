// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  INCENTIVE_METRICS,
  PERMISSIONS,
  computeIncentive,
  roundInr,
  type AddIncentiveRuleVersionInput,
  type CreateIncentiveRuleInput,
  type IncentiveLine,
  type IncentiveMemberPreview,
  type IncentiveMetric,
  type IncentivePreview,
  type IncentivePreviewQuery,
  type IncentivePreviewRule,
  type IncentiveRuleDetail,
  type IncentiveRuleRow,
  type IncentiveRuleVersion,
  type IncentiveTier,
  type UpdateIncentiveRuleInput,
} from '@vaani/shared';
import type { AuthContext } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AppError } from '../common/app-error';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';

const CONNECTED_OUTCOME_SQL =
  "c.outcome IN ('connected', 'interested', 'not_interested', 'callback')";

interface RuleDbRow {
  id: string;
  name: string;
  description: string | null;
  metric: string;
  is_active: boolean;
  version_count: number;
  version: number | null;
  tiers: unknown;
  cap_inr: string | null;
  effective_from: string | null;
  version_created_by_name: string | null;
  version_created_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface VersionDbRow {
  version: number;
  tiers: unknown;
  cap_inr: string | null;
  effective_from: string;
  created_by_name: string | null;
  created_at: Date;
}

interface PreviewRuleRow {
  rule_id: string;
  name: string;
  metric: string;
  version: number;
  tiers: unknown;
  cap_inr: string | null;
}

interface PreviewMemberRow {
  user_id: string;
  name: string;
  role_key: string | null;
  calls: number;
  connected_calls: number;
  talk_time_seconds: number;
  won_leads: number;
}

const RULES_SELECT = `SELECT r.id, r.name, r.description, r.metric, r.is_active,
        r.created_at, r.updated_at,
        v.version, v.tiers, v.cap_inr,
        to_char(v.effective_from, 'YYYY-MM-DD') AS effective_from,
        creator.full_name AS version_created_by_name,
        v.created_at AS version_created_at,
        (SELECT count(*)::int FROM incentive_rule_versions allv WHERE allv.rule_id = r.id)
          AS version_count
 FROM incentive_rules r
 LEFT JOIN LATERAL (
   SELECT * FROM incentive_rule_versions x
   WHERE x.rule_id = r.id
   ORDER BY x.version DESC
   LIMIT 1
 ) v ON true
 LEFT JOIN users creator ON creator.id = v.created_by`;

function mapTiers(value: unknown): IncentiveTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (typeof entry !== 'object' || entry === null) return null;
      const tier = entry as Record<string, unknown>;
      const fromUnits = Number(tier.fromUnits);
      const toUnits = tier.toUnits === null ? null : Number(tier.toUnits);
      const ratePerUnitInr = Number(tier.ratePerUnitInr);
      if (!Number.isFinite(fromUnits) || !Number.isFinite(ratePerUnitInr)) return null;
      if (toUnits !== null && !Number.isFinite(toUnits)) return null;
      return { fromUnits, toUnits, ratePerUnitInr };
    })
    .filter((tier): tier is IncentiveTier => tier !== null);
}

function mapVersion(row: {
  version: number;
  tiers: unknown;
  cap_inr: string | null;
  effective_from: string;
  created_by_name: string | null;
  created_at: Date;
}): IncentiveRuleVersion {
  return {
    version: row.version,
    tiers: mapTiers(row.tiers),
    capInr: row.cap_inr === null ? null : Number(row.cap_inr),
    effectiveFrom: row.effective_from,
    createdByName: row.created_by_name,
    createdAt: row.created_at.toISOString(),
  };
}

function mapRule(row: RuleDbRow): IncentiveRuleRow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    metric: isIncentiveMetric(row.metric) ? row.metric : 'connected_calls',
    isActive: row.is_active,
    versionCount: row.version_count,
    currentVersion:
      row.version === null || row.effective_from === null || row.version_created_at === null
        ? null
        : mapVersion({
            version: row.version,
            tiers: row.tiers,
            cap_inr: row.cap_inr,
            effective_from: row.effective_from,
            created_by_name: row.version_created_by_name,
            created_at: row.version_created_at,
          }),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function isIncentiveMetric(value: string): value is IncentiveMetric {
  return (INCENTIVE_METRICS as readonly string[]).includes(value);
}

function unitsFor(metric: IncentiveMetric, row: PreviewMemberRow): number {
  if (metric === 'connected_calls') return row.connected_calls;
  if (metric === 'talk_minutes') return Math.floor(row.talk_time_seconds / 60);
  return row.won_leads;
}

@Injectable()
export class IncentivesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async listRules(auth: AuthContext): Promise<IncentiveRuleRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<RuleDbRow>(
        `${RULES_SELECT} WHERE r.organization_id = $1 ORDER BY r.created_at DESC`,
        [orgId],
      );
      return result.rows.map(mapRule);
    });
  }

  async getRule(auth: AuthContext, ruleId: string): Promise<IncentiveRuleDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, (client) =>
      this.loadDetail(client, orgId, ruleId),
    );
  }

  async createRule(
    auth: AuthContext,
    input: CreateIncentiveRuleInput,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<IncentiveRuleDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO incentive_rules
           (organization_id, name, description, metric, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [orgId, input.name, input.description ?? null, input.metric, auth.userId],
      );
      const ruleId = created.rows[0]?.id;
      if (!ruleId) throw new AppError(500, 'INTERNAL', 'Could not create the rule');

      await this.insertVersion(client, orgId, ruleId, auth.userId, 1, input);

      await this.audit.record(client, orgId, {
        action: 'incentive_rule.created',
        entityType: 'incentive_rule',
        entityId: ruleId,
        summary: 'Incentive rule created',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return this.loadDetail(client, orgId, ruleId);
    });
  }

  async updateRule(
    auth: AuthContext,
    ruleId: string,
    input: UpdateIncentiveRuleInput,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<IncentiveRuleDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadRule(client, orgId, ruleId);
      const sets: string[] = [];
      const params: unknown[] = [orgId, ruleId];
      const set = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (input.name !== undefined) set('name', input.name);
      if (input.description !== undefined) set('description', input.description);
      if (input.isActive !== undefined) set('is_active', input.isActive);
      if (sets.length === 0)
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose something to change');

      await client.query(
        `UPDATE incentive_rules SET ${sets.join(', ')} WHERE organization_id = $1 AND id = $2`,
        params,
      );

      await this.audit.record(client, orgId, {
        action:
          input.isActive === undefined || input.isActive === current.isActive
            ? 'incentive_rule.updated'
            : input.isActive
              ? 'incentive_rule.resumed'
              : 'incentive_rule.paused',
        entityType: 'incentive_rule',
        entityId: ruleId,
        summary: 'Incentive rule updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return this.loadDetail(client, orgId, ruleId);
    });
  }

  async addVersion(
    auth: AuthContext,
    ruleId: string,
    input: AddIncentiveRuleVersionInput,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<IncentiveRuleDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadRule(client, orgId, ruleId);
      const latest = current.currentVersion;
      if (latest && input.effectiveFrom <= latest.effectiveFrom) {
        throw new AppError(
          422,
          'VALIDATION_FAILED',
          'A new version must start after the latest version',
        );
      }
      const next = await client.query<{ version: number }>(
        `SELECT COALESCE(max(version), 0) + 1 AS version
         FROM incentive_rule_versions WHERE rule_id = $1`,
        [ruleId],
      );
      const version = next.rows[0]?.version;
      if (!version) throw new AppError(500, 'INTERNAL', 'Could not version the rule');

      await this.insertVersion(client, orgId, ruleId, auth.userId, version, input);

      await this.audit.record(client, orgId, {
        action: 'incentive_rule.versioned',
        entityType: 'incentive_rule',
        entityId: ruleId,
        summary: `Incentive rule version ${version} added`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return this.loadDetail(client, orgId, ruleId);
    });
  }

  async preview(auth: AuthContext, query: IncentivePreviewQuery): Promise<IncentivePreview> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const settings = await client.query<{ timezone: string; today: string }>(
        `SELECT o.timezone,
                to_char((now() AT TIME ZONE o.timezone)::date, 'YYYY-MM-DD') AS today
         FROM organizations o WHERE o.id = $1`,
        [orgId],
      );
      const timezone = settings.rows[0]?.timezone ?? 'Asia/Kolkata';
      const today = settings.rows[0]?.today;
      if (!today) throw new AppError(404, 'NOT_FOUND', 'Organization not found');

      const from = query.from ?? `${today.slice(0, 7)}-01`;
      const to = query.to ?? today;

      const rules = await client.query<PreviewRuleRow>(
        `SELECT r.id AS rule_id, r.name, r.metric, v.version, v.tiers, v.cap_inr
         FROM incentive_rules r
         JOIN LATERAL (
           SELECT * FROM incentive_rule_versions x
           WHERE x.rule_id = r.id AND x.effective_from <= $2::date
           ORDER BY x.effective_from DESC, x.version DESC
           LIMIT 1
         ) v ON true
         WHERE r.organization_id = $1 AND r.is_active
         ORDER BY r.created_at ASC`,
        [orgId, to],
      );
      const previewRules: IncentivePreviewRule[] = rules.rows
        .filter((row) => isIncentiveMetric(row.metric))
        .map((row) => ({
          ruleId: row.rule_id,
          name: row.name,
          metric: row.metric as IncentiveMetric,
          version: row.version,
          tiers: mapTiers(row.tiers),
          capInr: row.cap_inr === null ? null : Number(row.cap_inr),
        }));

      const scope = this.scopeFor(auth);
      const members = await client.query<PreviewMemberRow>(
        `WITH members AS (
           SELECT m.user_id, u.full_name AS name, r.key AS role_key
           FROM organization_members m
           JOIN users u ON u.id = m.user_id
           LEFT JOIN roles r ON r.id = m.role_id
           WHERE m.organization_id = $1 AND m.status = 'active'
             AND ($3 = 'all'
                  OR m.user_id = $4
                  OR ($3 = 'team' AND m.team_id IN (
                       SELECT own.team_id FROM organization_members own
                       WHERE own.organization_id = $1 AND own.user_id = $4
                         AND own.status = 'active' AND own.team_id IS NOT NULL)))
         ),
         call_stats AS (
           SELECT c.agent_user_id AS user_id,
                  count(*)::int AS calls,
                  (count(*) FILTER (WHERE ${CONNECTED_OUTCOME_SQL}))::int AS connected_calls,
                  COALESCE(sum(c.duration_seconds), 0)::int AS talk_time_seconds
           FROM calls c
           WHERE c.organization_id = $1
             AND (c.started_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date
           GROUP BY c.agent_user_id
         ),
         won_stats AS (
           SELECT l.owner_user_id AS user_id, count(*)::int AS won_leads
           FROM leads l
           WHERE l.organization_id = $1 AND l.status = 'won' AND l.won_at IS NOT NULL
             AND (l.won_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date
             AND l.owner_user_id IS NOT NULL
           GROUP BY l.owner_user_id
         )
         SELECT m.user_id, m.name, m.role_key,
                COALESCE(cs.calls, 0) AS calls,
                COALESCE(cs.connected_calls, 0) AS connected_calls,
                COALESCE(cs.talk_time_seconds, 0) AS talk_time_seconds,
                COALESCE(ws.won_leads, 0) AS won_leads
         FROM members m
         LEFT JOIN call_stats cs ON cs.user_id = m.user_id
         LEFT JOIN won_stats ws ON ws.user_id = m.user_id
         ORDER BY m.name ASC`,
        [orgId, timezone, scope, auth.userId, from, to],
      );

      const memberRows: IncentiveMemberPreview[] = members.rows.map((row) => {
        const lines: IncentiveLine[] = [];
        for (const rule of previewRules) {
          const units = unitsFor(rule.metric, row);
          if (units <= 0) continue;
          const computation = computeIncentive(rule.tiers, rule.capInr, units);
          lines.push({
            ruleId: rule.ruleId,
            ruleName: rule.name,
            metric: rule.metric,
            version: rule.version,
            units: computation.units,
            rawAmountInr: computation.rawAmountInr,
            amountInr: computation.amountInr,
            capApplied: computation.capApplied,
          });
        }
        return {
          userId: row.user_id,
          name: row.name,
          roleKey: row.role_key,
          calls: row.calls,
          connectedCalls: row.connected_calls,
          talkMinutes: Math.floor(row.talk_time_seconds / 60),
          wonLeads: row.won_leads,
          lines,
          totalInr: roundInr(lines.reduce((total, line) => total + line.amountInr, 0)),
        };
      });

      return {
        from,
        to,
        timezone,
        rules: previewRules,
        members: memberRows,
        totalInr: roundInr(memberRows.reduce((total, member) => total + member.totalInr, 0)),
      };
    });
  }

  private scopeFor(auth: AuthContext): 'all' | 'team' | 'self' {
    if (auth.permissions.includes(PERMISSIONS.LEADS_VIEW_ALL)) return 'all';
    if (auth.permissions.includes(PERMISSIONS.LEADS_VIEW_TEAM)) return 'team';
    return 'self';
  }

  private async insertVersion(
    client: PoolClient,
    orgId: string,
    ruleId: string,
    userId: string,
    version: number,
    input: { tiers: IncentiveTier[]; capInr?: number | null; effectiveFrom: string },
  ): Promise<void> {
    await client.query(
      `INSERT INTO incentive_rule_versions
         (organization_id, rule_id, version, tiers, cap_inr, effective_from, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::date, $7)`,
      [
        orgId,
        ruleId,
        version,
        JSON.stringify(input.tiers),
        input.capInr ?? null,
        input.effectiveFrom,
        userId,
      ],
    );
  }

  private async loadRule(
    client: PoolClient,
    orgId: string,
    ruleId: string,
  ): Promise<IncentiveRuleRow> {
    const result = await client.query<RuleDbRow>(
      `${RULES_SELECT} WHERE r.organization_id = $1 AND r.id = $2`,
      [orgId, ruleId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Incentive rule not found');
    return mapRule(row);
  }

  private async loadDetail(
    client: PoolClient,
    orgId: string,
    ruleId: string,
  ): Promise<IncentiveRuleDetail> {
    const rule = await this.loadRule(client, orgId, ruleId);
    const versions = await client.query<VersionDbRow>(
      `SELECT x.version, x.tiers, x.cap_inr,
              to_char(x.effective_from, 'YYYY-MM-DD') AS effective_from,
              u.full_name AS created_by_name, x.created_at
       FROM incentive_rule_versions x
       LEFT JOIN users u ON u.id = x.created_by
       WHERE x.organization_id = $1 AND x.rule_id = $2
       ORDER BY x.version DESC`,
      [orgId, ruleId],
    );
    return { ...rule, versions: versions.rows.map(mapVersion) };
  }
}
