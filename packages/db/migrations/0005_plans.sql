-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Plan catalogue and trial subscriptions. Checkout, invoices and metering
-- ship in Phase 7; the rows here keep the public pricing page and org trial
-- record consistent.

CREATE TABLE subscription_plans (
  key text PRIMARY KEY,
  name text NOT NULL,
  tagline text NOT NULL,
  price_monthly_per_seat_inr integer CHECK (price_monthly_per_seat_inr IS NULL OR price_monthly_per_seat_inr >= 0),
  price_annual_per_seat_inr integer CHECK (price_annual_per_seat_inr IS NULL OR price_annual_per_seat_inr >= 0),
  min_seats integer NOT NULL CHECK (min_seats >= 1),
  max_seats integer CHECK (max_seats IS NULL OR max_seats >= min_seats),
  ai_minutes_per_seat integer NOT NULL DEFAULT 0 CHECK (ai_minutes_per_seat >= 0),
  whatsapp_messages_per_seat integer NOT NULL DEFAULT 0 CHECK (whatsapp_messages_per_seat >= 0),
  storage_gb integer NOT NULL DEFAULT 5 CHECK (storage_gb >= 0),
  api_access boolean NOT NULL DEFAULT false,
  sso boolean NOT NULL DEFAULT false,
  includes jsonb NOT NULL DEFAULT '[]'::jsonb,
  highlighted boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL
);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES organizations (id) ON DELETE CASCADE,
  plan_key text NOT NULL REFERENCES subscription_plans (key),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')),
  seats integer NOT NULL CHECK (seats >= 1),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER subscriptions_set_updated_at BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
