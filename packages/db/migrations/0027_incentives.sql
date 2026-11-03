-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 6B: versioned incentive rules, metrics only.
--
-- A rule is a named metric and a set of slabs. Its definition is immutable once
-- written: changing the slabs inserts a new version with an effective date, so
-- a period always explains itself against the version that covered it. The rule
-- row itself carries only the name, description and on/off switch.
--
-- Nothing here moves money. A preview is computed on request from calls and
-- leads; there is no ledger, invoice or payout table, and this schema deliberately
-- does not create one.
--
-- `leads.won_at` is added so "won in this period" means when the lead was won,
-- not when it was last edited. The trigger keeps it stable once a lead is won.

ALTER TABLE leads ADD COLUMN won_at timestamptz;

UPDATE leads SET won_at = updated_at WHERE status = 'won' AND won_at IS NULL;

CREATE OR REPLACE FUNCTION set_lead_won_at() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'won' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'won') THEN
    NEW.won_at := now();
  ELSIF NEW.status <> 'won' THEN
    NEW.won_at := NULL;
  ELSE
    NEW.won_at := COALESCE(NEW.won_at, OLD.won_at);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER leads_set_won_at BEFORE INSERT OR UPDATE OF status ON leads
  FOR EACH ROW EXECUTE FUNCTION set_lead_won_at();

CREATE INDEX leads_org_won_at_idx
  ON leads (organization_id, won_at)
  WHERE won_at IS NOT NULL;

CREATE TABLE incentive_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text CHECK (description IS NULL OR length(description) <= 400),
  metric text NOT NULL CHECK (metric IN ('connected_calls', 'talk_minutes', 'won_leads')),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incentive_rules_org_id_uidx UNIQUE (organization_id, id)
);

CREATE INDEX incentive_rules_org_active_idx ON incentive_rules (organization_id, is_active);

CREATE TRIGGER incentive_rules_set_updated_at BEFORE UPDATE ON incentive_rules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE incentive_rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  tiers jsonb NOT NULL CHECK (
    jsonb_typeof(tiers) = 'array'
    AND jsonb_array_length(tiers) BETWEEN 1 AND 6
  ),
  cap_inr numeric(12, 2) CHECK (cap_inr IS NULL OR cap_inr >= 0),
  effective_from date NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incentive_rule_versions_rule_version_uidx UNIQUE (rule_id, version),
  CONSTRAINT incentive_rule_versions_rule_tenant FOREIGN KEY (organization_id, rule_id)
    REFERENCES incentive_rules (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX incentive_rule_versions_rule_idx
  ON incentive_rule_versions (organization_id, rule_id, version DESC);

ALTER TABLE incentive_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE incentive_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE incentive_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE incentive_rule_versions FORCE ROW LEVEL SECURITY;

CREATE POLICY incentive_rules_select ON incentive_rules FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY incentive_rules_insert ON incentive_rules FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());
CREATE POLICY incentive_rules_update ON incentive_rules FOR UPDATE TO vaani_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

CREATE POLICY incentive_rule_versions_select ON incentive_rule_versions FOR SELECT TO vaani_app
  USING (organization_id = app_current_org_id());
CREATE POLICY incentive_rule_versions_insert ON incentive_rule_versions FOR INSERT TO vaani_app
  WITH CHECK (organization_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON incentive_rules TO vaani_app;
GRANT SELECT, INSERT ON incentive_rule_versions TO vaani_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
