# Vaani CRM — Architecture

Phase 1 (foundation), the Phase 2 vertical slice (leads, pipeline, CSV import, outbound webhooks), the
Phase 3 calling core (calls, consented recordings, My Day, Team and Operations, the Android app) and Phase 4A
(pluggable recording storage with retention, Redis throttling, the BullMQ sweep, CSP and cookie enforcement).
Everything described here exists in this repository and is covered by the tests named in
[docs/phase-1-report.md](phase-1-report.md), [docs/phase-2-report.md](phase-2-report.md),
[docs/phase-3-report.md](phase-3-report.md) and [docs/phase-4-report.md](phase-4-report.md). Features that are
deliberately absent are listed at the end so nobody mistakes a folder for a capability.

## 1. Repository layout

npm workspaces, strict TypeScript everywhere, no framework-generated ORM artefacts.

| Workspace         | Name            | Purpose                                                                                                                                                                                                                                    |
| ----------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api`        | `@vaani/api`    | NestJS 11 HTTP API. Auth, organisations, members, invitations, audit log, public forms, leads, pipelines, CSV imports, webhooks, calls, recordings, dashboards, devices, health.                                                           |
| `apps/web`        | `@vaani/web`    | Next.js 15 App Router. Public site, auth and onboarding, app shell, leads, pipeline, import, My Day, Team, Operations.                                                                                                                     |
| `apps/android`    | `com.vaani.crm` | Native Kotlin/Compose agent app: My Day, one-tap dial, wrap-up, call-log sync, recording upload, Team, Operations.                                                                                                                         |
| `packages/shared` | `@vaani/shared` | Zod schemas, permission matrix, plan catalogue, Indian phone normalisation, call constants, copy constants. Browser + server + Android contract.                                                                                           |
| `packages/db`     | `@vaani/db`     | SQL migrations, migrate/seed scripts, RLS tests.                                                                                                                                                                                           |
| `scripts/`        | —               | `dev-db.mjs` (embedded PostgreSQL), `db-query.mjs` (`npm run db:query`, table browser over `ADMIN_DATABASE_URL`), `ci-db-prepare.mjs` (CI PostgreSQL 16 gate), `check-licenses.mjs` (licence gate), `add-headers.mjs` (copyright headers). |

`apps/api` runs with a global prefix of `api/v1` ([main.ts:34](../apps/api/src/main.ts#L34)). There is
no REST resource outside that prefix except the two health endpoints, which are also under it
(`/api/v1/healthz`, `/api/v1/readyz`).

## 2. Request lifecycle (API)

```
Request
  └─ RequestContextMiddleware        assigns requestId, emits the single "request" log line on finish
      └─ AuthGuard                   verifies the vaani_at cookie JWT or an Authorization: Bearer token
          └─ AppThrottlerGuard       RATE_LIMIT_PER_MINUTE per signed-in agent (IP until there is one), per-route overrides
              └─ PermissionsGuard    @RequirePermissions(...) all-of, @RequireAnyPermissions(...) any-of
                  └─ CsrfGuard       Origin allow-list, then double-submit token for cookie mutations
                      └─ ZodValidationPipe   parses the body with a @vaani/shared schema
                          └─ Service         DbService.withTenant / withIdentity
  Any thrown AppError → AllExceptionsFilter → { requestId, code, message } with the HTTP status
```

Guard order is declared in [app.module.ts:32-38](../apps/api/src/app.module.ts#L32-L38) and matters:

- `PermissionsGuard` throws `401` when there is no session and `403 NO_ACTIVE_ORG` when the session has
  no active organization ([decorators.ts:45-63](../apps/api/src/common/decorators.ts#L45-L63)).
- `CsrfGuard` returns early for safe methods, and `if (!request.auth) return true` before checking the
  CSRF header ([csrf.guard.ts:22-41](../apps/api/src/common/csrf.guard.ts#L22-L41)). So the `x-csrf-token`
  header is only demanded from a browser that already holds a valid session cookie, while the **Origin**
  check applies to every mutating request, signed in or not. This is why `POST /auth/register` works
  without a CSRF token but a second call with a session cookie would not.

## 3. Data model

26 tables across 14 migrations in [packages/db/migrations](../packages/db/migrations).

| Group    | Tables                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Identity | `users`, `sessions`, `auth_tokens`, `device_push_tokens`                                                                               |
| Tenancy  | `organizations`, `teams`, `roles`, `permissions`, `role_permissions`, `organization_members`, `invitations`, `data_retention_policies` |
| Audit    | `audit_logs`                                                                                                                           |
| Billing  | `subscription_plans`, `subscriptions`                                                                                                  |
| Public   | `demo_requests`, `contact_messages`                                                                                                    |
| Sales    | `pipelines`, `pipeline_stages`, `leads`, `lead_activities`, `lead_imports`, `webhook_endpoints`, `webhook_deliveries`                  |
| Calling  | `calls`, `call_recordings`                                                                                                             |

RLS is `ENABLE`d **and** `FORCE`d on the 20 tenant-scoped tables: the 10 above plus the seven sales tables
([0006_rls.sql](../packages/db/migrations/0006_rls.sql),
[0010_leads_rls.sql](../packages/db/migrations/0010_leads_rls.sql)) and the three Phase 3 tables
([0013_calls_rls.sql](../packages/db/migrations/0013_calls_rls.sql)). `sessions`, `auth_tokens`,
`permissions`, `subscription_plans`, `demo_requests` and `contact_messages` are not tenant tables and have
no policies.

Every organization gets one default pipeline (`Sales pipeline`, six stages: New → Contacted → Qualified →
Proposal sent → Won → Lost) when it is created
([org.service.ts:262-276](../apps/api/src/orgs/org.service.ts#L262-L276)); the seed script does the same for
demo organizations. Stage category decides the lead status: moving to a `won` or `lost` stage sets
`status` accordingly.

Lead row visibility is **not** a database policy. The API resolves `own` / `team` / `all` from the caller's
permissions ([lead-access.ts:27-60](../apps/api/src/leads/lead-access.ts#L27-L60)) and appends that predicate
to every lead query. The database still guarantees tenant isolation, which is the boundary that must never
depend on application code.

Three tables are append-only by grant: `lead_activities` and `webhook_deliveries` have `SELECT, INSERT` only,
`calls` has `SELECT, INSERT, UPDATE` (wrap-ups are corrected after the fact) and no DELETE, and `audit_logs`
keeps its Phase 1 restriction. Import batches are mutable because preview → commit updates one row; the
original file is never stored, only the normalized candidate rows in `lead_imports.rows`
([0011_import_batches.sql](../packages/db/migrations/0011_import_batches.sql)).

`calls` has a composite foreign key `(organization_id, lead_id)` to `leads (organization_id, id)`, so even
a missed application check cannot attach a call to another tenant's lead. `call_recordings` and
`device_push_tokens` carry the same organization column and policy. The call-log sync path deliberately
never writes a row for a number that does not match one of the caller's own leads — the API counts it as
`discarded` and the number is not placed in the audit metadata, the request log or the database
([calls.service.ts:400-540](../apps/api/src/calls/calls.service.ts#L400-L540)). Every entry lands in exactly
one of the five counters, so `matched + discarded + duplicates + invalid + failed = received`; `invalid` is
an entry whose start time is in the future or older than the 90-day window, reported per entry with a
`time_future`/`time_too_old` reason.

### Recording storage

`StorageService` picks one `RecordingDriver` from `STORAGE_DRIVER`. `local` writes under `RECORDING_DIR`
with mode `0600` and streams playback through Node; `s3` writes the same key shape
(`<org>/<call>-<uuid>.<ext>`) into a bucket and hands the client a presigned `GET` that expires after
`RECORDING_URL_TTL_SECONDS`, so bandwidth does not pass through the API. Both drivers are behind the same
three methods, so the calls module does not know which is live
([storage.service.ts](../apps/api/src/storage/storage.service.ts)).

Retention is a scheduled sweep, not a request path. Migration 0014 adds
`recordings_delete_expired(batch)` — a `SECURITY DEFINER` function, executable only by `vaani_app`, that
deletes recordings older than their own organization's `data_retention_policies.recording_days`, resets
`calls.recording_status`, and returns the storage keys so the driver can delete the files. Rows go first on
purpose: an object that outlives its row is unreachable, whereas a row that outlives its object is a promise
the player cannot keep. `npm run recordings:retention` runs it from a host cron.

The same sweep also calls `follow_up_messages_delete_expired` (migration 0016) and
`call_transcripts_delete_expired` (migration 0019), each `SECURITY DEFINER` and scoped to the
organization's own `message_days` / `transcript_days`. Deleting an expired transcript also deletes its
derived `call_insights` row, so a summary cannot outlive the transcript it came from; human `qa_reviews`
are left with the call record. Each organization that loses rows gets one audit entry per data type.

### Database roles

| Role             | Used by                        | Reach                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vaani_app`      | tenant data path               | tenant tables only, through RLS policies (Phase 2 adds the seven sales tables; Phase 3 adds `calls`, `call_recordings`, `device_push_tokens`; `lead_activities`, `webhook_deliveries` and `calls` are not freely mutable — see the grants above) |
| `vaani_auth`     | identity path (login, refresh) | `users`, `sessions`, `auth_tokens`, plus narrow read policies on `organizations`, `roles`, `invitations` needed to build a session                                                                                                               |
| `vaani_platform` | reserved, unused in Phase 1    | `BYPASSRLS` — no code connects as this role                                                                                                                                                                                                      |

The split is enforced by grants in [0007_grants.sql](../packages/db/migrations/0007_grants.sql); the
identity pool physically cannot read `audit_logs`.

### The one exception to be aware of

`auth_list_user_organizations`
([0008_org_list_function.sql](../packages/db/migrations/0008_org_list_function.sql)) is
`SECURITY DEFINER`. It runs with owner privileges and therefore bypasses RLS; the membership join inside
it is the only thing restricting rows. It is used to answer "which organizations may this user switch
to", where the session organization is by definition not yet known. Treat any future change to that
function as a security change, not a convenience change.

## 4. Tenancy contract

Tenant queries go through exactly one helper
([db.service.ts](../apps/api/src/db/db.service.ts)):

```sql
BEGIN;
SELECT set_config('app.current_org_id',  $1, true);
SELECT set_config('app.current_user_id', $2, true);
-- ...statements...
COMMIT;
```

`set_config(..., true)` is transaction-local, so a pooled connection cannot leak a tenant context into
the next request. The GUC readers are `nullif(current_setting(...), '')::uuid`
([0001_roles_and_helpers.sql:35](../packages/db/migrations/0001_roles_and_helpers.sql#L35)), which means
a missing context yields `NULL`, and `org_id = NULL` is never true — the design is **fail closed**. An
unauthenticated query against a tenant table returns zero rows rather than everything.

Identity queries use `withIdentity` / `identityQuery` on the second pool and carry no tenant context.

Lead queries additionally carry the caller's row scope (`own` / `team` / `all`) as a SQL predicate built in
one place, [lead-access.ts](../apps/api/src/leads/lead-access.ts). `team` means "owned by me **or** sitting on
a team I am an active member of"; membership is read from `organization_members` inside the same tenant
transaction, so a stale permission list cannot widen the query.

Calls use the same idea in [call-access.ts](../apps/api/src/calls/call-access.ts): the caller's
`calls.view.*` permission decides whether they see their own calls, their team's calls or the whole
workspace. Writes are narrower than reads — a create is accepted only for a lead the caller can already
see, and an update or recording upload is accepted only for a call whose `agent_user_id` is the caller.
Recording downloads follow the read scope and are audited.

CSV import follows the same contract in two steps: `POST /imports/preview` validates and stores the
normalized rows on a `lead_imports` row (`status = 'preview'`), and `POST /imports/:id/commit` re-reads that
row `FOR UPDATE` inside one tenant transaction, inserting leads with
`ON CONFLICT (organization_id, phone_e164) DO NOTHING`. The browser never resends the file at commit time.

## 5. Frontend

- Route groups: `(auth)` holds login, register, verify-email, forgot/reset password and the invitation
  accept page; `(app)` holds the signed-in shell (overview, onboarding, members, roles, audit, plan,
  settings, leads, pipeline, import). Public marketing lives outside both groups: home, features, pricing,
  use-cases, integrations, security, help, contact, demo, and `legal/*`.
- Phase 2 screens: `/app/leads` (metrics strip, filters, paginated table, add-lead panel),
  `/app/leads/[id]` (timeline, log-activity form, stage/priority/owner editors, deal value, follow-up,
  archive/restore), `/app/pipeline` (one column per stage, per-card stage moves) and `/app/import`
  (browser CSV parse → preview → commit). Each is permission-gated with `StateDenied` when the caller holds
  none of `leads.view.own|team|all`.
- Phase 3 screens: `/app` is My Day (today's queue, overdue follow-ups, agent call metrics, recent calls);
  `/app/team` shows per-member open leads, due/overdue follow-ups, calls, connect rate and talk time;
  `/app/operations` shows the funnel, source mix and call volume for a selectable window. Access follows
  the same permissions as the API (`org.view`; `reports.view` or `calls.view.team`; both `reports.view`
  and `calls.view.all`).
- The sidebar marks call queue, follow-ups, tasks, conversations, quotations, incentives, performance and
  AI coach as **Coming soon** rather than linking to empty pages
  ([app-shell.tsx](../apps/web/src/components/app/app-shell.tsx)).
- **There is no `middleware.ts`.** `/app/*` is guarded client-side by
  [session.ts](../apps/web/src/lib/session.ts), which reads `/auth/me` and redirects on 401. The API
  guards are the real boundary; the web guard exists to avoid a flash of an empty dashboard.
- All HTTP goes through [lib/api.ts](../apps/web/src/lib/api.ts), which attaches the `x-csrf-token`
  header copied from the non-httpOnly `vaani_csrf` cookie on mutating calls.
- Server state is TanStack Query; there is no client-side store duplicating database state.
- Design system: tokens are CSS custom properties in
  [globals.css](../apps/web/src/app/globals.css) mapped to semantic Tailwind names (`paper`, `raised`,
  `ink`, `muted`, `line`, `accent`, `warm`, `danger`) in
  [tailwind.config.ts](../apps/web/tailwind.config.ts). Radix is used for the interactive primitives
  (accordion, dialog, dropdown-menu, label, switch, toast). Fonts are Inter and Fraunces, both OFL-1.1,
  with licence texts in [licenses/](../licenses).
- Locale: English/Hindi switch writes a cookie read on the server; strings live in
  [public-copy.ts](../apps/web/src/lib/public-copy.ts) and `@vaani/shared`'s i18n map. Only public-site
  and role/plan labels have Hindi copy; the app screens are English.
- PII before hydration: credential and personal inputs deliberately have **no `name` attribute**; values
  are read by `id` through `form.elements` ([lib/form-values.ts](../apps/web/src/lib/form-values.ts)).
  Extending this to a Next.js `metadata`-driven autofill allow-list is still open work.

### Android app

`apps/android` is a single-module Kotlin app (`com.vaani.crm`, minSdk 26, target 36) using Compose,
Navigation, WorkManager, OkHttp and kotlinx.serialization. It shares no code with the web app; the API is
the contract. Base URL comes from the `vaaniApiBase` Gradle property, default
`http://10.0.2.2:3001/api/v1` (the emulator's host loopback), and cleartext is permitted only for that
host plus `localhost`/`127.0.0.1` in the debug manifest.

- **Session.** Bearer access + refresh tokens are stored in `EncryptedSharedPreferences`. A `401` clears
  the session and returns to login; refresh rotates the pair and the server revokes the old refresh token.
- **Calling.** A queue card launches `ACTION_DIAL` with the lead's E.164 number — the app does not place
  the call itself and cannot record cellular audio. The active-call card stays on screen until the agent
  opens the wrap-up sheet.
- **Wrap-up.** Outcome, disposition, notes and next follow-up are queued as a `PendingWrapUp` with a stable
  `clientCallId` (`android-<uuid>`). A successful POST clears it; an `IOException`, `5xx` or `429` keeps it
  and shows "N wrap-ups waiting"; a `4xx` payload is dropped rather than retried forever.
- **Wrap-up editing.** My Day lists the agent's own calls logged today (`GET /calls?from&to&sort=recent`)
  and each row opens `CallEditSheet`, which PATCHes outcome, disposition, notes and next follow-up. The
  sheet always sends all four keys, so a cleared note arrives as `""` and a removed reminder as `null`;
  duration is not editable there because the device call log owns it.
- **Call-log sync.** `CallLogScanner` reads `CallLog.Calls` under `READ_CALL_LOG` for the window since the
  last sync (the first sync looks back 30 days, later runs overlap by one day) and sends those entries.
  Matching happens **on the server**, against the caller's leads: anything else is counted as discarded
  and never stored. De-duplication is the server's `client_call_id` unique index. My Day and Account show
  the server's disjoint counters (Recorded, Discarded, Duplicates, Skipped, failed) and the last sync time.
- **Work.** `CallLogSyncWorker` runs periodically (6 h) and one-time with a network constraint. My Day also
  flushes pending wrap-ups after a successful load and on "Sync now".
- **Push.** `PushRegistrar` registers an FCM token when Firebase is configured; without
  `google-services.json` the app reports that push is not configured. Local follow-up reminders use
  `NotificationManager`.

## 6. Shared contracts

`@vaani/shared` is imported by the API, the web app **and** the DB seed script, so a permission key,
plan code or schema shape cannot drift between tiers. Notable pieces:

- [permissions.ts](../packages/shared/src/permissions.ts) — 29 permission keys, 6 system roles, the role
  → permission matrix, labels (en/hi) and `ASSIGNABLE_ROLES`. `owner` receives all 29; `admin` and
  `manager` receive every operational key; `team_lead` receives all calls keys except `calls.view.all`;
  `agent` receives `calls.log`, `calls.view.own`, `recordings.upload`, `recordings.listen` and
  `follow_ups.send`; `qa_reviewer` receives `calls.view.all`, `calls.analyse`, `recordings.listen` and
  `qa.review`. Campaign management is owner/admin/manager only, because distributing leads crosses the
  team boundary.
- [plans.ts](../packages/shared/src/plans.ts) — ₹ INR plan catalogue used by pricing pages and
  `GET /public/plans`.
- [phone.ts](../packages/shared/src/phone.ts) — Indian mobile normalisation (strip separators, `+91`/`0`
  prefixes, 10-digit validation); the same function gates lead create/update and CSV import.
- [schemas.ts](../packages/shared/src/schemas.ts) — every request body the API accepts, including
  `createLeadSchema`, `updateLeadSchema`, `leadListQuerySchema`, `moveLeadStageSchema`, `assignLeadSchema`,
  `logActivitySchema`, `importRowsSchema` (max 2000 rows), `createWebhookSchema`, `createCallSchema`,
  `updateCallSchema`, `callLogSyncSchema`, `callListQuerySchema`, `registerPushTokenSchema`,
  `operationsQuerySchema`, `sendFollowUpSchema`, `followUpListQuerySchema`, `createCampaignSchema`,
  `campaignActionSchema` and `qaReviewSchema`.
- [constants.ts](../packages/shared/src/constants.ts) — default pipeline stages, lead statuses, priorities,
  outcomes, source keys, follow-up channels, campaign statuses/assignment modes, call
  directions/sources/recording states, call sentiments, transcript languages and the fixed six-item QA
  rubric, with their labels.

`roles.manage`, `leads.export`, `qa.review`, `reports.view` (dashboards only today), `integrations.manage`
(webhooks only), `api_keys.manage`, `data.export`, `data.delete` and `billing.manage` are declared in the
matrix before their full surfaces exist. `leads.*`, `follow_ups.send`, `campaigns.manage`, `calls.*`,
`recordings.*`, `integrations.manage` and `reports.view` now have endpoints; the rest are reserved names so
Phase 4 does not invent a parallel vocabulary.

### 6.1 Phase 4D and 4B tables

- `follow_up_messages` — one row per send attempt against a lead: channel, status (`sent`/`failed`),
  recipient snapshotted at send time, subject/body, provider, error code. Append-only from the app's point of
  view; only the retention sweep deletes. RLS by `organization_id`.
- `dialler_campaigns`, `campaign_agents`, `campaign_leads` — a campaign is a saved audience plus a selected
  agent list. Children are written once when the campaign starts, which is why they carry no update policy.
  Metrics are derived from `calls`, never stored counters.
- `call_transcripts`, `call_insights`, `qa_reviews` — one row each per call, unique on
  `(organization_id, call_id)`. The transcript and insight are provider output (the stub today); the QA
  review is human input with a six-item checklist and a 0–100 score. All three are `ENABLE` + `FORCE` RLS
  and reference `calls(organization_id, id)` with a composite foreign key, so a row cannot cross tenants.
  Migration 0019 sweeps transcripts and derived insights past `transcript_days`; QA reviews stay with the
  call.

## 7. Tooling and environment

- `npm run db:up` starts an **embedded PostgreSQL 17.10** on `DEV_DB_PORT` (default 55432) so a machine
  without Docker can still run everything ([scripts/dev-db.mjs](../scripts/dev-db.mjs)). Its data directory
  is `DEV_DB_DATA_DIR` (`~/VaaniData/pgdata` by default) — deliberately outside the repository, so deleting
  or re-cloning the project cannot destroy the databases. Deployment targets `postgres:16-alpine`, and CI
  runs the migration, RLS and API gates against a real `postgres:16-alpine` service container that
  [scripts/ci-db-prepare.mjs](../scripts/ci-db-prepare.mjs) refuses to accept at any other major version.
  The local cluster is not downgraded to 16 because a PG17 data directory cannot be opened by PG16 — the
  version proof belongs in CI, not in a risky migration of a developer's data.
- `packages/db/scripts/migrate.mjs` applies migrations in filename order inside a transaction and records
  them in a `schema_migrations` table; `--reset` drops and re-applies. `seed.mjs` is idempotent
  (`ON CONFLICT`); reference data always seeds, demo data only when `VAANI_DEMO_PASSWORD` is set and
  `NODE_ENV` is not production (`--demo` overrides the latter). No password has a fallback anywhere:
  `db:up` needs `DEV_DB_ADMIN_PASSWORD` and migrations need `DEV_DB_APP_PASSWORD` / `DEV_DB_AUTH_PASSWORD`.
- The licence gate ([scripts/check-licenses.mjs](../scripts/check-licenses.mjs)) walks `node_modules`
  including scoped folders, allows MIT/MIT-0/ISC/BSD-2/BSD-3/0BSD/Apache-2.0/OFL-1.1, and fails otherwise
  unless a matching entry in [license-exceptions.json](../license-exceptions.json) declares `devOnly`
  and a future expiry. See [DEPENDENCIES.md](../DEPENDENCIES.md).
- CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) runs typecheck → tests → format check →
  build → licence gate, then builds both Docker images, then `npm audit` (advisory only). A separate
  `android` job sets up JDK 17 and the Android SDK, runs `:app:testDebugUnitTest`, `:app:assembleDebug`
  and `:app:checkLicenses`, and uploads the debug APK. The Android licence gate checks the release runtime
  and debug unit-test classpaths against the approved set; its three coordinate exceptions are documented
  in [apps/android/app/build.gradle.kts](../apps/android/app/build.gradle.kts) and in the Phase 3 report.

## 8. Not built yet (Phase 4+)

No real AI provider (transcription, summaries and QA scorecards exist but analysis stays off until one is
configured), no WhatsApp or SMS sending, no Gmail/Microsoft reply sync, no cloud telephony or SIP, no
tasks/reminders as first-class records, no inbound lead API or API keys, no tenant-wide data export or
right-to-erasure workflow, no billing checkout, no 2FA/SSO, no push delivery configuration (the API stores
FCM tokens but no Firebase project exists), and no Android on-device call recording. Webhook delivery is still
in-process and best effort.

Email has two transports: `file` writes JSON into `var/mailbox` for development, `smtp` relays real
messages. Production refuses `file`, and an unreachable or rejecting relay stops the API at startup. A
failed send is logged with an error code and is not retried.

Recordings moved out of that list in Phase 4A: `STORAGE_DRIVER=s3` puts them in an S3-compatible bucket
(AWS S3 or Cloudflare R2), playback can be a short signed URL, and `npm run recordings:retention` purges
files past each organization's `data_retention_policies.recording_days`. `local` remains the default driver.

Webhook endpoints can be created, listed and deleted through the API, but there is **no web UI** for them and
no endpoint that lists `webhook_deliveries`; the delivery table is read directly in SQL today. There is no
retry queue, no signature rotation and no automatic disabling after repeated failures.

`REDIS_URL` is opt-in and switches on two things that stay inert while it is empty: the throttle counters move
from this process to Redis ([redis.ts](../apps/api/src/common/redis.ts), so replicas share one budget), and the
recording sweep becomes a BullMQ job scheduler plus worker inside the API process
([retention.queue.ts](../apps/api/src/queue/retention.queue.ts)), upserted under the fixed id
`retention-sweep` so restarts and extra replicas cannot stack crons. `npm run recordings:retention` remains
the manual path and the only one that works without Redis. Only one queue exists today; webhook retries and
imports are still in-process.
