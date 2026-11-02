// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  PERMISSIONS,
  isSystemRole,
  type LeadOutcome,
  type LeadPriority,
  type LeadSourceKey,
  type MyDayDashboard,
  type MyDayQueueItem,
  type MyDayTaskItem,
  type OperationsDashboard,
  type OperationsDailyPoint,
  type OperationsFunnelRow,
  type OperationsQuery,
  type OperationsSourceRow,
  type StageCategory,
  type SystemRole,
  type TeamDashboard,
  type TeamMemberMetrics,
} from '@vaani/shared';
import type { AuthContext } from '../common/auth.types';
import { requireOrg } from '../leads/lead-access';
import { DbService } from '../db/db.service';

/**
 * Outcomes that mean a human actually picked up. Anything else is a failed
 * attempt, so it counts toward the call total but not the connect rate.
 */
const CONNECTED_OUTCOME_SQL =
  "c.outcome IN ('connected', 'interested', 'not_interested', 'callback')";

const QUEUE_LIMIT = 50;
const OPS_DEFAULT_DAYS = 30;

interface QueueRow {
  lead_id: string;
  name: string;
  phone_e164: string;
  stage_name: string;
  priority: LeadPriority;
  next_follow_up_at: Date;
  local_date: string;
  last_outcome: LeadOutcome | null;
}

interface TaskRow {
  id: string;
  lead_id: string | null;
  lead_name: string | null;
  title: string;
  due_at: Date;
  priority: LeadPriority;
  local_date: string;
}

interface MemberRow {
  user_id: string;
  name: string;
  role_key: string | null;
  open_leads: number;
  overdue_follow_ups: number;
  due_today_follow_ups: number;
  calls: number;
  connected: number;
  talk_time_seconds: number;
}

function connectRate(calls: number, connected: number): number {
  return calls > 0 ? Math.round((connected / calls) * 1000) / 1000 : 0;
}

function dateDiffDays(later: string, earlier: string): number {
  return Math.round(
    (Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86_400_000,
  );
}

/** Every calendar day from `from` to `to`, inclusive. Both are YYYY-MM-DD. */
function enumerateDays(from: string, to: string): string[] {
  const days: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= end; at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

function mapMember(row: MemberRow): TeamMemberMetrics {
  return {
    userId: row.user_id,
    name: row.name,
    roleKey: row.role_key && isSystemRole(row.role_key) ? (row.role_key as SystemRole) : null,
    openLeads: row.open_leads,
    overdueFollowUps: row.overdue_follow_ups,
    dueTodayFollowUps: row.due_today_follow_ups,
    calls: row.calls,
    connected: row.connected,
    connectRate: connectRate(row.calls, row.connected),
    talkTimeSeconds: row.talk_time_seconds,
  };
}

@Injectable()
export class DashboardsService {
  constructor(private readonly db: DbService) {}

  async myDay(auth: AuthContext): Promise<MyDayDashboard> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const timezone = await this.orgTimezone(client, orgId);
      const todayRow = await client.query<{ today: string }>(
        "SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today",
        [timezone],
      );
      const today = todayRow.rows[0]?.today ?? '';

      const queueRows = await client.query<QueueRow>(
        `SELECT l.id AS lead_id, l.name, l.phone_e164, s.name AS stage_name,
                l.priority, l.next_follow_up_at,
                to_char(l.next_follow_up_at AT TIME ZONE $3, 'YYYY-MM-DD') AS local_date,
                l.last_outcome
         FROM leads l
         JOIN pipeline_stages s ON s.id = l.stage_id AND s.organization_id = l.organization_id
         WHERE l.organization_id = $1 AND l.owner_user_id = $2
           AND l.status = 'open' AND l.next_follow_up_at IS NOT NULL
         ORDER BY l.next_follow_up_at ASC
         LIMIT ${QUEUE_LIMIT}`,
        [orgId, auth.userId, timezone],
      );

      const counts = await client.query<{ due_today: number; overdue: number; upcoming: number }>(
        `SELECT
           (count(*) FILTER (WHERE local_date = $3::date))::int AS due_today,
           (count(*) FILTER (WHERE local_date < $3::date))::int AS overdue,
           (count(*) FILTER (WHERE local_date > $3::date))::int AS upcoming
         FROM (
           SELECT (l.next_follow_up_at AT TIME ZONE $2)::date AS local_date
           FROM leads l
           WHERE l.organization_id = $1 AND l.owner_user_id = $4
             AND l.status = 'open' AND l.next_follow_up_at IS NOT NULL
         ) due`,
        [orgId, timezone, today, auth.userId],
      );

      const totals = await client.query<{ calls: number; connected: number; talk: number }>(
        `SELECT
           count(*)::int AS calls,
           (count(*) FILTER (WHERE ${CONNECTED_OUTCOME_SQL}))::int AS connected,
           COALESCE(sum(c.duration_seconds), 0)::int AS talk
         FROM calls c
         WHERE c.organization_id = $1 AND c.agent_user_id = $2
           AND (c.started_at AT TIME ZONE $3)::date = $4::date`,
        [orgId, auth.userId, timezone, today],
      );

      const sync = await client.query<{ at: Date | null }>(
        `SELECT max(created_at) AS at FROM audit_logs
         WHERE organization_id = $1 AND actor_user_id = $2 AND action = 'call.sync_run'`,
        [orgId, auth.userId],
      );

      const taskRows = await client.query<TaskRow>(
        `SELECT t.id, t.lead_id, l.name AS lead_name, t.title, t.due_at, t.priority,
                to_char(t.due_at AT TIME ZONE $3, 'YYYY-MM-DD') AS local_date
         FROM tasks t
         LEFT JOIN leads l ON l.organization_id = t.organization_id AND l.id = t.lead_id
         WHERE t.organization_id = $1 AND t.assigned_user_id = $2 AND t.status = 'open'
         ORDER BY t.due_at ASC
         LIMIT ${QUEUE_LIMIT}`,
        [orgId, auth.userId, timezone],
      );

      const taskCounts = await client.query<{
        due_today: number;
        overdue: number;
        upcoming: number;
      }>(
        `SELECT
           (count(*) FILTER (WHERE local_date = $3::date))::int AS due_today,
           (count(*) FILTER (WHERE local_date < $3::date))::int AS overdue,
           (count(*) FILTER (WHERE local_date > $3::date))::int AS upcoming
         FROM (
           SELECT (t.due_at AT TIME ZONE $2)::date AS local_date
           FROM tasks t
           WHERE t.organization_id = $1 AND t.assigned_user_id = $4 AND t.status = 'open'
         ) due`,
        [orgId, timezone, today, auth.userId],
      );

      const queue: MyDayQueueItem[] = queueRows.rows.map((row) => {
        const bucket: MyDayQueueItem['bucket'] =
          row.local_date < today ? 'overdue' : row.local_date === today ? 'due_today' : 'upcoming';
        return {
          leadId: row.lead_id,
          name: row.name,
          phoneE164: row.phone_e164,
          stageName: row.stage_name,
          priority: row.priority,
          nextFollowUpAt: row.next_follow_up_at.toISOString(),
          bucket,
          daysOverdue: bucket === 'overdue' ? dateDiffDays(today, row.local_date) : 0,
          lastOutcome: row.last_outcome,
        };
      });

      const tasks: MyDayTaskItem[] = taskRows.rows.map((row) => {
        const bucket: MyDayTaskItem['bucket'] =
          row.local_date < today ? 'overdue' : row.local_date === today ? 'due_today' : 'upcoming';
        return {
          id: row.id,
          leadId: row.lead_id,
          leadName: row.lead_name,
          title: row.title,
          dueAt: row.due_at.toISOString(),
          priority: row.priority,
          bucket,
          daysOverdue: bucket === 'overdue' ? dateDiffDays(today, row.local_date) : 0,
        };
      });

      const counted = counts.rows[0] ?? { due_today: 0, overdue: 0, upcoming: 0 };
      const countedTasks = taskCounts.rows[0] ?? { due_today: 0, overdue: 0, upcoming: 0 };
      const callTotals = totals.rows[0] ?? { calls: 0, connected: 0, talk: 0 };

      return {
        date: today,
        timezone,
        queue,
        followUps: {
          dueToday: counted.due_today,
          overdue: counted.overdue,
          upcoming: counted.upcoming,
        },
        tasks,
        taskCounts: {
          dueToday: countedTasks.due_today,
          overdue: countedTasks.overdue,
          upcoming: countedTasks.upcoming,
        },
        today: {
          calls: callTotals.calls,
          connected: callTotals.connected,
          connectRate: connectRate(callTotals.calls, callTotals.connected),
          talkTimeSeconds: callTotals.talk,
        },
        lastCallSyncAt: sync.rows[0]?.at?.toISOString() ?? null,
      };
    });
  }

  async team(auth: AuthContext): Promise<TeamDashboard> {
    const orgId = requireOrg(auth);
    const scopeAll = auth.permissions.includes(PERMISSIONS.CALLS_VIEW_ALL);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const timezone = await this.orgTimezone(client, orgId);
      const todayRow = await client.query<{ today: string }>(
        "SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today",
        [timezone],
      );
      const today = todayRow.rows[0]?.today ?? '';

      const members = await this.memberMetrics(
        client,
        orgId,
        timezone,
        scopeAll,
        auth.userId,
        null,
        null,
      );
      const unassigned = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM leads l
         WHERE l.organization_id = $1 AND l.status = 'open' AND l.owner_user_id IS NULL
           AND ($2::boolean OR l.team_id IN (
             SELECT own.team_id FROM organization_members own
             WHERE own.organization_id = $1 AND own.user_id = $3
               AND own.status = 'active' AND own.team_id IS NOT NULL
           ))`,
        [orgId, scopeAll, auth.userId],
      );

      const totals = members.reduce(
        (acc, member) => ({
          calls: acc.calls + member.calls,
          connected: acc.connected + member.connected,
          talkTimeSeconds: acc.talkTimeSeconds + member.talkTimeSeconds,
          overdueFollowUps: acc.overdueFollowUps + member.overdueFollowUps,
        }),
        { calls: 0, connected: 0, talkTimeSeconds: 0, overdueFollowUps: 0 },
      );
      const unassignedOpen = unassigned.rows[0]?.count ?? 0;
      const openCounts = members.map((member) => member.openLeads);
      const lightestOpen = openCounts.length ? Math.min(...openCounts) : 0;
      const heaviestOpen = openCounts.length ? Math.max(...openCounts) : 0;

      return {
        date: today,
        timezone,
        members,
        totals: {
          ...totals,
          connectRate: connectRate(totals.calls, totals.connected),
          unassignedOpen,
        },
        distribution: {
          unassignedOpen,
          lightestOpen,
          heaviestOpen,
          spread: heaviestOpen - lightestOpen,
        },
      };
    });
  }

  async operations(auth: AuthContext, query: OperationsQuery): Promise<OperationsDashboard> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const timezone = await this.orgTimezone(client, orgId);
      const range = await client.query<{ from_day: string; to_day: string }>(
        `SELECT
           COALESCE($1::date, (now() AT TIME ZONE $2)::date - ${OPS_DEFAULT_DAYS - 1})::text AS from_day,
           COALESCE($3::date, (now() AT TIME ZONE $2)::date)::text AS to_day`,
        [query.from ?? null, timezone, query.to ?? null],
      );
      const from = range.rows[0]?.from_day ?? '';
      const to = range.rows[0]?.to_day ?? '';

      const callParams: unknown[] = [orgId, timezone, from, to];
      const callFilters: string[] = [];
      if (query.agentUserId) {
        callParams.push(query.agentUserId);
        callFilters.push(` AND c.agent_user_id = $${callParams.length}`);
      }
      if (query.teamId) {
        callParams.push(query.teamId);
        callFilters.push(` AND c.agent_user_id IN (
          SELECT m.user_id FROM organization_members m
          WHERE m.organization_id = $1 AND m.team_id = $${callParams.length} AND m.status = 'active'
        )`);
      }

      const calls = await client.query<{ calls: number; connected: number; talk: number }>(
        `SELECT
           count(*)::int AS calls,
           (count(*) FILTER (WHERE ${CONNECTED_OUTCOME_SQL}))::int AS connected,
           COALESCE(sum(c.duration_seconds), 0)::int AS talk
         FROM calls c
         WHERE c.organization_id = $1
           AND (c.started_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
           ${callFilters.join('')}`,
        callParams,
      );

      const leadParams: unknown[] = [orgId, timezone, from, to];
      const leadFilters: string[] = [];
      if (query.agentUserId) {
        leadParams.push(query.agentUserId);
        leadFilters.push(` AND l.owner_user_id = $${leadParams.length}`);
      }
      if (query.teamId) {
        leadParams.push(query.teamId);
        leadFilters.push(` AND l.team_id = $${leadParams.length}`);
      }
      if (query.source) {
        leadParams.push(query.source);
        leadFilters.push(` AND l.source = $${leadParams.length}`);
      }
      const leadFilterSql = leadFilters.join('');

      const leads = await client.query<{
        leads_created: number;
        won_leads: number;
        overdue: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM leads l
            WHERE l.organization_id = $1
              AND (l.created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
              ${leadFilterSql}) AS leads_created,
           (SELECT count(*)::int FROM leads l
            WHERE l.organization_id = $1 AND l.status = 'won'
              AND (l.updated_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
              ${leadFilterSql}) AS won_leads,
           (SELECT count(*)::int FROM leads l
            WHERE l.organization_id = $1 AND l.status = 'open'
              AND l.next_follow_up_at IS NOT NULL
              AND (l.next_follow_up_at AT TIME ZONE $2)::date < (now() AT TIME ZONE $2)::date
              ${leadFilterSql}) AS overdue`,
        leadParams,
      );

      const funnel = await client.query<{
        stage_id: string;
        stage_name: string;
        category: StageCategory;
        count: number;
        value_paise: string;
      }>(
        `SELECT s.id AS stage_id, s.name AS stage_name, s.category,
                count(l.id)::int AS count,
                COALESCE(sum(l.value_paise), 0)::text AS value_paise
         FROM pipeline_stages s
         LEFT JOIN leads l ON l.stage_id = s.id AND l.organization_id = s.organization_id
           AND l.status <> 'archived'
         WHERE s.organization_id = $1
         GROUP BY s.id, s.name, s.category, s.position
         ORDER BY s.position`,
        [orgId],
      );

      const sources = await client.query<{ source: LeadSourceKey; leads: number; won: number }>(
        `SELECT l.source,
                count(*)::int AS leads,
                (count(*) FILTER (WHERE l.status = 'won'))::int AS won
         FROM leads l
         WHERE l.organization_id = $1
           AND (l.created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
         GROUP BY l.source
         ORDER BY leads DESC, l.source ASC`,
        [orgId, timezone, from, to],
      );

      // Three small grouped queries rather than one join: the lead filters and
      // call filters use different parameter lists, and merging in JS keeps the
      // placeholder indexing obvious.
      const createdDaily = await client.query<{ day: string; total: number }>(
        `SELECT to_char((l.created_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                count(*)::int AS total
         FROM leads l
         WHERE l.organization_id = $1
           AND (l.created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
           ${leadFilterSql}
         GROUP BY 1`,
        leadParams,
      );

      const wonDaily = await client.query<{ day: string; total: number }>(
        `SELECT to_char((l.updated_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                count(*)::int AS total
         FROM leads l
         WHERE l.organization_id = $1 AND l.status = 'won'
           AND (l.updated_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
           ${leadFilterSql}
         GROUP BY 1`,
        leadParams,
      );

      const callDaily = await client.query<{
        day: string;
        calls: number;
        connected: number;
      }>(
        `SELECT to_char((c.started_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                count(*)::int AS calls,
                (count(*) FILTER (WHERE ${CONNECTED_OUTCOME_SQL}))::int AS connected
         FROM calls c
         WHERE c.organization_id = $1
           AND (c.started_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
           ${callFilters.join('')}
         GROUP BY 1`,
        callParams,
      );

      const createdByDay = new Map(createdDaily.rows.map((row) => [row.day, row.total]));
      const wonByDay = new Map(wonDaily.rows.map((row) => [row.day, row.total]));
      const callsByDay = new Map(callDaily.rows.map((row) => [row.day, row]));
      const daily: OperationsDailyPoint[] = enumerateDays(from, to).map((date) => ({
        date,
        leadsCreated: createdByDay.get(date) ?? 0,
        calls: callsByDay.get(date)?.calls ?? 0,
        connected: callsByDay.get(date)?.connected ?? 0,
        wonLeads: wonByDay.get(date) ?? 0,
      }));

      const agents = await this.memberMetrics(client, orgId, timezone, true, auth.userId, from, to);

      const callTotals = calls.rows[0] ?? { calls: 0, connected: 0, talk: 0 };
      const leadTotals = leads.rows[0] ?? { leads_created: 0, won_leads: 0, overdue: 0 };

      const funnelTotal = funnel.rows.reduce((sum, row) => sum + row.count, 0);
      const funnelRows: OperationsFunnelRow[] = funnel.rows.map((row) => ({
        stageId: row.stage_id,
        stageName: row.stage_name,
        category: row.category,
        count: row.count,
        valuePaise: Number(row.value_paise),
        share: funnelTotal > 0 ? Math.round((row.count / funnelTotal) * 1000) / 1000 : 0,
      }));
      const sourceRows: OperationsSourceRow[] = sources.rows.map((row) => ({
        source: row.source,
        leads: row.leads,
        won: row.won,
        conversionRate: row.leads > 0 ? Math.round((row.won / row.leads) * 1000) / 1000 : 0,
      }));

      return {
        from,
        to,
        timezone,
        kpis: {
          calls: callTotals.calls,
          connected: callTotals.connected,
          connectRate: connectRate(callTotals.calls, callTotals.connected),
          talkTimeSeconds: callTotals.talk,
          leadsCreated: leadTotals.leads_created,
          wonLeads: leadTotals.won_leads,
          conversionRate:
            leadTotals.leads_created > 0
              ? Math.round((leadTotals.won_leads / leadTotals.leads_created) * 1000) / 1000
              : 0,
          avgTalkSeconds:
            callTotals.connected > 0 ? Math.round(callTotals.talk / callTotals.connected) : 0,
          overdueFollowUps: leadTotals.overdue,
        },
        funnel: funnelRows,
        sources: sourceRows,
        daily,
        agents,
      };
    });
  }

  // ---------------------------------------------------------------- helpers

  private async orgTimezone(client: PoolClient, orgId: string): Promise<string> {
    const result = await client.query<{ timezone: string }>(
      'SELECT timezone FROM organizations WHERE id = $1',
      [orgId],
    );
    return result.rows[0]?.timezone ?? 'Asia/Kolkata';
  }

  private async memberMetrics(
    client: PoolClient,
    orgId: string,
    timezone: string,
    scopeAll: boolean,
    userId: string,
    from: string | null,
    to: string | null,
  ): Promise<TeamMemberMetrics[]> {
    const result = await client.query<MemberRow>(
      `WITH members AS (
         SELECT m.user_id, u.full_name AS name, r.key AS role_key
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN roles r ON r.id = m.role_id
         WHERE m.organization_id = $1 AND m.status = 'active'
           AND ($3::boolean
                OR m.user_id = $4
                OR m.team_id IN (
                  SELECT own.team_id FROM organization_members own
                  WHERE own.organization_id = $1 AND own.user_id = $4
                    AND own.status = 'active' AND own.team_id IS NOT NULL
                ))
       ),
       lead_stats AS (
         SELECT l.owner_user_id AS user_id,
                (count(*) FILTER (WHERE l.status = 'open'))::int AS open_leads,
                (count(*) FILTER (
                  WHERE l.status = 'open' AND l.next_follow_up_at IS NOT NULL
                    AND (l.next_follow_up_at AT TIME ZONE $2)::date < (now() AT TIME ZONE $2)::date
                ))::int AS overdue_follow_ups,
                (count(*) FILTER (
                  WHERE l.status = 'open' AND l.next_follow_up_at IS NOT NULL
                    AND (l.next_follow_up_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date
                ))::int AS due_today_follow_ups
         FROM leads l
         WHERE l.organization_id = $1 AND l.owner_user_id IS NOT NULL
         GROUP BY l.owner_user_id
       ),
       call_stats AS (
         SELECT c.agent_user_id AS user_id,
                count(*)::int AS calls,
                (count(*) FILTER (WHERE ${CONNECTED_OUTCOME_SQL}))::int AS connected,
                COALESCE(sum(c.duration_seconds), 0)::int AS talk_time_seconds
         FROM calls c
         WHERE c.organization_id = $1
           AND (c.started_at AT TIME ZONE $2)::date BETWEEN
             COALESCE($5::date, (now() AT TIME ZONE $2)::date)
             AND COALESCE($6::date, (now() AT TIME ZONE $2)::date)
         GROUP BY c.agent_user_id
       )
       SELECT m.user_id, m.name, m.role_key,
              COALESCE(ls.open_leads, 0) AS open_leads,
              COALESCE(ls.overdue_follow_ups, 0) AS overdue_follow_ups,
              COALESCE(ls.due_today_follow_ups, 0) AS due_today_follow_ups,
              COALESCE(cs.calls, 0) AS calls,
              COALESCE(cs.connected, 0) AS connected,
              COALESCE(cs.talk_time_seconds, 0) AS talk_time_seconds
       FROM members m
       LEFT JOIN lead_stats ls ON ls.user_id = m.user_id
       LEFT JOIN call_stats cs ON cs.user_id = m.user_id
       ORDER BY m.name ASC`,
      [orgId, timezone, scopeAll, userId, from, to],
    );
    return result.rows.map(mapMember);
  }
}
