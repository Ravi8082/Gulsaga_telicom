// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  LEAD_FORM_SUBMISSIONS_LIMIT,
  LEAD_FORM_TOKEN_PREFIX,
  PERMISSIONS,
  toIndianE164,
  type CreateLeadFormInput,
  type LeadFormDetail,
  type LeadFormRow,
  type LeadFormSubmissionRow,
  type PublicLeadForm,
  type PublicLeadFormResult,
  type PublicLeadFormSubmissionInput,
  type UpdateLeadFormInput,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { JsonLogger } from '../common/logger.service';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { LeadsService } from '../leads/leads.service';
import { canAssignLeads, requireOrg } from '../leads/lead-access';

interface FormDbRow {
  id: string;
  name: string;
  token: string;
  stage_id: string;
  stage_name: string;
  owner_user_id: string | null;
  owner_name: string | null;
  headline: string | null;
  description: string | null;
  success_message: string;
  ask_company: boolean;
  ask_city: boolean;
  ask_email: boolean;
  ask_message: boolean;
  is_active: boolean;
  submission_count: number;
  last_submitted_at: Date | null;
  member_active: boolean;
  created_by_name: string | null;
  created_at: Date;
  updated_at: Date;
}

interface SubmissionDbRow {
  id: string;
  outcome: 'created' | 'duplicate';
  detail: string | null;
  name: string | null;
  phone_e164: string | null;
  lead_id: string | null;
  created_at: Date;
}

interface LookupRow {
  form_id: string;
  organization_id: string;
  organization_name: string;
  form_name: string;
  headline: string | null;
  description: string | null;
  success_message: string;
  stage_id: string;
  owner_user_id: string | null;
  ask_company: boolean;
  ask_city: boolean;
  ask_email: boolean;
  ask_message: boolean;
  actor_user_id: string;
  actor_email: string;
  actor_full_name: string;
  actor_email_verified: boolean;
  actor_locale: string;
  actor_timezone: string;
}

const FORM_SELECT = `
  SELECT f.id, f.name, f.token, f.stage_id, s.name AS stage_name,
         f.owner_user_id, ow.full_name AS owner_name,
         f.headline, f.description, f.success_message,
         f.ask_company, f.ask_city, f.ask_email, f.ask_message,
         f.is_active, f.submission_count, f.last_submitted_at,
         EXISTS (
           SELECT 1 FROM organization_members m
           JOIN users u ON u.id = m.user_id AND u.status = 'active'
           WHERE m.organization_id = f.organization_id
             AND m.status = 'active'
             AND m.user_id = ANY (ARRAY_REMOVE(ARRAY[f.owner_user_id, f.created_by], NULL))
         ) AS member_active,
         cu.full_name AS created_by_name,
         f.created_at, f.updated_at
  FROM lead_forms f
  JOIN pipeline_stages s ON s.organization_id = f.organization_id AND s.id = f.stage_id
  LEFT JOIN users ow ON ow.id = f.owner_user_id
  LEFT JOIN users cu ON cu.id = f.created_by`;

function mapForm(row: FormDbRow): LeadFormRow {
  return {
    id: row.id,
    name: row.name,
    token: row.token,
    stageId: row.stage_id,
    stageName: row.stage_name,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    headline: row.headline,
    description: row.description,
    successMessage: row.success_message,
    askCompany: row.ask_company,
    askCity: row.ask_city,
    askEmail: row.ask_email,
    askMessage: row.ask_message,
    isActive: row.is_active,
    submissionCount: row.submission_count,
    lastSubmittedAt: row.last_submitted_at ? row.last_submitted_at.toISOString() : null,
    createdByName: row.created_by_name,
    // A paused form, or one whose owner and creator have both left, is inert.
    accepting: row.is_active && row.member_active,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapSubmission(row: SubmissionDbRow): LeadFormSubmissionRow {
  return {
    id: row.id,
    outcome: row.outcome,
    detail: row.detail,
    name: row.name,
    phoneE164: row.phone_e164,
    leadId: row.lead_id,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class LeadFormsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly leads: LeadsService,
    private readonly logger: JsonLogger,
  ) {}

  async list(auth: AuthContext): Promise<LeadFormRow[]> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const result = await client.query<FormDbRow>(
        `${FORM_SELECT} WHERE f.organization_id = $1 ORDER BY f.created_at DESC`,
        [orgId],
      );
      return result.rows.map(mapForm);
    });
  }

  async detail(auth: AuthContext, formId: string): Promise<LeadFormDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, (client) => this.detailIn(client, orgId, formId));
  }

  async create(
    auth: AuthContext,
    input: CreateLeadFormInput,
    req?: AuthedRequest,
  ): Promise<LeadFormRow> {
    const orgId = requireOrg(auth);
    const ownerId = input.ownerUserId === undefined ? auth.userId : input.ownerUserId;

    const row = await this.db.withTenant(orgId, auth.userId, async (client) => {
      const stageId = await this.resolveStage(client, orgId, input.stageId);
      await this.assertOwner(client, orgId, ownerId, auth);

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO lead_forms (
           organization_id, name, token, stage_id, owner_user_id, headline, description,
           success_message, ask_company, ask_city, ask_email, ask_message, is_active, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [
          orgId,
          input.name,
          `${LEAD_FORM_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`,
          stageId,
          ownerId,
          input.headline ?? null,
          input.description ?? null,
          input.successMessage,
          input.askCompany,
          input.askCity,
          input.askEmail,
          input.askMessage,
          input.isActive,
          auth.userId,
        ],
      );
      const created = inserted.rows[0];
      if (!created) throw new AppError(500, 'INTERNAL', 'Could not create the form');

      await this.audit.record(client, orgId, {
        action: 'lead_forms.created',
        entityType: 'lead_form',
        entityId: created.id,
        summary: `Lead form “${input.name}” created`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return this.readForm(client, orgId, created.id);
    });

    return mapForm(row);
  }

  async update(
    auth: AuthContext,
    formId: string,
    input: UpdateLeadFormInput,
    req?: AuthedRequest,
  ): Promise<LeadFormDetail> {
    const orgId = requireOrg(auth);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      await this.readForm(client, orgId, formId);

      const sets: string[] = [];
      const params: unknown[] = [orgId, formId];
      const set = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };

      if (input.name !== undefined) set('name', input.name);
      if (input.headline !== undefined) set('headline', input.headline);
      if (input.description !== undefined) set('description', input.description);
      if (input.successMessage !== undefined) set('success_message', input.successMessage);
      if (input.askCompany !== undefined) set('ask_company', input.askCompany);
      if (input.askCity !== undefined) set('ask_city', input.askCity);
      if (input.askEmail !== undefined) set('ask_email', input.askEmail);
      if (input.askMessage !== undefined) set('ask_message', input.askMessage);
      if (input.isActive !== undefined) set('is_active', input.isActive);
      if (input.stageId !== undefined) {
        set('stage_id', await this.resolveStage(client, orgId, input.stageId));
      }
      if (input.ownerUserId !== undefined) {
        await this.assertOwner(client, orgId, input.ownerUserId, auth);
        set('owner_user_id', input.ownerUserId);
      }

      // The Zod schema rejects an empty patch, so `sets` is never empty here.
      await client.query(
        `UPDATE lead_forms SET ${sets.join(', ')}
         WHERE organization_id = $1 AND id = $2`,
        params,
      );

      await this.audit.record(client, orgId, {
        action: 'lead_forms.updated',
        entityType: 'lead_form',
        entityId: formId,
        summary: `Lead form ${input.isActive === false ? 'paused' : 'updated'}`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return this.detailIn(client, orgId, formId);
    });
  }

  async remove(auth: AuthContext, formId: string, req?: AuthedRequest): Promise<void> {
    const orgId = requireOrg(auth);
    await this.db.withTenant(orgId, auth.userId, async (client) => {
      const form = await this.readForm(client, orgId, formId);
      await this.audit.record(client, orgId, {
        action: 'lead_forms.deleted',
        entityType: 'lead_form',
        entityId: formId,
        summary: `Lead form “${form.name}” deleted`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      await client.query('DELETE FROM lead_forms WHERE organization_id = $1 AND id = $2', [
        orgId,
        formId,
      ]);
    });
  }

  // ------------------------------------------------------------------ public

  async publicForm(token: string): Promise<PublicLeadForm> {
    const form = await this.lookup(token);
    return {
      name: form.form_name,
      organizationName: form.organization_name,
      headline: form.headline,
      description: form.description,
      successMessage: form.success_message,
      askCompany: form.ask_company,
      askCity: form.ask_city,
      askEmail: form.ask_email,
      askMessage: form.ask_message,
    };
  }

  async submit(
    token: string,
    input: PublicLeadFormSubmissionInput,
    req?: AuthedRequest,
  ): Promise<PublicLeadFormResult> {
    const form = await this.lookup(token);

    // The honeypot is invisible to people. Bots get the normal success answer and
    // nothing is written, so they have no signal to tune against.
    if (input.website) {
      this.logger.warn({ event: 'lead_form.honeypot_tripped', formId: form.form_id });
      return { message: form.success_message };
    }

    const actor: AuthContext = {
      sessionId: `lead-form:${form.form_id}`,
      userId: form.actor_user_id,
      email: form.actor_email,
      fullName: form.actor_full_name,
      emailVerified: form.actor_email_verified,
      locale: form.actor_locale === 'hi' ? 'hi' : 'en',
      timezone: form.actor_timezone,
      orgId: form.organization_id,
      roleKey: null,
      // The owner was fixed by an authorised administrator when the form was
      // configured; the visitor cannot choose it, so assigning to it is not a
      // privilege the submitter exercises.
      permissions: [PERMISSIONS.LEADS_VIEW_ALL, PERMISSIONS.LEADS_ASSIGN],
    };

    let outcome: 'created' | 'duplicate' = 'created';
    let leadId: string | null = null;
    let detail: string | null = null;
    try {
      const lead = await this.leads.create(
        actor,
        {
          name: input.name,
          phone: input.phone,
          source: 'website_form',
          sourceDetail: form.form_name,
          priority: 'normal',
          stageId: form.stage_id,
          ownerUserId: form.owner_user_id ?? form.actor_user_id,
          email: form.ask_email ? input.email : undefined,
          company: form.ask_company ? input.company : undefined,
          city: form.ask_city ? input.city : undefined,
          notes: form.ask_message ? input.message : undefined,
        },
        req,
      );
      leadId = lead.id;
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 409) throw error;
      // The visitor still sees success: repeating a phone number must not tell a
      // stranger that the number is already a customer. The team sees the attempt.
      outcome = 'duplicate';
      detail = 'A lead with this phone number already exists';
    }

    await this.recordSubmission(form, outcome, detail, input, leadId);
    this.logger.log({ event: 'lead_form.submitted', formId: form.form_id, outcome });
    return { message: form.success_message };
  }

  // ------------------------------------------------------------------ helpers

  private async lookup(token: string): Promise<LookupRow> {
    const result = await this.db.withTenant(null, null, async (client) =>
      client.query<LookupRow>('SELECT * FROM public_lead_form_lookup($1)', [token]),
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(
        404,
        'NOT_FOUND',
        'This form is not available. Ask the business for a new link.',
      );
    }
    return row;
  }

  private async recordSubmission(
    form: LookupRow,
    outcome: 'created' | 'duplicate',
    detail: string | null,
    input: PublicLeadFormSubmissionInput,
    leadId: string | null,
  ): Promise<void> {
    try {
      await this.db.withTenant(form.organization_id, form.actor_user_id, async (client) => {
        await client.query(
          `INSERT INTO lead_form_submissions (
             organization_id, form_id, lead_id, outcome, detail, name, phone_e164
           ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            form.organization_id,
            form.form_id,
            leadId,
            outcome,
            detail,
            input.name,
            toIndianE164(input.phone),
          ],
        );
        await client.query(
          `UPDATE lead_forms
           SET submission_count = submission_count + 1, last_submitted_at = now()
           WHERE organization_id = $1 AND id = $2`,
          [form.organization_id, form.form_id],
        );
      });
    } catch (error) {
      // The lead is already saved; losing the counter must not turn a successful
      // submission into an error the visitor would retry.
      this.logger.warn({
        event: 'lead_form.submission_log_failed',
        formId: form.form_id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async readForm(client: PoolClient, orgId: string, formId: string): Promise<FormDbRow> {
    const result = await client.query<FormDbRow>(
      `${FORM_SELECT} WHERE f.organization_id = $1 AND f.id = $2`,
      [orgId, formId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'That form does not exist');
    return row;
  }

  private async detailIn(
    client: PoolClient,
    orgId: string,
    formId: string,
  ): Promise<LeadFormDetail> {
    const form = await this.readForm(client, orgId, formId);
    const submissions = await client.query<SubmissionDbRow>(
      `SELECT id, outcome, detail, name, phone_e164, lead_id, created_at
       FROM lead_form_submissions
       WHERE organization_id = $1 AND form_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [orgId, formId, LEAD_FORM_SUBMISSIONS_LIMIT],
    );
    return { ...mapForm(form), recentSubmissions: submissions.rows.map(mapSubmission) };
  }

  private async resolveStage(
    client: PoolClient,
    orgId: string,
    stageId: string | undefined,
  ): Promise<string> {
    if (stageId) {
      const result = await client.query<{ id: string; category: string }>(
        'SELECT id, category FROM pipeline_stages WHERE organization_id = $1 AND id = $2',
        [orgId, stageId],
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose a stage from this workspace', {
          stageId: ['Choose a stage from this workspace'],
        });
      }
      if (row.category !== 'open') {
        throw new AppError(422, 'VALIDATION_FAILED', 'New leads need an open stage', {
          stageId: ['Won and lost stages cannot receive new leads'],
        });
      }
      return row.id;
    }

    const result = await client.query<{ id: string }>(
      `SELECT s.id
       FROM pipeline_stages s
       JOIN pipelines p ON p.id = s.pipeline_id
       WHERE s.organization_id = $1 AND s.category = 'open'
       ORDER BY p.is_default DESC, p.created_at, s.position
       LIMIT 1`,
      [orgId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Create a pipeline stage first', {
        stageId: ['This workspace has no open pipeline stage'],
      });
    }
    return row.id;
  }

  private async assertOwner(
    client: PoolClient,
    orgId: string,
    ownerId: string | null,
    auth: AuthContext,
  ): Promise<void> {
    if (ownerId === auth.userId) return;
    if (!canAssignLeads(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        ownerId === null
          ? 'Only leads managers can leave a form’s leads unassigned'
          : 'Only leads managers can route a form to someone else',
      );
    }
    if (ownerId === null) return;
    const result = await client.query<{ user_id: string }>(
      `SELECT m.user_id
       FROM organization_members m
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
       WHERE m.organization_id = $1 AND m.user_id = $2 AND m.status = 'active'`,
      [orgId, ownerId],
    );
    if (result.rowCount === 0) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Choose an active teammate', {
        ownerUserId: ['Choose an active teammate'],
      });
    }
  }
}
