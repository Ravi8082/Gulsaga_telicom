// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  emailSchema,
  toIndianE164,
  type ImportIssue,
  type ImportPreviewResult,
  type ImportResult,
  type ImportRowsInput,
  type LeadSourceKey,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext, AuthedRequest } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { canAssignLeads, requireOrg } from '../leads/lead-access';

interface Candidate {
  rowNumber: number;
  name: string;
  phone: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  city: string | null;
  notes: string | null;
}

interface BatchDbRow {
  id: string;
  status: string;
  total_rows: number;
  imported_rows: number;
  skipped_rows: number;
  failed_rows: number;
  errors: unknown;
  rows: unknown;
  default_source: string;
  assign_to: string | null;
  file_name: string;
}

function cellText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function optionalCell(value: unknown, max: number): string | null {
  const text = cellText(value);
  return text.length > 0 ? text.slice(0, max) : null;
}

function issuesOf(value: unknown): ImportIssue[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is ImportIssue =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as ImportIssue).row === 'number' &&
          typeof (item as ImportIssue).message === 'string',
      )
    : [];
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async preview(auth: AuthContext, input: ImportRowsInput, req?: AuthedRequest) {
    const orgId = requireOrg(auth);
    const canAssign = canAssignLeads(auth);
    const targetOwner = input.assignTo === undefined ? auth.userId : input.assignTo;

    if (targetOwner && targetOwner !== auth.userId && !canAssign) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only leads managers can import on behalf of someone else',
      );
    }
    if (targetOwner === null && !canAssign) {
      throw new AppError(403, 'FORBIDDEN', 'Only leads managers can import unassigned leads');
    }

    const issues: ImportIssue[] = [];
    const seen = new Set<string>();
    const candidates: Candidate[] = [];
    let invalid = 0;
    let duplicatePhones = 0;

    input.rows.forEach((row, index) => {
      const rowNumber = index + 1;
      const name = cellText(row[input.mapping.name]);
      const phoneRaw = cellText(row[input.mapping.phone]);

      if (!name) {
        invalid += 1;
        issues.push({ row: rowNumber, message: 'Name is missing' });
        return;
      }
      if (name.length > 160) {
        invalid += 1;
        issues.push({ row: rowNumber, message: 'Name is longer than 160 characters' });
        return;
      }
      const phoneE164 = toIndianE164(phoneRaw);
      if (!phoneE164) {
        invalid += 1;
        issues.push({ row: rowNumber, message: 'Phone is not a valid Indian mobile number' });
        return;
      }
      if (seen.has(phoneE164)) {
        duplicatePhones += 1;
        issues.push({ row: rowNumber, message: 'Duplicate phone number in this file' });
        return;
      }
      seen.add(phoneE164);

      let email: string | null = null;
      const emailRaw = input.mapping.email ? cellText(row[input.mapping.email]) : '';
      if (emailRaw) {
        const parsed = emailSchema.safeParse(emailRaw);
        if (parsed.success) email = parsed.data;
        else issues.push({ row: rowNumber, message: 'Email ignored: not a valid address' });
      }

      candidates.push({
        rowNumber,
        name,
        phone: phoneE164.slice(3),
        phoneE164,
        email,
        company: input.mapping.company ? optionalCell(row[input.mapping.company], 120) : null,
        city: input.mapping.city ? optionalCell(row[input.mapping.city], 80) : null,
        notes: input.mapping.notes ? optionalCell(row[input.mapping.notes], 2000) : null,
      });
    });

    const result = await this.db.withTenant(orgId, auth.userId, async (client) => {
      if (targetOwner) {
        const member = await client.query(
          `SELECT 1 FROM organization_members
           WHERE organization_id = $1 AND user_id = $2 AND status = 'active'`,
          [orgId, targetOwner],
        );
        if (!member.rows[0]) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Choose a teammate in this workspace', {
            assignTo: ['Choose an active teammate'],
          });
        }
      }

      let existing = new Set<string>();
      if (candidates.length > 0) {
        const found = await client.query<{ phone_e164: string }>(
          `SELECT phone_e164 FROM leads
           WHERE organization_id = $1 AND phone_e164 = ANY($2::text[])`,
          [orgId, candidates.map((candidate) => candidate.phoneE164)],
        );
        existing = new Set(found.rows.map((row) => row.phone_e164));
      }

      const importable: Candidate[] = [];
      for (const candidate of candidates) {
        if (existing.has(candidate.phoneE164)) {
          duplicatePhones += 1;
          issues.push({
            row: candidate.rowNumber,
            message: 'A lead with this phone already exists',
          });
        } else {
          importable.push(candidate);
        }
      }
      issues.sort((left, right) => left.row - right.row);

      const storedRows = importable.map((candidate) => ({
        name: candidate.name,
        phone: candidate.phone,
        phoneE164: candidate.phoneE164,
        email: candidate.email,
        company: candidate.company,
        city: candidate.city,
        notes: candidate.notes,
      }));

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO lead_imports (
           organization_id, created_by, file_name, status, total_rows, imported_rows,
           skipped_rows, failed_rows, mapping, errors, rows, default_source, assign_to
         ) VALUES ($1,$2,$3,'preview',$4,0,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11)
         RETURNING id`,
        [
          orgId,
          auth.userId,
          input.fileName,
          input.rows.length,
          duplicatePhones,
          invalid,
          JSON.stringify(input.mapping),
          JSON.stringify(issues),
          JSON.stringify(storedRows),
          input.defaultSource as LeadSourceKey,
          targetOwner,
        ],
      );
      const importId = inserted.rows[0]?.id;
      if (!importId) throw new AppError(500, 'INTERNAL', 'Could not save the import preview');

      await this.audit.record(client, orgId, {
        action: 'leads.import_previewed',
        entityType: 'lead_import',
        entityId: importId,
        summary: `CSV preview: ${importable.length} ready, ${duplicatePhones} skipped, ${invalid} invalid`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return {
        importId,
        importable: importable.slice(0, 5),
      };
    });

    const preview: ImportPreviewResult = {
      totalRows: input.rows.length,
      importable: input.rows.length - duplicatePhones - invalid,
      duplicatePhones,
      invalid,
      issues,
      importId: result.importId,
      sample: result.importable.map((candidate) => ({
        name: candidate.name,
        phone: candidate.phone,
        city: candidate.city,
      })),
    };
    return preview;
  }

  async commit(auth: AuthContext, importId: string, req?: AuthedRequest): Promise<ImportResult> {
    const orgId = requireOrg(auth);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const found = await client.query<BatchDbRow>(
        `SELECT id, status, total_rows, imported_rows, skipped_rows, failed_rows,
                errors, rows, default_source, assign_to, file_name
         FROM lead_imports
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [importId, orgId],
      );
      const batch = found.rows[0];
      if (!batch) throw new AppError(404, 'NOT_FOUND', 'Import not found');
      if (batch.status !== 'preview') {
        throw new AppError(409, 'CONFLICT', 'This import has already been committed');
      }

      const rows = Array.isArray(batch.rows) ? (batch.rows as Candidate[]) : [];
      const stage = await this.firstStage(client, orgId);

      let owner: { user_id: string; team_id: string | null } | null = null;
      if (batch.assign_to) {
        const member = await client.query<{ user_id: string; team_id: string | null }>(
          `SELECT m.user_id, m.team_id FROM organization_members m
           WHERE m.organization_id = $1 AND m.user_id = $2 AND m.status = 'active'`,
          [orgId, batch.assign_to],
        );
        owner = member.rows[0] ?? null;
      }

      let imported = 0;
      let skipped = 0;
      let failed = 0;

      for (const row of rows) {
        // Postgres aborts the whole transaction on a statement error, so a row
        // that fails must roll back to a savepoint or every later row fails too.
        await client.query('SAVEPOINT import_row');
        try {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO leads (
               organization_id, name, phone, phone_e164, email, company, city,
               source, stage_id, status, owner_user_id, team_id, notes, created_by
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10,$11,$12,$13)
             ON CONFLICT (organization_id, phone_e164) DO NOTHING
             RETURNING id`,
            [
              orgId,
              row.name,
              row.phone,
              row.phoneE164,
              row.email,
              row.company,
              row.city,
              batch.default_source,
              stage,
              owner?.user_id ?? null,
              owner?.team_id ?? null,
              row.notes,
              auth.userId,
            ],
          );
          const leadId = inserted.rows[0]?.id;
          if (!leadId) {
            await client.query('RELEASE SAVEPOINT import_row');
            skipped += 1;
            continue;
          }
          imported += 1;
          await client.query(
            `INSERT INTO lead_activities (organization_id, lead_id, actor_user_id, kind, summary)
             VALUES ($1,$2,$3,'import','Imported from CSV')`,
            [orgId, leadId, auth.userId],
          );
          await client.query('RELEASE SAVEPOINT import_row');
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT import_row');
          failed += 1;
        }
      }

      const nextSkipped = batch.skipped_rows + skipped;
      const nextFailed = batch.failed_rows + failed;
      await client.query(
        `UPDATE lead_imports SET
           status = 'committed', imported_rows = $1, skipped_rows = $2, failed_rows = $3,
           committed_at = now()
         WHERE id = $4 AND organization_id = $5`,
        [imported, nextSkipped, nextFailed, importId, orgId],
      );

      await this.audit.record(client, orgId, {
        action: 'leads.imported',
        entityType: 'lead_import',
        entityId: importId,
        summary: `Imported ${imported} leads from a CSV file`,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });

      return {
        importId,
        imported,
        skipped,
        failed: nextFailed,
        issues: issuesOf(batch.errors),
      };
    });
  }

  private async firstStage(client: PoolClient, orgId: string): Promise<string> {
    const result = await client.query<{ id: string }>(
      `SELECT s.id FROM pipeline_stages s
       JOIN pipelines p ON p.id = s.pipeline_id
       WHERE s.organization_id = $1
       ORDER BY p.is_default DESC, p.created_at, s.position
       LIMIT 1`,
      [orgId],
    );
    const stage = result.rows[0]?.id;
    if (!stage) throw new AppError(500, 'INTERNAL', 'This workspace has no pipeline stages');
    return stage;
  }
}
