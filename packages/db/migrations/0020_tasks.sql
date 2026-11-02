-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 5A: tasks and reminders as first-class records.
--
-- A task is a deliberate piece of work with an owner and a due time. It is not
-- an activity: activities are the append-only record of what happened, tasks are
-- what still has to happen. A task may point at a lead, or stand alone for
-- internal work ("renew the office lease").
--
-- The composite foreign key keeps a task inside its own organization: a task in
-- org A cannot reference org B's lead even if the application had a bug.
--
-- RLS follows the same shape as every other tenant table: ENABLE + FORCE and a
-- check on app_current_org_id(). UPDATE is granted (status and due date change);
-- DELETE is not, because cancelling is a status, not a deletion. Tenant erasure
-- goes through the audited data-removal path rather than a row delete.

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  lead_id uuid,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  due_at timestamptz NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  assigned_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tasks_lead_tenant FOREIGN KEY (organization_id, lead_id)
    REFERENCES leads (organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX tasks_org_id_uidx ON tasks (organization_id, id);
CREATE INDEX tasks_assignee_due_idx
  ON tasks (organization_id, assigned_user_id, status, due_at);
CREATE INDEX tasks_lead_idx ON tasks (organization_id, lead_id, status, due_at);
CREATE INDEX tasks_due_idx ON tasks (organization_id, status, due_at);

CREATE TRIGGER tasks_set_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

CREATE POLICY tasks_select ON tasks FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY tasks_insert ON tasks FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY tasks_update ON tasks FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON tasks TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
