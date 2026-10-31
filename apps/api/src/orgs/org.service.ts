// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_PIPELINE_STAGE_DEFS,
  ONBOARDING_STEP_COPY,
  ONBOARDING_STEPS,
  isSetupComplete,
  normalizeOnboardingProgress,
  onboardingDataSchemas,
  planByKey,
  type AuditLogRow,
  type BusinessType,
  type CreateOrganizationInput,
  type InvitationRow,
  type InviteMemberInput,
  type MemberRow,
  type OnboardingUpdateInput,
  type OrganizationDetail,
  type Paginated,
  type PlanSummary,
  type RetentionPolicyRow,
  type RetentionUpdateInput,
  type RoleOption,
  type SystemRole,
  type TeamSizeBand,
  type UpdateMemberRoleInput,
  type UpdateMemberStatusInput,
  type UpdateOrganizationInput,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { APP_CONFIG, type AppConfig } from '../config/config';

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  business_type: string;
  team_size: string;
  timezone: string;
  working_hours: unknown;
  onboarding_progress: unknown;
  created_at: Date;
}

interface MemberJoinRow {
  member_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role_key: string;
  team_name: string | null;
  status: string;
  joined_at: Date | null;
}

interface InvitationListRow {
  id: string;
  email: string;
  role_key: string;
  invited_by_name: string;
  created_at: Date;
  expires_at: Date;
  status: string;
}

interface RoleRow {
  id: string;
  key: string;
  name: string;
  is_system: boolean;
  permission_count: number;
}

interface AuditRow {
  id: string;
  action: string;
  actor_name: string | null;
  actor_email: string | null;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  created_at: Date;
}

interface RetentionDbRow {
  recording_days: number;
  transcript_days: number;
  message_days: number;
  lead_days: number | null;
  updated_at: Date;
}

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'billing',
  'blog',
  'docs',
  'help',
  'mail',
  'status',
  'support',
  'www',
]);

const SEAT_ESTIMATE: Record<TeamSizeBand, number> = {
  '1_5': 2,
  '6_20': 8,
  '21_50': 25,
  '51_200': 60,
  '200_plus': 200,
};

const INVITATION_TTL_DAYS = 7;
const DEFAULT_RETENTION = {
  recordingDays: 90,
  transcriptDays: 365,
  messageDays: 730,
  leadDays: null as number | null,
};

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : `workspace-${randomBytes(2).toString('hex')}`;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function parseWorkingHours(value: unknown): { days: number[]; start: string; end: string } | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    !Array.isArray(record.days) ||
    typeof record.start !== 'string' ||
    typeof record.end !== 'string'
  ) {
    return null;
  }
  const days = record.days.filter(
    (day): day is number =>
      typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 6,
  );
  return days.length > 0 ? { days, start: record.start, end: record.end } : null;
}

@Injectable()
export class OrgService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------ organization

  async createOrganization(
    auth: AuthContext,
    input: CreateOrganizationInput,
    req?: AuthedRequest,
  ): Promise<{ orgId: string }> {
    if (!auth.emailVerified) {
      throw new AppError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verify your email before creating a workspace',
      );
    }

    const preferredSlug = input.slug ?? slugify(input.name);
    if (RESERVED_SLUGS.has(preferredSlug)) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Please check the highlighted fields', {
        slug: ['That address is reserved. Choose another.'],
      });
    }

    const plan = planByKey('growth');
    if (!plan) throw new AppError(500, 'INTERNAL', 'Plan catalogue is not available');
    const seats = Math.max(
      plan.limits.minSeats,
      SEAT_ESTIMATE[input.teamSize] ?? plan.limits.minSeats,
    );

    const orgId = randomUUID();
    let slug = preferredSlug;
    let created = false;

    for (let attempt = 0; attempt < 2 && !created; attempt += 1) {
      try {
        await this.db.withTenant(orgId, auth.userId, async (client) => {
          const progress = {
            completed: ['verify_email', 'organization'],
            skipped: [],
            pipelineStages: [],
            leadSource: null,
            notifications: null,
            emailProvider: null,
          };

          await client.query(
            `INSERT INTO organizations (
               id, name, slug, business_type, team_size, timezone, onboarding_progress, created_by
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
            [
              orgId,
              input.name,
              slug,
              input.businessType,
              input.teamSize,
              input.timezone,
              JSON.stringify(progress),
              auth.userId,
            ],
          );

          const ownerRole = await client.query<{ id: string }>(
            "SELECT id FROM roles WHERE organization_id IS NULL AND key = 'owner'",
          );
          const roleId = ownerRole.rows[0]?.id;
          if (!roleId) throw new AppError(500, 'INTERNAL', 'System roles are not seeded');

          await client.query(
            `INSERT INTO organization_members (
               organization_id, user_id, role_id, status, joined_at
             ) VALUES ($1,$2,$3,'active',now())`,
            [orgId, auth.userId, roleId],
          );

          await client.query(
            `INSERT INTO subscriptions (organization_id, plan_key, status, seats, trial_ends_at)
             VALUES ($1,$2,'trialing',$3, now() + make_interval(days => $4))`,
            [orgId, plan.key, seats, 14],
          );

          await client.query(
            `INSERT INTO data_retention_policies (organization_id, updated_by)
             VALUES ($1,$2) ON CONFLICT (organization_id) DO NOTHING`,
            [orgId, auth.userId],
          );

          const pipeline = await client.query<{ id: string }>(
            `INSERT INTO pipelines (organization_id, name, is_default)
             VALUES ($1, 'Sales pipeline', true)
             RETURNING id`,
            [orgId],
          );
          const pipelineId = pipeline.rows[0]?.id;
          if (!pipelineId) throw new AppError(500, 'INTERNAL', 'Default pipeline was not created');

          await client.query(
            `INSERT INTO pipeline_stages (organization_id, pipeline_id, key, name, position, category)
             SELECT $1, $2, stage.key, stage.name, stage.position, stage.category
             FROM jsonb_to_recordset($3::jsonb)
               AS stage(key text, name text, position int, category text)`,
            [orgId, pipelineId, JSON.stringify(DEFAULT_PIPELINE_STAGE_DEFS)],
          );

          await this.audit.record(client, orgId, {
            action: 'organization.created',
            entityType: 'organization',
            entityId: orgId,
            summary: `Organization "${input.name}" created`,
            actorUserId: auth.userId,
            actorEmail: auth.email,
            ...auditRequestMeta(req),
          });
        });
        created = true;
      } catch (error) {
        if (isUniqueViolation(error) && attempt === 0) {
          slug = `${preferredSlug.slice(0, 32)}-${randomBytes(2).toString('hex')}`;
          continue;
        }
        throw error;
      }
    }

    await this.db.identityQuery('UPDATE sessions SET active_organization_id = $1 WHERE id = $2', [
      orgId,
      auth.sessionId,
    ]);

    return { orgId };
  }

  async getDetail(auth: AuthContext): Promise<OrganizationDetail> {
    const orgId = this.requireOrg(auth);
    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<OrgRow>(
        `SELECT id, name, slug, business_type, team_size, timezone, working_hours,
                onboarding_progress, created_at
         FROM organizations WHERE id = $1`,
        [orgId],
      );
      return result.rows[0] ?? null;
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Organization not found');
    return mapOrganizationDetail(row);
  }

  async updateOrganization(
    auth: AuthContext,
    input: UpdateOrganizationInput,
    req?: AuthedRequest,
  ): Promise<OrganizationDetail> {
    const orgId = this.requireOrg(auth);
    const workingHours = input.workingHours ? JSON.stringify(input.workingHours) : null;

    await this.db.withTenant(orgId, auth.userId, async (client) => {
      await client.query(
        `UPDATE organizations SET
           name = COALESCE($2, name),
           business_type = COALESCE($3, business_type),
           team_size = COALESCE($4, team_size),
           timezone = COALESCE($5, timezone),
           working_hours = CASE WHEN $6::jsonb IS NULL THEN working_hours ELSE $6::jsonb END
         WHERE id = $1`,
        [
          orgId,
          input.name ?? null,
          input.businessType ?? null,
          input.teamSize ?? null,
          input.timezone ?? null,
          workingHours,
        ],
      );
      await this.audit.record(client, orgId, {
        action: 'organization.updated',
        entityType: 'organization',
        entityId: orgId,
        summary: 'Organization settings updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
    });

    return this.getDetail(auth);
  }

  // -------------------------------------------------------------- onboarding

  async updateOnboarding(
    auth: AuthContext,
    input: OnboardingUpdateInput,
    req?: AuthedRequest,
  ): Promise<OrganizationDetail> {
    const orgId = this.requireOrg(auth);
    const step = input.step;
    const copy = ONBOARDING_STEP_COPY[step];

    if (input.action === 'skip' && !copy.optional) {
      throw new AppError(422, 'VALIDATION_FAILED', 'This step cannot be skipped');
    }

    let data: Record<string, unknown> = {};
    if (input.action !== 'skip') {
      const parsed = onboardingDataSchemas[step].safeParse(input.data ?? {});
      if (!parsed.success) {
        const details: Record<string, string[]> = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path.length > 0 ? issue.path.join('.') : '_';
          const bucket = details[key] ?? [];
          bucket.push(issue.message);
          details[key] = bucket;
        }
        throw new AppError(
          422,
          'VALIDATION_FAILED',
          'Please check the highlighted fields',
          details,
        );
      }
      data = parsed.data as Record<string, unknown>;
    }

    if (step === 'verify_email' && !auth.emailVerified) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email to complete this step');
    }

    await this.db.withTenant(orgId, auth.userId, async (client) => {
      const orgResult = await client.query<OrgRow>(
        `SELECT id, name, slug, business_type, team_size, timezone, working_hours,
                onboarding_progress, created_at
         FROM organizations WHERE id = $1`,
        [orgId],
      );
      const org = orgResult.rows[0];
      if (!org) throw new AppError(404, 'NOT_FOUND', 'Organization not found');

      const progress = normalizeOnboardingProgress(org.onboarding_progress);
      const completed = new Set(progress.completed);
      const skipped = new Set(progress.skipped);
      if (input.action === 'complete') {
        completed.add(step);
        skipped.delete(step);
      } else if (input.action === 'skip') {
        skipped.add(step);
        completed.delete(step);
      }

      let timezone: string | null = null;
      let businessType: string | null = null;
      let teamSize: string | null = null;
      let workingHours: string | null = null;
      let pipelineStages = progress.pipelineStages ?? [];
      let leadSource = progress.leadSource ?? null;
      let notifications = progress.notifications ?? null;
      let emailProvider = progress.emailProvider ?? null;

      if (input.action !== 'skip') {
        switch (step) {
          case 'business_profile':
            businessType = data.businessType as BusinessType;
            teamSize = data.teamSize as TeamSizeBand;
            break;
          case 'pipeline':
            pipelineStages = data.stages as string[];
            break;
          case 'working_hours': {
            timezone = data.timezone as string;
            workingHours = JSON.stringify(data.workingHours);
            break;
          }
          case 'lead_source':
            leadSource = data.source as string;
            break;
          case 'email_integration':
            emailProvider = data.provider as string;
            break;
          case 'privacy_settings':
            notifications = data as {
              notifyTaskReminders: boolean;
              notifyCustomerReplies: boolean;
              notifyDailyDigest: boolean;
              quietHoursEnabled: boolean;
            };
            break;
          default:
            break;
        }
      }

      const nextProgress = {
        completed: ONBOARDING_STEPS.filter((item) => completed.has(item)),
        skipped: ONBOARDING_STEPS.filter((item) => skipped.has(item)),
        pipelineStages,
        leadSource,
        notifications,
        emailProvider,
      };

      await client.query(
        `UPDATE organizations SET
           onboarding_progress = $2::jsonb,
           timezone = COALESCE($3, timezone),
           business_type = COALESCE($4, business_type),
           team_size = COALESCE($5, team_size),
           working_hours = CASE WHEN $6::jsonb IS NULL THEN working_hours ELSE $6::jsonb END
         WHERE id = $1`,
        [orgId, JSON.stringify(nextProgress), timezone, businessType, teamSize, workingHours],
      );

      const verb =
        input.action === 'complete' ? 'completed' : input.action === 'skip' ? 'skipped' : 'updated';
      await this.audit.record(client, orgId, {
        action: `onboarding.${input.action}`,
        entityType: 'organization',
        entityId: orgId,
        summary: `Onboarding step "${copy.title}" ${verb}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
    });

    return this.getDetail(auth);
  }

  // ------------------------------------------------------------ plan & data

  async getPlan(auth: AuthContext): Promise<PlanSummary> {
    const orgId = this.requireOrg(auth);
    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<{
        plan_key: string;
        name: string;
        status: string;
        trial_ends_at: Date | null;
        seats: number;
        ai_minutes_per_seat: number;
      }>(
        `SELECT s.plan_key, p.name, s.status, s.trial_ends_at, s.seats, p.ai_minutes_per_seat
         FROM subscriptions s JOIN subscription_plans p ON p.key = s.plan_key
         WHERE s.organization_id = $1`,
        [orgId],
      );
      return result.rows[0] ?? null;
    });

    if (!row) {
      return {
        key: 'none',
        name: 'No plan',
        status: 'none',
        trialEndsAt: null,
        seats: 0,
        aiMinutesIncluded: 0,
      };
    }
    return {
      key: row.plan_key,
      name: row.name,
      status: row.status as PlanSummary['status'],
      trialEndsAt: row.trial_ends_at ? row.trial_ends_at.toISOString() : null,
      seats: row.seats,
      aiMinutesIncluded: row.ai_minutes_per_seat * row.seats,
    };
  }

  async getRetention(auth: AuthContext): Promise<RetentionPolicyRow> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<RetentionDbRow>(
        `SELECT recording_days, transcript_days, message_days, lead_days, updated_at
         FROM data_retention_policies WHERE organization_id = $1`,
        [orgId],
      );
      return mapRetention(result.rows[0]);
    });
  }

  async updateRetention(
    auth: AuthContext,
    input: RetentionUpdateInput,
    req?: AuthedRequest,
  ): Promise<RetentionPolicyRow> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<RetentionDbRow>(
        `INSERT INTO data_retention_policies (
           organization_id, recording_days, transcript_days, message_days, lead_days, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (organization_id) DO UPDATE SET
           recording_days = EXCLUDED.recording_days,
           transcript_days = EXCLUDED.transcript_days,
           message_days = EXCLUDED.message_days,
           lead_days = EXCLUDED.lead_days,
           updated_by = EXCLUDED.updated_by
         RETURNING recording_days, transcript_days, message_days, lead_days, updated_at`,
        [
          orgId,
          input.recordingDays,
          input.transcriptDays,
          input.messageDays,
          input.leadDays,
          auth.userId,
        ],
      );
      await this.audit.record(client, orgId, {
        action: 'organization.retention_updated',
        entityType: 'organization',
        entityId: orgId,
        summary: 'Data retention policy updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return mapRetention(result.rows[0]);
    });
  }

  // ---------------------------------------------------------------- members

  async listMembers(auth: AuthContext): Promise<MemberRow[]> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<MemberJoinRow>(
        `SELECT m.id AS member_id, m.user_id, u.full_name, u.email::text AS email,
                r.key AS role_key, t.name AS team_name, m.status, m.joined_at
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
         JOIN roles r ON r.id = m.role_id
         LEFT JOIN teams t ON t.id = m.team_id
         WHERE m.organization_id = $1
         ORDER BY CASE WHEN r.key = 'owner' THEN 0 ELSE 1 END, u.full_name`,
        [orgId],
      );
      return result.rows.map(mapMember);
    });
  }

  async updateMemberRole(
    auth: AuthContext,
    memberId: string,
    input: UpdateMemberRoleInput,
    req?: AuthedRequest,
  ): Promise<MemberRow> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const target = await client.query<{ user_id: string; role_key: string; role_name: string }>(
        `SELECT m.user_id, r.key AS role_key, r.name AS role_name
         FROM organization_members m JOIN roles r ON r.id = m.role_id
         WHERE m.id = $1 AND m.organization_id = $2`,
        [memberId, orgId],
      );
      const member = target.rows[0];
      if (!member) throw new AppError(404, 'NOT_FOUND', 'Teammate not found');
      if (member.role_key === 'owner') {
        throw new AppError(403, 'FORBIDDEN', 'Ownership transfer is a separate, audited step');
      }
      if (member.user_id === auth.userId) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot change your own role');
      }

      const role = await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM roles WHERE organization_id IS NULL AND key = $1',
        [input.roleKey],
      );
      const nextRole = role.rows[0];
      if (!nextRole) throw new AppError(422, 'VALIDATION_FAILED', 'Choose an assignable role');

      await client.query(
        'UPDATE organization_members SET role_id = $1 WHERE id = $2 AND organization_id = $3',
        [nextRole.id, memberId, orgId],
      );
      await this.audit.record(client, orgId, {
        action: 'member.role_changed',
        entityType: 'member',
        entityId: memberId,
        summary: `Role changed from ${member.role_name} to ${nextRole.name}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      const updated = await client.query<MemberJoinRow>(
        `SELECT m.id AS member_id, m.user_id, u.full_name, u.email::text AS email,
                r.key AS role_key, t.name AS team_name, m.status, m.joined_at
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
         JOIN roles r ON r.id = m.role_id
         LEFT JOIN teams t ON t.id = m.team_id
         WHERE m.id = $1 AND m.organization_id = $2`,
        [memberId, orgId],
      );
      const row = updated.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Teammate not found');
      return mapMember(row);
    });
  }

  async updateMemberStatus(
    auth: AuthContext,
    memberId: string,
    input: UpdateMemberStatusInput,
    req?: AuthedRequest,
  ): Promise<MemberRow> {
    const orgId = this.requireOrg(auth);
    const changed = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const target = await client.query<{ user_id: string; role_key: string; status: string }>(
        `SELECT m.user_id, r.key AS role_key, m.status
         FROM organization_members m JOIN roles r ON r.id = m.role_id
         WHERE m.id = $1 AND m.organization_id = $2`,
        [memberId, orgId],
      );
      const member = target.rows[0];
      if (!member) throw new AppError(404, 'NOT_FOUND', 'Teammate not found');
      if (member.role_key === 'owner') {
        throw new AppError(403, 'FORBIDDEN', 'The organization owner cannot be suspended');
      }
      if (member.user_id === auth.userId) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot change your own access');
      }

      await client.query(
        `UPDATE organization_members SET
           status = $1,
           suspended_at = CASE WHEN $1 = 'suspended' THEN now() ELSE NULL END
         WHERE id = $2 AND organization_id = $3`,
        [input.status, memberId, orgId],
      );
      await this.audit.record(client, orgId, {
        action: input.status === 'suspended' ? 'member.suspended' : 'member.restored',
        entityType: 'member',
        entityId: memberId,
        summary:
          input.status === 'suspended'
            ? `Access suspended${input.reason ? `: ${input.reason}` : ''}`
            : 'Access restored',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      const updated = await client.query<MemberJoinRow>(
        `SELECT m.id AS member_id, m.user_id, u.full_name, u.email::text AS email,
                r.key AS role_key, t.name AS team_name, m.status, m.joined_at
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
         JOIN roles r ON r.id = m.role_id
         LEFT JOIN teams t ON t.id = m.team_id
         WHERE m.id = $1 AND m.organization_id = $2`,
        [memberId, orgId],
      );
      const row = updated.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Teammate not found');
      return { row, userId: member.user_id, status: input.status };
    });

    if (changed.status === 'suspended') {
      await this.db.identityQuery(
        `UPDATE sessions SET revoked_at = now(), revoked_reason = 'member_suspended'
         WHERE user_id = $1 AND active_organization_id = $2 AND revoked_at IS NULL`,
        [changed.userId, orgId],
      );
    }

    return mapMember(changed.row);
  }

  // ------------------------------------------------------------- invitations

  async listInvitations(auth: AuthContext): Promise<InvitationRow[]> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<InvitationListRow>(
        `SELECT i.id, i.email::text AS email, r.key AS role_key,
                COALESCE(u.full_name, 'Former teammate') AS invited_by_name,
                i.created_at, i.expires_at,
                CASE
                  WHEN i.accepted_at IS NOT NULL THEN 'accepted'
                  WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                  WHEN i.expires_at <= now() THEN 'expired'
                  ELSE 'pending'
                END AS status
         FROM invitations i
         JOIN roles r ON r.id = i.role_id
         LEFT JOIN users u ON u.id = i.invited_by
         WHERE i.organization_id = $1
         ORDER BY i.created_at DESC
         LIMIT 100`,
        [orgId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        email: row.email,
        roleKey: row.role_key as SystemRole,
        invitedByName: row.invited_by_name,
        createdAt: row.created_at.toISOString(),
        expiresAt: row.expires_at.toISOString(),
        status: row.status as InvitationRow['status'],
      }));
    });
  }

  async inviteMember(
    auth: AuthContext,
    input: InviteMemberInput,
    req?: AuthedRequest,
  ): Promise<InvitationRow> {
    const orgId = this.requireOrg(auth);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(token);

    const created = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const role = await client.query<{ id: string; key: string; name: string }>(
        'SELECT id, key, name FROM roles WHERE organization_id IS NULL AND key = $1',
        [input.roleKey],
      );
      const roleRow = role.rows[0];
      if (!roleRow) throw new AppError(422, 'VALIDATION_FAILED', 'Choose an assignable role');

      const existingMember = await client.query(
        `SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1 AND u.email = $2`,
        [orgId, input.email],
      );
      if (existingMember.rows.length > 0) {
        throw new AppError(409, 'ALREADY_MEMBER', 'That person is already on this team');
      }

      let teamId: string | null = null;
      if (input.teamName) {
        const team = await client.query<{ id: string }>(
          'SELECT id FROM teams WHERE organization_id = $1 AND name = $2',
          [orgId, input.teamName],
        );
        teamId = team.rows[0]?.id ?? null;
        if (!teamId) {
          const inserted = await client.query<{ id: string }>(
            'INSERT INTO teams (organization_id, name) VALUES ($1,$2) RETURNING id',
            [orgId, input.teamName],
          );
          teamId = inserted.rows[0]?.id ?? null;
        }
      }

      const invitation = await client.query<{ id: string; created_at: Date; expires_at: Date }>(
        `INSERT INTO invitations (
           organization_id, email, role_id, team_id, token_hash, invited_by, expires_at
         ) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))
         RETURNING id, created_at, expires_at`,
        [orgId, input.email, roleRow.id, teamId, tokenHash, auth.userId, INVITATION_TTL_DAYS],
      );
      const row = invitation.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not create the invitation');

      await this.audit.record(client, orgId, {
        action: 'member.invited',
        entityType: 'invitation',
        entityId: row.id,
        summary: `Invitation sent as ${roleRow.name}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return {
        id: row.id,
        email: input.email,
        roleKey: roleRow.key as SystemRole,
        invitedByName: auth.fullName,
        createdAt: row.created_at.toISOString(),
        expiresAt: row.expires_at.toISOString(),
        status: 'pending' as const,
        roleName: roleRow.name,
      };
    });

    const link = `${this.config.webOrigin}/invite/${encodeURIComponent(token)}`;
    await this.mail.send({
      to: input.email,
      subject: `${auth.fullName} invited you to join Vaani CRM`,
      purpose: 'invitation',
      text: `Hi,\n\n${auth.fullName} invited you to join Vaani CRM as ${created.roleName}. This link expires in ${INVITATION_TTL_DAYS} days:\n\n${link}\n\nIf you were not expecting this, you can ignore the email.`,
    });

    return {
      id: created.id,
      email: created.email,
      roleKey: created.roleKey,
      invitedByName: created.invitedByName,
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
      status: 'pending',
      ...(this.config.nodeEnv !== 'production' ? { inviteUrl: link } : {}),
    };
  }

  async revokeInvitation(
    auth: AuthContext,
    invitationId: string,
    req?: AuthedRequest,
  ): Promise<void> {
    const orgId = this.requireOrg(auth);
    await this.db.withTenant(orgId, auth.userId, async (client) => {
      const revoked = await client.query<{ id: string; email: string }>(
        `UPDATE invitations SET revoked_at = now()
         WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL
         RETURNING id, email::text AS email`,
        [invitationId, orgId],
      );
      const row = revoked.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Invitation not found or already used');
      await this.audit.record(client, orgId, {
        action: 'member.invitation_revoked',
        entityType: 'invitation',
        entityId: row.id,
        summary: 'Invitation revoked',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
    });
  }

  // -------------------------------------------------------- roles & audit log

  async listRoles(auth: AuthContext): Promise<RoleOption[]> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<RoleRow>(
        `SELECT r.id, r.key, r.name, r.is_system,
                (SELECT count(*)::int FROM role_permissions rp WHERE rp.role_id = r.id) AS permission_count
         FROM roles r
         WHERE r.organization_id IS NULL OR r.organization_id = $1
         ORDER BY r.is_system DESC, r.name`,
        [orgId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        key: row.key,
        name: row.name,
        isSystem: row.is_system,
        permissionCount: Number(row.permission_count),
      }));
    });
  }

  async listAudit(
    auth: AuthContext,
    page: number,
    pageSize: number,
  ): Promise<Paginated<AuditLogRow>> {
    const orgId = this.requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const total = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM audit_logs WHERE organization_id = $1',
        [orgId],
      );
      const result = await client.query<AuditRow>(
        `SELECT a.id::text AS id, a.action,
                COALESCE(u.full_name, a.actor_email) AS actor_name,
                a.actor_email::text AS actor_email,
                a.entity_type, a.entity_id, a.summary, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         WHERE a.organization_id = $1
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT $2 OFFSET $3`,
        [orgId, pageSize, (page - 1) * pageSize],
      );
      return {
        items: result.rows.map((row) => ({
          id: row.id,
          action: row.action,
          actorName: row.actor_name,
          actorEmail: row.actor_email,
          entityType: row.entity_type,
          entityId: row.entity_id,
          summary: row.summary,
          createdAt: row.created_at.toISOString(),
        })),
        total: Number(total.rows[0]?.count ?? 0),
        page,
        pageSize,
      };
    });
  }

  private requireOrg(auth: AuthContext): string {
    if (!auth.orgId) {
      throw new AppError(403, 'NO_ACTIVE_ORG', 'Create or join an organization first');
    }
    return auth.orgId;
  }
}

function mapOrganizationDetail(row: OrgRow): OrganizationDetail {
  const progress = normalizeOnboardingProgress(row.onboarding_progress);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    businessType: row.business_type,
    teamSize: row.team_size,
    timezone: row.timezone,
    workingHours: parseWorkingHours(row.working_hours),
    onboarding: {
      completed: progress.completed,
      skipped: progress.skipped,
      pipelineStages: progress.pipelineStages ?? [],
      leadSource: progress.leadSource ?? null,
      notifications: progress.notifications ?? null,
      emailProvider: progress.emailProvider ?? null,
      setupComplete: isSetupComplete(progress),
    },
    createdAt: row.created_at.toISOString(),
  };
}

function mapMember(row: MemberJoinRow): MemberRow {
  return {
    memberId: row.member_id,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    roleKey: row.role_key as SystemRole,
    teamName: row.team_name,
    status: row.status as MemberRow['status'],
    joinedAt: row.joined_at ? row.joined_at.toISOString() : null,
  };
}

function mapRetention(row: RetentionDbRow | undefined): RetentionPolicyRow {
  if (!row) {
    return { ...DEFAULT_RETENTION, updatedAt: new Date().toISOString() };
  }
  return {
    recordingDays: row.recording_days,
    transcriptDays: row.transcript_days,
    messageDays: row.message_days,
    leadDays: row.lead_days,
    updatedAt: row.updated_at.toISOString(),
  };
}
