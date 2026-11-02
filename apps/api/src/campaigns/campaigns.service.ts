// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type {
  CampaignActionInput,
  CampaignAgentRow,
  CampaignDetail,
  CampaignLeadRow,
  CampaignMetrics,
  CampaignRow,
  CreateCampaignInput,
  LeadOutcome,
  LeadPriority,
  LeadSourceKey,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { requireOrg } from '../leads/lead-access';

interface CampaignDbRow {
  id: string;
  name: string;
  status: CampaignRow['status'];
  assignment_mode: CampaignRow['assignmentMode'];
  stage_id: string | null;
  stage_name: string | null;
  source: LeadSourceKey | null;
  priority: LeadPriority | null;
  max_leads: number;
  started_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
  created_by_name: string | null;
}

interface AgentDbRow {
  campaign_id: string;
  user_id: string;
  full_name: string;
}

interface MetricDbRow {
  campaign_id: string;
  assigned: number;
  called: number;
  connected: number;
}

interface CampaignLeadDbRow {
  lead_id: string;
  name: string;
  phone_e164: string;
  stage_name: string;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  assigned_at: Date;
  last_call_outcome: LeadOutcome | null;
  last_call_at: Date | null;
}

interface CandidateRow {
  id: string;
  owner_user_id: string | null;
}

interface AgentTarget {
  userId: string;
  teamId: string | null;
}

const CAMPAIGN_COLUMNS = `
  c.id, c.name, c.status, c.assignment_mode, c.stage_id, s.name AS stage_name,
  c.source, c.priority, c.max_leads, c.started_at, c.completed_at, c.created_at,
  cu.full_name AS created_by_name`;

const CAMPAIGN_FROM = `
  FROM dialler_campaigns c
  LEFT JOIN pipeline_stages s ON s.id = c.stage_id AND s.organization_id = c.organization_id
  LEFT JOIN users cu ON cu.id = c.created_by`;

const CONNECTED_OUTCOMES: readonly LeadOutcome[] = ['connected', 'interested', 'callback'];

function emptyMetrics(): CampaignMetrics {
  return { assigned: 0, called: 0, connected: 0, remaining: 0 };
}

function metricsOf(assigned: number, called: number, connected: number): CampaignMetrics {
  return { assigned, called, connected, remaining: Math.max(0, assigned - called) };
}

@Injectable()
export class CampaignsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<CampaignRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) =>
      this.readCampaigns(client, orgId),
    );
  }

  async getDetail(auth: AuthContext, campaignId: string): Promise<CampaignDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) =>
      this.readDetail(client, orgId, campaignId),
    );
  }

  async create(
    auth: AuthContext,
    input: CreateCampaignInput,
    req?: AuthedRequest,
  ): Promise<CampaignDetail> {
    const orgId = requireOrg(auth);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const agents = await client.query<{ user_id: string; team_id: string | null }>(
        `SELECT m.user_id, m.team_id
         FROM organization_members m
         WHERE m.organization_id = $1 AND m.status = 'active'
           AND m.user_id = ANY($2::uuid[])`,
        [orgId, input.agentIds],
      );
      if (agents.rowCount !== input.agentIds.length) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose active teammates for this campaign', {
          agentIds: ['Every chosen agent must be an active member of this workspace'],
        });
      }

      if (input.stageId) {
        const stage = await client.query(
          'SELECT 1 FROM pipeline_stages WHERE organization_id = $1 AND id = $2',
          [orgId, input.stageId],
        );
        if (stage.rowCount === 0) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Choose a stage from this workspace', {
            stageId: ['Choose a stage from this workspace'],
          });
        }
      }

      const created = await client.query<{ id: string }>(
        `INSERT INTO dialler_campaigns (
           organization_id, name, assignment_mode, stage_id, source, priority, max_leads, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id`,
        [
          orgId,
          input.name,
          input.assignmentMode,
          input.stageId ?? null,
          input.source ?? null,
          input.priority ?? null,
          input.maxLeads,
          auth.userId,
        ],
      );
      const campaignId = created.rows[0]?.id;
      if (!campaignId) throw new AppError(500, 'INTERNAL', 'The campaign could not be created');

      for (const [position, agentId] of input.agentIds.entries()) {
        await client.query(
          `INSERT INTO campaign_agents (campaign_id, organization_id, user_id, position)
           VALUES ($1,$2,$3,$4)`,
          [campaignId, orgId, agentId, position],
        );
      }

      await this.audit.record(client, orgId, {
        action: 'campaign.created',
        entityType: 'campaign',
        entityId: campaignId,
        summary: `Campaign created for ${input.agentIds.length} agent(s)`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        metadata: {
          maxLeads: input.maxLeads,
          assignmentMode: input.assignmentMode,
        },
        ...auditRequestMeta(req),
      });

      return this.readDetail(client, orgId, campaignId);
    });
  }

  async act(
    auth: AuthContext,
    campaignId: string,
    input: CampaignActionInput,
    req?: AuthedRequest,
  ): Promise<CampaignDetail> {
    const orgId = requireOrg(auth);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const campaign = await client.query<{
        id: string;
        status: CampaignRow['status'];
        assignment_mode: CampaignRow['assignmentMode'];
        stage_id: string | null;
        source: LeadSourceKey | null;
        priority: LeadPriority | null;
        max_leads: number;
        name: string;
      }>(
        `SELECT id, status, assignment_mode, stage_id, source, priority, max_leads, name
         FROM dialler_campaigns WHERE organization_id = $1 AND id = $2`,
        [orgId, campaignId],
      );
      const row = campaign.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Campaign not found');

      if (input.action === 'start') {
        const assigned = await this.start(client, orgId, auth, row);
        await this.audit.record(client, orgId, {
          action: 'campaign.started',
          entityType: 'campaign',
          entityId: campaignId,
          summary: `Campaign started with ${assigned} lead(s)`,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          metadata: { assigned },
          ...auditRequestMeta(req),
        });
        return this.readDetail(client, orgId, campaignId);
      }

      const transition =
        input.action === 'pause'
          ? { from: ['running'] as const, to: 'paused' as const, label: 'paused' }
          : input.action === 'resume'
            ? { from: ['paused'] as const, to: 'running' as const, label: 'resumed' }
            : {
                from: ['draft', 'running', 'paused'] as const,
                to: 'completed' as const,
                label: 'completed',
              };

      const updated = await client.query(
        `UPDATE dialler_campaigns
         SET status = $1,
             completed_at = CASE WHEN $1 = 'completed' THEN now() ELSE completed_at END
         WHERE organization_id = $2 AND id = $3 AND status = ANY($4::text[])
         RETURNING id`,
        [transition.to, orgId, campaignId, [...transition.from]],
      );
      if (updated.rowCount === 0) {
        throw new AppError(
          409,
          'INVALID_STATE',
          `This campaign cannot be ${transition.label} from ${row.status}`,
        );
      }

      await this.audit.record(client, orgId, {
        action: `campaign.${transition.label}`,
        entityType: 'campaign',
        entityId: campaignId,
        summary: `Campaign ${transition.label}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return this.readDetail(client, orgId, campaignId);
    });
  }

  // --------------------------------------------------------------- start

  private async start(
    client: PoolClient,
    orgId: string,
    auth: AuthContext,
    campaign: {
      id: string;
      status: CampaignRow['status'];
      assignment_mode: CampaignRow['assignmentMode'];
      stage_id: string | null;
      source: LeadSourceKey | null;
      priority: LeadPriority | null;
      max_leads: number;
      name: string;
    },
  ): Promise<number> {
    if (campaign.status !== 'draft') {
      throw new AppError(409, 'INVALID_STATE', 'Only a draft campaign can be started');
    }

    const agents = await client.query<{ user_id: string; team_id: string | null }>(
      `SELECT m.user_id, m.team_id
       FROM campaign_agents ca
       JOIN organization_members m
         ON m.organization_id = ca.organization_id AND m.user_id = ca.user_id AND m.status = 'active'
       WHERE ca.organization_id = $1 AND ca.campaign_id = $2
       ORDER BY ca.position`,
      [orgId, campaign.id],
    );
    if (agents.rowCount === 0) {
      throw new AppError(
        422,
        'VALIDATION_FAILED',
        'Every agent on this campaign has left or is suspended. Choose active agents first.',
      );
    }

    const conditions = ['l.organization_id = $1', "l.status = 'open'"];
    const params: unknown[] = [orgId];
    if (campaign.stage_id) {
      params.push(campaign.stage_id);
      conditions.push(`l.stage_id = $${params.length}`);
    }
    if (campaign.source) {
      params.push(campaign.source);
      conditions.push(`l.source = $${params.length}`);
    }
    if (campaign.priority) {
      params.push(campaign.priority);
      conditions.push(`l.priority = $${params.length}`);
    }
    params.push(campaign.max_leads);
    const candidates = await client.query<CandidateRow>(
      `SELECT l.id, l.owner_user_id
       FROM leads l
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE l.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                l.created_at
       LIMIT $${params.length}`,
      params,
    );
    if (candidates.rowCount === 0) {
      throw new AppError(
        422,
        'NO_MATCHING_LEADS',
        'No open leads match this campaign. Adjust the filters or add leads first.',
      );
    }

    const targets = agents.rows.map((agent) => ({
      userId: agent.user_id,
      teamId: agent.team_id,
    }));

    // In keep_owner mode an existing owner stays put; only owners who are still
    // active members count, otherwise the lead would stay invisible to everyone.
    const activeOwners = new Set<string>();
    if (campaign.assignment_mode === 'keep_owner') {
      const ownerIds = [
        ...new Set(
          candidates.rows
            .map((candidate) => candidate.owner_user_id)
            .filter((ownerId): ownerId is string => ownerId !== null),
        ),
      ];
      if (ownerIds.length > 0) {
        const owners = await client.query<{ user_id: string }>(
          `SELECT user_id FROM organization_members
           WHERE organization_id = $1 AND status = 'active' AND user_id = ANY($2::uuid[])`,
          [orgId, ownerIds],
        );
        for (const owner of owners.rows) activeOwners.add(owner.user_id);
      }
    }

    const assignments: Array<{ leadId: string; target: AgentTarget; keep: boolean }> = [];
    let roundRobin = 0;
    for (const candidate of candidates.rows) {
      if (
        campaign.assignment_mode === 'keep_owner' &&
        candidate.owner_user_id &&
        activeOwners.has(candidate.owner_user_id)
      ) {
        assignments.push({
          leadId: candidate.id,
          target: {
            userId: candidate.owner_user_id,
            teamId: null,
          },
          keep: true,
        });
        continue;
      }
      const target = targets[roundRobin % targets.length];
      if (!target) break;
      roundRobin += 1;
      assignments.push({ leadId: candidate.id, target, keep: false });
    }

    // A kept owner keeps their team too; only the new assignments rewrite both
    // owner and team. The `keep` flag decides, because an agent may have no team.
    const reassigned = assignments.filter((item) => !item.keep);
    const kept = assignments.filter((item) => item.keep);
    if (reassigned.length > 0) {
      await client.query(
        `UPDATE leads l
         SET owner_user_id = x.user_id, team_id = x.team_id,
             next_follow_up_at = COALESCE(l.next_follow_up_at, now())
         FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS x(lead_id, user_id, team_id)
         WHERE l.organization_id = $4 AND l.id = x.lead_id AND l.status = 'open'`,
        [
          reassigned.map((item) => item.leadId),
          reassigned.map((item) => item.target.userId),
          reassigned.map((item) => item.target.teamId as string),
          orgId,
        ],
      );
    }
    if (kept.length > 0) {
      await client.query(
        `UPDATE leads l
         SET next_follow_up_at = COALESCE(l.next_follow_up_at, now())
         FROM unnest($1::uuid[]) AS x(lead_id)
         WHERE l.organization_id = $2 AND l.id = x.lead_id AND l.status = 'open'`,
        [kept.map((item) => item.leadId), orgId],
      );
    }

    await client.query(
      `INSERT INTO campaign_leads (campaign_id, organization_id, lead_id, assigned_user_id)
       SELECT $1, $2, x.lead_id, x.user_id
       FROM unnest($3::uuid[], $4::uuid[]) AS x(lead_id, user_id)
       ON CONFLICT (campaign_id, lead_id) DO NOTHING`,
      [
        campaign.id,
        orgId,
        assignments.map((item) => item.leadId),
        assignments.map((item) => item.target.userId),
      ],
    );

    await client.query(
      `INSERT INTO lead_activities (organization_id, lead_id, actor_user_id, kind, summary)
       SELECT $1, cl.lead_id, $2, 'assignment', $3
       FROM campaign_leads cl
       WHERE cl.organization_id = $1 AND cl.campaign_id = $4`,
      [orgId, auth.userId, `Assigned by campaign: ${campaign.name}`.slice(0, 1000), campaign.id],
    );

    const moved = await client.query(
      `UPDATE dialler_campaigns
       SET status = 'running', started_at = now()
       WHERE organization_id = $1 AND id = $2 AND status = 'draft'`,
      [orgId, campaign.id],
    );
    if (moved.rowCount === 0) {
      throw new AppError(409, 'INVALID_STATE', 'This campaign was started by someone else');
    }

    return assignments.length;
  }

  // ---------------------------------------------------------------- reads

  private async readCampaigns(client: PoolClient, orgId: string): Promise<CampaignRow[]> {
    const campaigns = await client.query<CampaignDbRow>(
      `SELECT ${CAMPAIGN_COLUMNS} ${CAMPAIGN_FROM}
       WHERE c.organization_id = $1
       ORDER BY c.created_at DESC, c.id DESC`,
      [orgId],
    );
    const agents = await client.query<AgentDbRow>(
      `SELECT ca.campaign_id, ca.user_id, u.full_name
       FROM campaign_agents ca
       JOIN users u ON u.id = ca.user_id
       WHERE ca.organization_id = $1
       ORDER BY ca.position`,
      [orgId],
    );
    const metrics = await client.query<MetricDbRow>(
      `SELECT cl.campaign_id,
              count(*)::int AS assigned,
              count(latest.id)::int AS called,
              count(*) FILTER (WHERE latest.outcome = ANY($2::text[]))::int AS connected
       FROM campaign_leads cl
       LEFT JOIN LATERAL (
         SELECT call.id, call.outcome
         FROM calls call
         WHERE call.organization_id = cl.organization_id
           AND call.lead_id = cl.lead_id
           AND call.agent_user_id = cl.assigned_user_id
           AND call.started_at >= cl.assigned_at
         ORDER BY call.started_at DESC
         LIMIT 1
       ) latest ON true
       WHERE cl.organization_id = $1
       GROUP BY cl.campaign_id`,
      [orgId, CONNECTED_OUTCOMES],
    );

    return campaigns.rows.map((row) =>
      this.mapCampaign(
        row,
        agents.rows.filter((agent) => agent.campaign_id === row.id),
        metrics.rows.find((metric) => metric.campaign_id === row.id),
      ),
    );
  }

  private async readDetail(
    client: PoolClient,
    orgId: string,
    campaignId: string,
  ): Promise<CampaignDetail> {
    const campaign = await client.query<CampaignDbRow>(
      `SELECT ${CAMPAIGN_COLUMNS} ${CAMPAIGN_FROM}
       WHERE c.organization_id = $1 AND c.id = $2`,
      [orgId, campaignId],
    );
    const row = campaign.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Campaign not found');

    const agents = await client.query<AgentDbRow>(
      `SELECT ca.campaign_id, ca.user_id, u.full_name
       FROM campaign_agents ca
       JOIN users u ON u.id = ca.user_id
       WHERE ca.organization_id = $1 AND ca.campaign_id = $2
       ORDER BY ca.position`,
      [orgId, campaignId],
    );
    const metrics = await client.query<MetricDbRow>(
      `SELECT cl.campaign_id,
              count(*)::int AS assigned,
              count(latest.id)::int AS called,
              count(*) FILTER (WHERE latest.outcome = ANY($3::text[]))::int AS connected
       FROM campaign_leads cl
       LEFT JOIN LATERAL (
         SELECT call.id, call.outcome
         FROM calls call
         WHERE call.organization_id = cl.organization_id
           AND call.lead_id = cl.lead_id
           AND call.agent_user_id = cl.assigned_user_id
           AND call.started_at >= cl.assigned_at
         ORDER BY call.started_at DESC
         LIMIT 1
       ) latest ON true
       WHERE cl.organization_id = $1 AND cl.campaign_id = $2
       GROUP BY cl.campaign_id`,
      [orgId, campaignId, CONNECTED_OUTCOMES],
    );

    const leads = await client.query<CampaignLeadDbRow>(
      `SELECT cl.lead_id, l.name, l.phone_e164, s.name AS stage_name,
              cl.assigned_user_id, u.full_name AS assigned_user_name, cl.assigned_at,
              latest.outcome AS last_call_outcome, latest.started_at AS last_call_at
       FROM campaign_leads cl
       JOIN leads l ON l.id = cl.lead_id AND l.organization_id = cl.organization_id
       JOIN pipeline_stages s ON s.id = l.stage_id
       LEFT JOIN users u ON u.id = cl.assigned_user_id
       LEFT JOIN LATERAL (
         SELECT call.outcome, call.started_at
         FROM calls call
         WHERE call.organization_id = cl.organization_id
           AND call.lead_id = cl.lead_id
           AND call.agent_user_id = cl.assigned_user_id
           AND call.started_at >= cl.assigned_at
         ORDER BY call.started_at DESC
         LIMIT 1
       ) latest ON true
       WHERE cl.organization_id = $1 AND cl.campaign_id = $2
       ORDER BY cl.assigned_at DESC, l.name
       LIMIT 200`,
      [orgId, campaignId],
    );

    return {
      ...this.mapCampaign(row, agents.rows, metrics.rows[0]),
      leads: leads.rows.map((lead) => this.mapLead(lead)),
    };
  }

  private mapCampaign(
    row: CampaignDbRow,
    agents: AgentDbRow[],
    metrics: MetricDbRow | undefined,
  ): CampaignRow {
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      assignmentMode: row.assignment_mode,
      stageId: row.stage_id,
      stageName: row.stage_name,
      source: row.source,
      priority: row.priority,
      maxLeads: row.max_leads,
      agents: agents.map((agent): CampaignAgentRow => ({
        userId: agent.user_id,
        fullName: agent.full_name,
      })),
      metrics: metrics
        ? metricsOf(metrics.assigned, metrics.called, metrics.connected)
        : emptyMetrics(),
      createdByName: row.created_by_name,
      createdAt: row.created_at.toISOString(),
      startedAt: row.started_at?.toISOString() ?? null,
      completedAt: row.completed_at?.toISOString() ?? null,
    };
  }

  private mapLead(row: CampaignLeadDbRow): CampaignLeadRow {
    return {
      leadId: row.lead_id,
      name: row.name,
      phoneE164: row.phone_e164,
      stageName: row.stage_name,
      assignedUserId: row.assigned_user_id,
      assignedUserName: row.assigned_user_name,
      assignedAt: row.assigned_at.toISOString(),
      lastCallOutcome: row.last_call_outcome,
      lastCallAt: row.last_call_at?.toISOString() ?? null,
    };
  }
}
