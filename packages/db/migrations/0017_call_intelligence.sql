-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- Phase 4B: call transcripts, AI insights and QA scorecards. One row per call in
-- each table; re-running an analysis replaces the previous output, and a QA
-- reviewer can revise their score. Nothing here is generated unless an operator
-- configures a provider, and the demo stub is refused in production.

CREATE TABLE call_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  call_id uuid NOT NULL,
  provider varchar(40) NOT NULL,
  language varchar(10) NOT NULL DEFAULT 'en-IN',
  transcript text NOT NULL CHECK (char_length(transcript) BETWEEN 1 AND 50000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, call_id),
  CONSTRAINT call_transcripts_call_fk
    FOREIGN KEY (organization_id, call_id) REFERENCES calls (organization_id, id)
    ON DELETE CASCADE
);

CREATE TABLE call_insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  call_id uuid NOT NULL,
  provider varchar(40) NOT NULL,
  model varchar(60) NOT NULL,
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 2000),
  suggested_disposition varchar(80)
    CHECK (suggested_disposition IS NULL OR length(btrim(suggested_disposition)) BETWEEN 1 AND 80),
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  score integer CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, call_id),
  CONSTRAINT call_insights_call_fk
    FOREIGN KEY (organization_id, call_id) REFERENCES calls (organization_id, id)
    ON DELETE CASCADE
);

CREATE TABLE qa_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  call_id uuid NOT NULL,
  reviewer_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  checklist jsonb NOT NULL CHECK (jsonb_typeof(checklist) = 'array'),
  notes text CHECK (notes IS NULL OR length(notes) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, call_id),
  CONSTRAINT qa_reviews_call_fk
    FOREIGN KEY (organization_id, call_id) REFERENCES calls (organization_id, id)
    ON DELETE CASCADE
);

CREATE INDEX call_transcripts_created_idx ON call_transcripts (organization_id, created_at DESC);
CREATE INDEX call_insights_created_idx ON call_insights (organization_id, created_at DESC);
CREATE INDEX qa_reviews_reviewer_idx ON qa_reviews (organization_id, reviewer_user_id, created_at DESC);
