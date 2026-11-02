// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  PERMISSIONS,
  type CreateTaskInput,
  type TaskListQuery,
  type TaskRow,
  type UpdateTaskInput,
} from '@vaani/shared';
import { AppError } from '../common/app-error';
import type { AuthContext } from '../common/auth.types';
import { auditRequestMeta } from '../common/request-meta';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import {
  canAssignLeads,
  leadScopeFilter,
  requireOrg,
  resolveLeadScope,
} from '../leads/lead-access';

interface TaskDbRow {
  id: string;
  lead_id: string | null;
  lead_name: string | null;
  title: string;
  notes: string | null;
  due_at: Date;
  priority: string;
  status: string;
  assigned_user_id: string;
  assigned_user_name: string | null;
  created_by_name: string | null;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const TASK_SELECT = `SELECT t.id, t.lead_id, l.name AS lead_name, t.title, t.notes, t.due_at,
        t.priority, t.status, t.assigned_user_id,
        assignee.full_name AS assigned_user_name,
        creator.full_name AS created_by_name,
        t.completed_at, t.created_at, t.updated_at
 FROM tasks t
 LEFT JOIN leads l ON l.organization_id = t.organization_id AND l.id = t.lead_id
 LEFT JOIN users assignee ON assignee.id = t.assigned_user_id
 LEFT JOIN users creator ON creator.id = t.created_by`;

function mapTask(row: TaskDbRow): TaskRow {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    title: row.title,
    notes: row.notes,
    dueAt: row.due_at.toISOString(),
    priority: row.priority as TaskRow['priority'],
    status: row.status as TaskRow['status'],
    assignedUserId: row.assigned_user_id,
    assignedUserName: row.assigned_user_name,
    createdByName: row.created_by_name,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

@Injectable()
export class TasksService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext, query: TaskListQuery): Promise<TaskRow[]> {
    const orgId = requireOrg(auth);
    const seeAll = auth.permissions.includes(PERMISSIONS.LEADS_VIEW_ALL);
    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const params: unknown[] = [orgId];
      const where = ['t.organization_id = $1'];
      const add = (sql: string, value: unknown): string => {
        params.push(value);
        return sql.replace('$?', `$${params.length}`);
      };
      if (!seeAll) {
        params.push(auth.userId);
        const caller = `$${params.length}`;
        where.push(`(t.assigned_user_id = ${caller} OR t.created_by = ${caller})`);
      }

      if (query.leadId) where.push(add('t.lead_id = $?', query.leadId));
      if (query.status) where.push(add('t.status = $?', query.status));
      if (query.assignedUserId) {
        // Without the org-wide lead scope a caller may only look at their own board.
        if (!seeAll && query.assignedUserId !== auth.userId) return [];
        where.push(add('t.assigned_user_id = $?', query.assignedUserId));
      }
      if (query.from) where.push(add('t.due_at >= $?::timestamptz', query.from));
      if (query.to) where.push(add('t.due_at <= $?::timestamptz', query.to));

      params.push(query.limit);
      const result = await client.query<TaskDbRow>(
        `${TASK_SELECT} WHERE ${where.join(' AND ')}
         ORDER BY (t.status = 'open') DESC, t.due_at ASC, t.created_at DESC
         LIMIT $${params.length}`,
        params,
      );
      return result.rows.map(mapTask);
    });
  }

  async create(
    auth: AuthContext,
    input: CreateTaskInput,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<TaskRow> {
    const orgId = requireOrg(auth);
    const assignedUserId = input.assignedUserId ?? auth.userId;
    if (assignedUserId !== auth.userId && !canAssignLeads(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'You can only create tasks for yourself');
    }

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      await this.assertActiveMember(client, orgId, assignedUserId);
      if (input.leadId) await this.assertLeadVisible(client, auth, input.leadId);

      const inserted = await client.query<TaskDbRow>(
        `WITH created AS (
           INSERT INTO tasks
             (organization_id, lead_id, title, notes, due_at, priority, assigned_user_id, created_by)
           VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8)
           RETURNING *
         )
         SELECT t.id, t.lead_id, l.name AS lead_name, t.title, t.notes, t.due_at,
                t.priority, t.status, t.assigned_user_id,
                assignee.full_name AS assigned_user_name,
                creator.full_name AS created_by_name,
                t.completed_at, t.created_at, t.updated_at
         FROM created t
         LEFT JOIN leads l ON l.organization_id = t.organization_id AND l.id = t.lead_id
         LEFT JOIN users assignee ON assignee.id = t.assigned_user_id
         LEFT JOIN users creator ON creator.id = t.created_by`,
        [
          orgId,
          input.leadId ?? null,
          input.title,
          input.notes ?? null,
          input.dueAt,
          input.priority,
          assignedUserId,
          auth.userId,
        ],
      );
      const row = inserted.rows[0];
      if (!row) throw new AppError(500, 'INTERNAL', 'Could not create the task');

      await this.audit.record(client, orgId, {
        action: 'task.created',
        entityType: 'task',
        entityId: row.id,
        summary: 'Task created',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return mapTask(row);
    });
  }

  async update(
    auth: AuthContext,
    taskId: string,
    input: UpdateTaskInput,
    req?: Parameters<typeof auditRequestMeta>[0],
  ): Promise<TaskRow> {
    const orgId = requireOrg(auth);
    const seeAll = auth.permissions.includes(PERMISSIONS.LEADS_VIEW_ALL);

    return this.db.withTenant(orgId, auth.userId, async (client) => {
      const current = await this.loadVisible(client, orgId, auth, taskId, seeAll);

      if (input.assignedUserId && input.assignedUserId !== current.assigned_user_id) {
        if (!canAssignLeads(auth)) {
          throw new AppError(403, 'FORBIDDEN', 'You cannot give this task to someone else');
        }
        await this.assertActiveMember(client, orgId, input.assignedUserId);
      }

      const sets: string[] = [];
      const params: unknown[] = [orgId, taskId];
      const set = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };

      if (input.title !== undefined) set('title', input.title);
      if (input.notes !== undefined) set('notes', input.notes);
      if (input.dueAt !== undefined) set('due_at', input.dueAt);
      if (input.priority !== undefined) set('priority', input.priority);
      if (input.assignedUserId !== undefined) set('assigned_user_id', input.assignedUserId);
      if (input.status !== undefined) {
        set('status', input.status);
        set('completed_at', input.status === 'done' ? new Date() : null);
      }
      if (sets.length === 0) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Choose something to change');
      }

      const updated = await client.query<TaskDbRow>(
        `WITH changed AS (
           UPDATE tasks SET ${sets.join(', ')}
           WHERE organization_id = $1 AND id = $2
           RETURNING *
         )
         SELECT t.id, t.lead_id, l.name AS lead_name, t.title, t.notes, t.due_at,
                t.priority, t.status, t.assigned_user_id,
                assignee.full_name AS assigned_user_name,
                creator.full_name AS created_by_name,
                t.completed_at, t.created_at, t.updated_at
         FROM changed t
         LEFT JOIN leads l ON l.organization_id = t.organization_id AND l.id = t.lead_id
         LEFT JOIN users assignee ON assignee.id = t.assigned_user_id
         LEFT JOIN users creator ON creator.id = t.created_by`,
        params,
      );
      const row = updated.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Task not found');

      await this.audit.record(client, orgId, {
        action: auditAction(current.status, input.status),
        entityType: 'task',
        entityId: taskId,
        summary: 'Task updated',
        actorUserId: auth.userId,
        actorEmail: auth.email,
        ...auditRequestMeta(req),
      });
      return mapTask(row);
    });
  }

  private async loadVisible(
    client: PoolClient,
    orgId: string,
    auth: AuthContext,
    taskId: string,
    seeAll: boolean,
  ): Promise<TaskDbRow> {
    const result = await client.query<TaskDbRow>(
      `${TASK_SELECT}
       WHERE t.organization_id = $1 AND t.id = $2
         ${seeAll ? '' : 'AND (t.assigned_user_id = $3 OR t.created_by = $3)'}`,
      seeAll ? [orgId, taskId] : [orgId, taskId, auth.userId],
    );
    const row = result.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Task not found');
    return row;
  }

  private async assertActiveMember(
    client: PoolClient,
    orgId: string,
    userId: string,
  ): Promise<void> {
    const result = await client.query(
      `SELECT 1 FROM organization_members
       WHERE organization_id = $1 AND user_id = $2 AND status = 'active'`,
      [orgId, userId],
    );
    if (!result.rows[0]) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Choose an active member of this workspace', {
        assignedUserId: ['Choose an active member of this workspace'],
      });
    }
  }

  private async assertLeadVisible(
    client: PoolClient,
    auth: AuthContext,
    leadId: string,
  ): Promise<void> {
    const scope = leadScopeFilter(auth, resolveLeadScope(auth));
    const result = await client.query(
      `SELECT 1 FROM leads l WHERE ${scope.where} AND l.id = $${scope.params.length + 1}`,
      [...scope.params, leadId],
    );
    if (!result.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }
}

function auditAction(previous: string, next: string | undefined): string {
  if (!next || next === previous) return 'task.updated';
  if (next === 'done') return 'task.completed';
  if (next === 'cancelled') return 'task.cancelled';
  if (previous === 'done' || previous === 'cancelled') return 'task.reopened';
  return 'task.updated';
}
