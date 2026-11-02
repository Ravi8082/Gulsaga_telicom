// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { randomUUID } from 'node:crypto';
import type { AuthResponse, LeadDetail, MyDayDashboard, TaskRow } from '@vaani/shared';
import { adminQuery, prepareDatabase } from './helpers/db';
import {
  createApi,
  createWorkspace,
  csrfOf,
  freshAgent,
  latestToken,
  mutate,
  type Api,
  type CookieAgent,
  type Workspace,
} from './helpers/http';

const PASSWORD = 'MonsoonDrive2026';

interface Teammate {
  jar: CookieAgent;
  id: string;
}

/** Noon in the workspace timezone (Asia/Kolkata), so a bucket cannot flip at midnight. */
function inDays(days: number, hourIst = 12): string {
  const istNow = new Date(Date.now() + 5.5 * 3_600_000);
  const midnightUtc = Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() + days,
  );
  return new Date(midnightUtc + (hourIst * 60 - 330) * 60_000).toISOString();
}

describe('phase 5A: tasks and reminders', () => {
  const suffix = Date.now().toString(36);
  let api: Api;
  let owner: Workspace;
  let stranger: Workspace;
  let agentA: Teammate;
  let agentB: Teammate;
  let leadA: LeadDetail;
  let leadB: LeadDetail;

  beforeAll(async () => {
    await prepareDatabase();
    api = await createApi();
    owner = await createWorkspace(api, 'Task Owner', 'task-owner');
    stranger = await createWorkspace(api, 'Task Stranger', 'task-stranger');

    agentA = await acceptInvite('task-a', 'North', 'Asha Verma');
    agentB = await acceptInvite('task-b', 'North', 'Bilal Khan');

    leadA = await createLead({ name: 'Ananya Rao', phone: '9876502101', ownerUserId: agentA.id });
    leadB = await createLead({ name: 'Bharat Menon', phone: '9876502102', ownerUserId: agentB.id });
  }, 120_000);

  afterAll(async () => {
    await api?.app.close();
  });

  async function acceptInvite(slug: string, teamName: string, fullName: string): Promise<Teammate> {
    const email = `${slug}.${suffix}@vaani.test`;
    const invited = await mutate(owner.agent, '/api/v1/orgs/invitations').send({
      email,
      roleKey: 'agent',
      teamName,
    });
    expect(invited.status).toBe(201);
    const jar = freshAgent(api);
    const accepted = await mutate(jar, '/api/v1/public/invitations/accept').send({
      token: latestToken(api, email, 'invitation'),
      fullName,
      password: PASSWORD,
    });
    expect(accepted.status).toBe(200);
    return { jar, id: (accepted.body as AuthResponse).user.id };
  }

  async function createLead(input: {
    name: string;
    phone: string;
    ownerUserId?: string | null;
  }): Promise<LeadDetail> {
    const response = await mutate(owner.agent, '/api/v1/leads').send(input);
    expect(response.status).toBe(201);
    return response.body as LeadDetail;
  }

  async function listTasks(jar: CookieAgent, query = ''): Promise<TaskRow[]> {
    const response = await jar.get(`/api/v1/tasks${query}`);
    if (response.status !== 200) {
      throw new Error(`task list failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
    return response.body as TaskRow[];
  }

  function patchTask(jar: CookieAgent, taskId: string) {
    return jar.patch(`/api/v1/tasks/${taskId}`).set('x-csrf-token', csrfOf(jar));
  }

  it('creates a task for self and for a teammate who can see it', async () => {
    const own = await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Send the revised quotation',
      dueAt: inDays(1),
      priority: 'high',
    });
    expect(own.status).toBe(201);
    const ownTask = own.body as TaskRow;
    expect(ownTask).toMatchObject({
      title: 'Send the revised quotation',
      status: 'open',
      priority: 'high',
      assignedUserId: agentA.id,
      createdByName: 'Asha Verma',
    });
    expect(ownTask.completedAt).toBeNull();

    const assigned = await mutate(owner.agent, '/api/v1/tasks').send({
      leadId: leadA.id,
      title: 'Confirm the site visit',
      dueAt: inDays(0, 17),
      assignedUserId: agentA.id,
    });
    expect(assigned.status).toBe(201);
    expect((assigned.body as TaskRow).leadName).toBe('Ananya Rao');

    const mine = await listTasks(agentA.jar);
    expect(mine.map((task) => task.title).sort()).toEqual(
      ['Confirm the site visit', 'Send the revised quotation'].sort(),
    );

    const audit = await adminQuery<{ summary: string }>(
      `SELECT summary FROM audit_logs
       WHERE organization_id = $1 AND action = 'task.created'
       ORDER BY created_at DESC LIMIT 1`,
      [owner.org.id],
    );
    expect(audit[0]?.summary).toBe('Task created');
  });

  it('completing and reopening a task keeps one row and records closed time', async () => {
    const created = await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Call back about parking',
      dueAt: inDays(2),
    });
    const task = created.body as TaskRow;

    const done = await patchTask(agentA.jar, task.id).send({
      status: 'done',
    });
    expect(done.status).toBe(200);
    const completed = done.body as TaskRow;
    expect(completed.status).toBe('done');
    expect(completed.completedAt).not.toBeNull();

    const reopened = await patchTask(agentA.jar, task.id).send({
      status: 'open',
    });
    expect(reopened.status).toBe(200);
    expect((reopened.body as TaskRow).completedAt).toBeNull();

    const rows = await adminQuery<{ n: number }>(
      'SELECT count(*)::int AS n FROM tasks WHERE id = $1',
      [task.id],
    );
    expect(rows[0]?.n).toBe(1);

    const actions = await adminQuery<{ action: string }>(
      `SELECT action FROM audit_logs
       WHERE organization_id = $1 AND entity_id = $2
       ORDER BY created_at ASC`,
      [owner.org.id, task.id],
    );
    expect(actions.map((row) => row.action)).toEqual([
      'task.created',
      'task.completed',
      'task.reopened',
    ]);
  });

  it('hides a task from another agent and from another workspace', async () => {
    const created = await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Private follow-up',
      dueAt: inDays(3),
    });
    const task = created.body as TaskRow;

    expect(await listTasks(agentB.jar)).toHaveLength(0);

    const agentEdit = await patchTask(agentB.jar, task.id).send({
      title: 'Hijacked',
    });
    expect(agentEdit.status).toBe(404);

    const strangerList = await listTasks(stranger.agent);
    expect(strangerList).toHaveLength(0);
    const strangerEdit = await patchTask(stranger.agent, task.id).send({
      title: 'Cross tenant',
    });
    expect(strangerEdit.status).toBe(404);

    const ownerSeesAll = await listTasks(owner.agent);
    expect(ownerSeesAll.some((row) => row.id === task.id)).toBe(true);
  });

  it('refuses assignment across members without leads.assign and rejects unknown assignees', async () => {
    const denied = await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Not mine to give',
      dueAt: inDays(1),
      assignedUserId: agentB.id,
    });
    expect(denied.status).toBe(403);

    const unknown = await mutate(owner.agent, '/api/v1/tasks').send({
      title: 'Nobody',
      dueAt: inDays(1),
      assignedUserId: randomUUID(),
    });
    expect(unknown.status).toBe(422);

    const empty = await mutate(agentA.jar, '/api/v1/tasks').send({ dueAt: inDays(1) });
    expect(empty.status).toBe(422);

    const created = await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Editable',
      dueAt: inDays(1),
    });
    const noChange = await patchTask(agentA.jar, created.body.id).send({});
    expect(noChange.status).toBe(422);
  });

  it('scopes a lead-linked task to the lead the caller can see', async () => {
    const denied = await mutate(agentA.jar, '/api/v1/tasks').send({
      leadId: leadB.id,
      title: 'Cannot add this to Bilal’s lead',
      dueAt: inDays(1),
    });
    expect(denied.status).toBe(404);

    const allowed = await mutate(owner.agent, '/api/v1/tasks').send({
      leadId: leadB.id,
      title: 'Manager task on Bilal’s lead',
      dueAt: inDays(1),
      assignedUserId: agentB.id,
    });
    expect(allowed.status).toBe(201);

    const onLead = await listTasks(agentB.jar, `?leadId=${leadB.id}`);
    expect(onLead).toHaveLength(1);
    expect(onLead[0]?.title).toBe('Manager task on Bilal’s lead');

    const otherLead = await listTasks(agentB.jar, `?leadId=${leadA.id}`);
    expect(otherLead).toHaveLength(0);
  });

  it('surfaces due tasks on My Day with overdue and today buckets', async () => {
    await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Overdue task',
      dueAt: inDays(-2),
    });
    await mutate(agentA.jar, '/api/v1/tasks').send({
      title: 'Today task',
      dueAt: inDays(0, 9),
    });

    const myDay = await agentA.jar.get('/api/v1/dashboards/my-day');
    expect(myDay.status).toBe(200);
    const data = myDay.body as MyDayDashboard;
    const byTitle = new Map(data.tasks.map((task) => [task.title, task]));
    expect(byTitle.get('Overdue task')?.bucket).toBe('overdue');
    expect(byTitle.get('Today task')?.bucket).toBe('due_today');
    expect(data.taskCounts.overdue).toBeGreaterThanOrEqual(1);
    expect(data.taskCounts.dueToday).toBeGreaterThanOrEqual(1);
  });
});
