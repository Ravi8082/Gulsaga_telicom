-- Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
-- SPDX-License-Identifier: UNLICENSED
--
-- A preview has to survive until the operator commits it, and the commit must
-- not trust the browser to resend the file. Store the validated, normalised
-- rows (never the raw upload) plus the two choices made during preview.

ALTER TABLE lead_imports
  ADD COLUMN rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN default_source text NOT NULL DEFAULT 'csv_import'
    CHECK (default_source IN (
      'website_form', 'csv_import', 'meta_lead_ads', 'google_lead_forms',
      'indiamart', 'justdial', 'manual', 'api'
    )),
  ADD COLUMN assign_to uuid REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE lead_imports
  ADD CONSTRAINT lead_imports_rows_is_array CHECK (jsonb_typeof(rows) = 'array');
