# Vaani CRM — Architecture

Phase 1 (foundation), the Phase 2 vertical slice (leads, pipeline, CSV import, outbound webhooks), the
Phase 3 calling core (calls, consented recordings, My Day, Team and Operations, the Android app), Phase 4
(pluggable recording storage with retention, Redis throttling, the BullMQ sweep, CSP and cookie enforcement,
follow-up messages, dialler campaigns, call intelligence behind a provider seam), Phase 5 (tasks and
reminders, tenant API keys, organization data export with the right-to-erasure queue, durable webhook
delivery) and Phase 6 (hosted lead forms with a public inbound endpoint, versioned incentive estimates,
webhook secret rotation with the delivery queue in Settings, signing secrets encrypted at rest, and the
Android Tasks tab). Everything described here exists in this repository and is covered by the tests named in
[docs/phase-1-report.md](phase-1-report.md), [docs/phase-2-report.md](phase-2-report.md),
[docs/phase-3-report.md](phase-3-report.md), [docs/phase-4-report.md](phase-4-report.md),
[docs/phase-5-report.md](phase-5-report.md) and
[docs/phase-6-report.md](phase-6-report.md). Features that are deliberately absent are listed at the end so
nobody mistakes a folder for a capability.

## 1. Repository layout

npm workspaces, strict TypeScript everywhere, no framework-generated ORM artefacts.

| Workspace         | Name            | Purpose                                                                                                                                                                                                                                    |
| ----------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api`        | `@vaani/api`    | NestJS 11 HTTP API. Auth, organisations, members, invitations, audit log, public forms, leads, pipelines, CSV imports, webhooks + outbox, calls, recordings, dashboards, devices, tasks, API keys, data export/erasure, health.            |
| `apps/web`        | `@vaani/web`    | Next.js 15 App Router. Public site, auth and onboarding, app shell, leads, pipeline, import, My Day, Team, Operations, Tasks, Settings (API keys, data protection, retention).                                                             |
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
      └─ AuthGuard                   verifies the vaani_at cookie JWT, a session Bearer token, or a vka_ tenant API key
          └─ AppThrottlerGuard       RATE_LIMIT_PER_MINUTE per signed-in agent (IP until there is one), per-route overrides
              └─ PermissionsGuard    @RequirePermissions(...) all-of, @RequireAnyPermissions(...) any-of, @RequireApiScopes(...) for keys
                  └─ CsrfGuard       Origin allow-list, then double-submit token for cookie mutations
                      └─ ZodValidationPipe   parses the body with a @vaani/shared schema
                          └─ Service         DbService.withTenant / withIdentity
  Any thrown AppError → AllExceptionsFilter → { requestId, code, message } with the HTTP status
```

Guard order is declared in [app.module.ts:73-77](../apps/api/src/app.module.ts#L73-L77) and matters:

- `PermissionsGuard` throws `401` when there is no session and `403 NO_ACTIVE_ORG` when the session has
  no active organization ([decorators.ts:57-75](../apps/api/src/common/decorators.ts#L57-L75)).
- A **tenant API key** is denied everywhere except on the routes that list the scopes it holds
  (`@RequireApiScopes(...)`, [decorators.ts:33-39](../apps/api/src/common/decorators.ts#L33-L39)). Opt-in
  only: a route with no permission requirement is still closed to a key, so a new endpoint cannot
  accidentally join the public integration surface.
- `CsrfGuard` returns early for safe methods, and `if (!request.auth) return true` before checking the
  CSRF header ([csrf.guard.ts:22-41](../apps/api/src/common/csrf.guard.ts#L22-L41)). So the `x-csrf-token`
  header is only demanded from a browser that already holds a valid session cookie, while the **Origin**
  check applies to every mutating request, signed in or not. This is why `POST /auth/register` works
  without a CSRF token but a second call with a session cookie would not.

## 3. Data model

37 tables across 23 migrations in [packages/db/migrations](../packages/db/migrations).

| Group        | Tables                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Identity     | `users`, `sessions`, `auth_tokens`, `device_push_tokens`, `api_keys`                                                                   |
| Tenancy      | `organizations`, `teams`, `roles`, `permissions`, `role_permissions`, `organization_members`, `invitations`, `data_retention_policies` |
| Audit        | `audit_logs`                                                                                                                           |
| Billing      | `subscription_plans`, `subscriptions`                                                                                                  |
| Public       | `demo_requests`, `contact_messages`                                                                                                    |
| Sales        | `pipelines`, `pipeline_stages`, `leads`, `lead_activities`, `lead_imports`                                                             |
| Work         | `tasks`, `follow_up_messages`, `dialler_campaigns`, `campaign_agents`, `campaign_leads`                                                |
| Calling      | `calls`, `call_recordings`                                                                                                             |
| Intelligence | `call_transcripts`, `call_insights`, `qa_reviews`                                                                                      |
| Integration  | `webhook_endpoints`, `webhook_deliveries`, `webhook_outbox`                                                                            |
| Privacy      | `data_erasure_requests`                                                                                                                |

RLS is `ENABLE`d **and** `FORCE`d on 31 tables: every tenant-scoped table plus `users` (which is readable
only to the person it describes and to members of the same organization,
[0006_rls.sql:82-95](../packages/db/migrations/0006_rls.sql#L82-L95)). `sessions`, `auth_tokens`,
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

Four tables are append-only by grant: `lead_activities` and `webhook_deliveries` have `SELECT, INSERT` only,
`calls` has `SELECT, INSERT, UPDATE` (wrap-ups are corrected after the fact) and no DELETE, and `audit_logs`
keeps its Phase 1 restriction. `tasks`, `api_keys` and `data_erasure_requests` are also granted without
DELETE — cancelling a task is a status, revoking a key is a timestamp, and an erased lead must leave its
decision behind. Migration 0022 is the one place a hard DELETE is added to a CRM table:
`GRANT DELETE ON leads`, used only by the audited erasure path. Import batches are mutable because preview →
commit updates one row; the original file is never stored, only the normalized candidate rows in
`lead_imports.rows` ([0011_import_batches.sql](../packages/db/migrations/0011_import_batches.sql)).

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

### Durable webhook delivery

An event is written, not fired. Inside the same tenant transaction that inserts or moves a lead,
`WebhookOutboxService.enqueue()` inserts one `webhook_outbox` row per active endpoint subscribed to that
event (`lead.created`, `lead.stage_changed`, `lead.assigned`). If the lead transaction rolls back, the queue
row rolls back with it, so a receiver never hears about a lead that does not exist.

A drain (BullMQ repeatable job when `REDIS_URL` is set, otherwise a timer —
[webhook.queue.ts](../apps/api/src/queue/webhook.queue.ts)) claims a batch with the `SECURITY DEFINER`
`webhook_outbox_claim(batch, lease)` from migration 0023: `FOR UPDATE … SKIP LOCKED` plus a lease
timestamp, so two API replicas cannot send the same event, and a row left `delivering` by a process that
died is reclaimable after `WEBHOOK_LEASE_SECONDS`. Each claim increments `attempts`; on success the row is
deleted and the endpoint's `failure_count` resets, on failure the row stays with
`next_attempt_at = now() + WEBHOOK_BACKOFF_SECONDS · 2^(attempt-1)` (capped at one hour) until
`WEBHOOK_MAX_ATTEMPTS` turns it `dead` for an operator to replay from
`POST /webhooks/outbox/:id/replay`. `webhook_deliveries` remains the append-only attempt log — the outbox
is the work queue, the history is separate, and a delivered event is removed from the queue rather than
marked, which keeps the due index small.

`webhook_outbox.lead_id` deliberately has no foreign key (same reason as
`data_erasure_requests.lead_id`): approved erasure must be able to delete queued events for that lead, and
`cancelForLead()` does exactly that before an event can leave the building. The API surface for the queue is
`GET /webhooks/outbox` and the replay route, both session-only — a tenant API key cannot read or replay it.
The Settings screen renders the same two calls, and `npm run webhooks:drain` runs the loop by hand from a
host cron when `WEBHOOK_AUTO_DRAIN=false`.

### Integration credentials at rest

`webhook_endpoints.secret` is the only stored secret the database has to hand back verbatim — the HMAC key
that signs each delivery. Phase 6D stores it as AES-256-GCM ciphertext rather than plaintext:
[credential-codec.ts](../apps/api/src/security/credential-codec.ts) writes
`v1.<iv>.<tag>.<ciphertext>` with a random 12-byte IV and the owning organization as additional
authenticated data, so a row moved into another workspace fails to decrypt instead of signing with someone
else's key. `CredentialsService` is the only reader, and it fails closed: with `CREDENTIAL_ENCRYPTION_KEY`
unset the create route answers `503 CREDENTIALS_UNCONFIGURED` and the drain refuses to sign, rather than
falling back to plaintext.

Postgres cannot compute this envelope (the key lives in the API's environment), so migration
[0025](../packages/db/migrations/0025_encrypt_webhook_secrets.sql) only adds a `NOT VALID` CHECK on the
shape, and the one-time conversion is `npm run credentials:encrypt -- --apply` — an operator script that
reads every plaintext row through `ADMIN_DATABASE_URL`, seals it in place and then validates the constraint.
The drain already treats an unopenable secret as a failed attempt (`credential_unreadable`) rather than
sending an unsigned request, so a half-migrated deployment fails loudly instead of leaking.

A secret can be rotated in place since Phase 6C: `POST /webhooks/:id/rotate-secret` generates a new 24-byte
value, seals it before the transaction opens, replaces the column and writes
`integrations.webhook_secret_rotated` to the audit log; the plaintext is returned once. Rotation is
immediate for every future claim, so events already queued are signed with the new secret — rotate when the
receiver is ready to switch.

`device_push_tokens.token` is deliberately **not** encrypted in this phase: the column carries
`UNIQUE (organization_id, token)` and the register path upserts on that pair, so a randomized cipher would
need a deterministic blind index (the `api_keys.key_hash` pattern) before it could be sealed. Recorded as a
gap in [security.md](security.md#14-known-risks-still-open).

### Hosted lead forms (Phase 6A)

A public lead form is a token-addressed page on the web app (`/f/<token>`) plus two unauthenticated API
routes. The token is 24 random bytes encoded as base64url with an `lf_` prefix and a `UNIQUE` constraint;
it is not derived from the form's UUID, so a deleted form's id cannot be turned into a working link.

Rendering and receiving a submission both begin with `public_lead_form_lookup(token)`, a `SECURITY DEFINER`
function that is the only reader that can cross tenants without a session. It joins an active organization,
an active form, its open stage and an active member — the owner when set, the creator otherwise — and
returns exactly the fields a visitor may see plus the ids the submission needs. When the form is paused or
both people have left, the function returns no row and the API answers `404` with no partial data.

The submission path then runs inside `withTenant(organizationId, actorUserId, …)` as that member. The API
builds an `AuthContext` with `LEADS_VIEW_ALL` and `LEADS_ASSIGN` so the ordinary `LeadsService.create()`
path — duplicate-phone rejection, activity, audit, webhook fan-out — is reused unchanged. The visitor never
supplies an organization, stage, owner or permission. Fields the form did not ask for are dropped
server-side, so a crafted request cannot smuggle an email or company name the business chose not to collect.

An accepted submission increments `lead_forms.submission_count` and writes a `lead_form_submissions` row;
a duplicate phone number is recorded there as `duplicate` with no `lead_id`, while the visitor still gets the
success message. The counting write is best-effort: the lead already exists, so a log failure is warned about
and never turns a successful submission into an error the visitor would retry.

The hosted page renders without the marketing header and footer ([hide-on-embed.tsx](../apps/web/src/components/hide-on-embed.tsx))
so it can sit inside an `<iframe>`; CORS for `/api/v1/public/lead-forms/` reflects any origin without
credentials, while every other path keeps the exact `WEB_ORIGIN` with credentials.

### Incentive estimates (Phase 6B)

An incentive rule is a named metric (`connected_calls`, `talk_minutes` or `won_leads`) with immutable
versions. Each version carries rate slabs, an optional cap and an `effective_from` day. The rule header holds
only the name, description, metric, active flag and audit timestamps; changing the money always adds a
version, and the app role has `SELECT`/`INSERT` on versions with no `UPDATE` or `DELETE`.

For a period, the version that applies is the latest one whose `effective_from` is on or before the period
end, so a version dated tomorrow leaves today's estimate on yesterday's rates. Versions are also strictly
ordered: a new one must be dated after the latest, so a saved version can never be backdated into a period
that was already estimated on an older rate (`422`). Slabs are contiguous from 0
and the last is open-ended; `computeIncentive` pays each whole unit at the slice it falls in, applies the cap
afterwards and rounds to paise. `won_leads` attribution comes from `leads.won_at`, stamped by a trigger when
a lead enters a `won` stage and cleared when it leaves one.

The preview is computed on request, never stored: calls are counted by their start day in the workspace
timezone, connected outcomes are `connected`, `interested`, `not_interested` and `callback`, talk minutes are
whole minutes of duration, and wins belong to the lead's current owner. Scope follows the caller's lead
permission — `leads.view.all` sees the workspace, `leads.view.team` sees their own team, everyone else sees
themselves — and no payout, invoice or ledger row is created by any of it.

### Database roles

| Role             | Used by                        | Reach                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vaani_app`      | tenant data path               | tenant tables only, through RLS policies (Phase 2 adds the sales tables; Phase 3 `calls`, `call_recordings`, `device_push_tokens`; Phase 4 `follow_up_messages`, campaigns and intelligence; Phase 5 `tasks`, `api_keys`, `data_erasure_requests`, `webhook_outbox`; Phase 6 `lead_forms`, `lead_form_submissions`, `incentive_rules` and read/insert-only `incentive_rule_versions`; the append-only tables and the no-DELETE tables are not freely mutable — see the grants above) |
| `vaani_auth`     | identity path (login, refresh) | `users`, `sessions`, `auth_tokens`, plus narrow read policies on `organizations`, `roles`, `invitations` needed to build a session                                                                                                                                                                                                                                                                                                                                                   |
| `vaani_platform` | reserved, unused               | `BYPASSRLS` — no code connects as this role                                                                                                                                                                                                                                                                                                                                                                                                                                          |

The split is enforced by grants in [0007_grants.sql](../packages/db/migrations/0007_grants.sql); the
identity pool physically cannot read `audit_logs`.

### The exceptions: SECURITY DEFINER functions

Seven functions run with owner privileges and therefore bypass RLS. Each is `REVOKE`d from PUBLIC and granted
only to `vaani_app`, and each is the only way its job can be done, because the job is cross-tenant by
definition:

| Function                            | Migration | Why it must cross tenants                                                                                                                                    |
| ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth_list_user_organizations`      | 0008      | answers "which organizations may this user switch to" before an active organization exists                                                                   |
| `recordings_delete_expired`         | 0014      | retention sweep, returns the storage keys it deleted                                                                                                         |
| `follow_up_messages_delete_expired` | 0016      | same sweep, message window                                                                                                                                   |
| `call_transcripts_delete_expired`   | 0019      | same sweep, transcript window plus derived insights                                                                                                          |
| `auth_resolve_api_key`              | 0021      | turns a bearer key into its organization and scopes; no tenant context exists yet                                                                            |
| `auth_touch_api_key`                | 0021      | stamps `last_used_at` on the key row, at most once a minute                                                                                                  |
| `webhook_outbox_claim`              | 0023      | leases pending events across every workspace in one drain; 0024 re-creates it to hand `lead_id` back so the attempt log can be tied to a person and redacted |
| `public_lead_form_lookup`           | 0026      | turns a public form token into its tenant and acting member before any session exists                                                                        |

The first of these deserves the most care:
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
- Phase 5 screens: `/app/tasks` is the workspace task board (open/done/cancelled filters, assignee and lead
  columns, inline complete/cancel, add-task panel) —
  [page.tsx](<../apps/web/src/app/(app)/app/tasks/page.tsx>); My Day grows a task list with its own
  due-today / overdue / upcoming counts; `/app/leads/[id]` gains a per-lead task list and, for an owner with
  `data.delete`, the erasure request form; `/app/settings` gains the API-keys panel (create shows the token
  exactly once) and the data-protection panel (organization export + the erasure queue with approve/reject).
  Tasks are gated by `leads.view.*`, API keys by `api_keys.manage`, export by `data.export` and the decision
  buttons by `data.delete`.
- The sidebar marks conversations, quotations, performance and AI coach as **Coming soon** rather than
  linking to empty pages ([app-shell.tsx](../apps/web/src/components/app/app-shell.tsx)).
- Phase 6 screens: `/app/lead-forms` (permission `integrations.manage`) creates hosted forms, shows embed and
  fetch snippets, status, recent submissions and inline delete; `/f/[token]` is the public page rendered
  without the marketing chrome. `/app/incentives` (permission `incentives.view`) shows a period estimate by
  person with rule-line breakdowns, plus the rule list; owners and admins (`incentives.manage`) create rules,
  add versions and pause/resume them. Agents see only their own row, team leads their team, and the page says
  plainly that no payout is produced. `/app/settings` adds **Outbound webhooks** and **Delivery queue** panels
  (permission `integrations.manage`): create an endpoint (the HMAC secret is shown once), rotate that secret
  in place, delete the endpoint, and see every queued attempt with its status, last error and next try, with
  a resend/retry button for failed rows.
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
- **Tasks.** A Tasks tab lists the agent's open tasks (assigned to them or created by them), grouped into
  overdue / today / upcoming in the workspace time zone; each row can mark the task done or open its lead.
  The add form creates a self-assigned task due today at 6 pm or tomorrow at 10 am. Bucketing lives in
  [TaskBuckets.kt](../apps/android/app/src/main/java/com/vaani/crm/data/TaskBuckets.kt) with unit tests;
  there is no offline task queue — completing a task needs the network, and a failure is shown and retryable.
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
  `campaignActionSchema`, `qaReviewSchema`, `createTaskSchema`, `updateTaskSchema`, `taskListQuerySchema`,
  `createApiKeySchema`, `createErasureRequestSchema` and `rejectErasureRequestSchema`.
- [constants.ts](../packages/shared/src/constants.ts) — default pipeline stages, lead statuses, priorities,
  outcomes, source keys, follow-up channels, campaign statuses/assignment modes, call
  directions/sources/recording states, call sentiments, transcript languages, the fixed six-item QA
  rubric, task statuses/priorities, API-key scopes and token prefix, erasure-request statuses, webhook
  outbox statuses and the caps that the API and the UI must agree on, with their labels.

`API_SCOPE_PERMISSIONS` / `permissionsForApiScopes()` in
[permissions.ts](../packages/shared/src/permissions.ts) map each API-key scope to the narrowest set of
real permissions a service needs, so a key never inherits a person's whole matrix.

`billing.manage` is still a reserved name with no endpoint behind it — there is no checkout, only the plan
catalogue and the seeded subscription row. `roles.manage` gates the web roles screen, but the role list it
reads needs no special permission at the API, so custom-role editing is not in this tree. Everything else in
the matrix now has a surface: `leads.*`, `leads.export`, `follow_ups.send`, `campaigns.manage`, `calls.*`,
`recordings.*`, `qa.review`, `reports.view`, `integrations.manage` (webhooks), `api_keys.manage`,
`data.export` and `data.delete`.

### 6.1 Phase 4D and 4B tables

- `follow_up_messages` — one row per send attempt against a lead: channel, status (`sent`/`failed`),
  recipient snapshotted at send time, subject/body, provider, error code. Append-only from the app's point of
  view; only the retention sweep deletes. RLS by `organization_id`.
- `dialler_campaigns`, `campaign_agents`, `campaign_leads` — a campaign is a saved audience plus a selected
  agent list. Children are written once when the campaign starts, which is why they carry no update policy.
  Metrics are derived from `calls`, never stored counters.
- `call_transcripts`, `call_insights`, `qa_reviews` — one row each per call, unique on
  `(organization_id, call_id)`. The transcript and insight are provider output (the stub, or a self-hosted
  Whisper server); the QA
  review is human input with a six-item checklist and a 0–100 score. All three are `ENABLE` + `FORCE` RLS
  and reference `calls(organization_id, id)` with a composite foreign key, so a row cannot cross tenants.
  Migration 0019 sweeps transcripts and derived insights past `transcript_days`; QA reviews stay with the
  call.

### 6.2 Phase 5 tables

- `tasks` (0020) — a title, optional notes, a `due_at`, a priority and exactly one assignee. `lead_id` is
  nullable for internal work and is a composite FK on `(organization_id, lead_id)`, so a task cannot point at
  another workspace's lead. No DELETE grant: cancelling is `status = 'cancelled'`.
- `api_keys` (0021) — `key_hash` is a SHA-256 of the whole token and is the only value stored; `key_prefix`
  (8 chars) exists so a list row can be matched to a token a user is holding. `scopes text[]` is checked
  against the five published scopes and cannot be empty; `expires_at` is NOT NULL (default 90 days, cap 365).
  Revoking stamps `revoked_at` instead of deleting, so the audit trail keeps the key's identity.
  `auth_resolve_api_key(hash)` returns the organization, creator and scopes for a hash and is the only way
  to look one up; `auth_touch_api_key(id)` records `last_used_at` at most once a minute.
- `data_erasure_requests` (0022) — the reviewed exception to "leads are archived, never deleted". `lead_id`
  has **no** FK, because the request must outlive the lead it describes; `lead_name` is a snapshot taken at
  request time and is set to NULL when the erasure completes, so the decision trail survives without
  keeping the person's name. Same migration adds `GRANT DELETE ON leads`.
- `webhook_outbox` (0023) — the durable delivery queue described in §3. `lead_id` again has no FK so an
  erased lead's queued events can be purged; `last_error` is capped at 300 chars and holds a class
  (`HTTP 500`, an Error name), never a response body.
- `webhook_deliveries` (0009, extended by 0024) — the append-only log of every attempt. Its `payload`
  carried a copy of the lead, so an approved erasure used to leave the person's name and phone behind in
  it. 0024 records `lead_id` (no FK, for the same reason as above) and the erasure rewrites the payload of
  those rows to `{redactedAt, redactedBecause, leadId, eventType}`: the workspace still proves it told a
  receiver about an event at a given time and what the receiver answered, but the personal copy is gone.
  `UPDATE` on this table exists only for that redaction, confined to the row's own organization by the
  `deliveries_update` policy; `DELETE` is still refused.

### 6.3 Phase 6A tables

- `lead_forms` (0026) — the token-addressed definition: name, token, target stage, optional owner, optional
  headline and description, the success message, four "ask this?" booleans, `is_active`, and a denormalized
  `submission_count` / `last_submitted_at` for the list screen. `owner_user_id` is nullable because the
  creator is the fallback; `stage_id` is a composite FK on `(organization_id, id)` and the API refuses a
  closed stage. Deleting a form cascades its submissions.
- `lead_form_submissions` (0026) — an append-ish log of what arrived: outcome (`created` / `duplicate`), a
  short human detail, the submitted name and E.164 phone, and `lead_id` with `ON DELETE SET NULL` so the
  duplicate history survives the lead. Both tables are `ENABLE` + `FORCE` RLS with the standard tenant
  policies. An approved erasure blanks `name` and `phone_e164` before the lead is deleted; deleting the form
  removes the rows.
- `public_lead_form_lookup(token)` (0026) — the `SECURITY DEFINER` reader described in §3. It is `REVOKE`d
  from PUBLIC and granted only to `vaani_app`; `vaani_auth` cannot call it.

### 6.4 Phase 6B tables

- `incentive_rules` (0027) — the header: name, description, metric (`connected_calls` / `talk_minutes` /
  `won_leads`), `is_active`, creator and timestamps. It holds no money. The metric is fixed at creation;
  a different metric is a different rule. `ENABLE` + `FORCE` RLS with the standard tenant policies and the
  normal `SELECT`/`INSERT`/`UPDATE` grants, because pausing is an edit to the header.
- `incentive_rule_versions` (0027) — one row per version: `version` (max + 1 inside the same transaction), a
  JSONB `tiers` array of `{fromUnits, toUnits, ratePerUnitInr}` with `toUnits: null` on the open-ended last
  slab, `cap_inr`, `effective_from`, creator and timestamp, with `UNIQUE (rule_id, version)` and a composite
  tenant FK. `effective_from` must be later than the latest version's day; the API refuses anything else
  with `422` before the insert. The app role may `SELECT` and `INSERT` only — a saved rate can never be
  rewritten or deleted, which is what makes an old period reproducible.
- `leads.won_at` (0027) — added next to `status`, backfilled from `updated_at` for leads already won, and
  maintained by `set_lead_won_at()` on insert and on a status change. `leads_org_won_at_idx` supports the
  period scan. The win timestamp, not the lead's current `updated_at`, is what the estimate uses.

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

## 8. Not built yet

Stated so nobody mistakes a folder for a capability.

- **No hosted AI vendor, and no generated coaching.** `CALL_AI_PROVIDER=whisper` is real: the API reads the
  stored recording and posts it to a self-hosted, OpenAI-compatible `/v1/audio/transcriptions` server, keeps
  the verbatim transcript and writes an extractive summary of it. What is absent is everything a model would
  generate: no tone or sentiment read from the audio (sentiment is derived from the recorded outcome), no
  suggested disposition, and no auto-filled QA scorecard. `none` (the default) refuses analysis with `503`;
  `stub` never touches audio and is refused in production.
- **No WhatsApp or SMS sending.** `POST /follow-ups` accepts the `whatsapp` and `sms` channel names so the UI
  and history are ready, but refuses them until a provider is connected: they reply that the channel is not
  connected and tell the agent to paste the message. Only `email` goes out, through the same SMTP relay as
  invitations and resets. A failed send is recorded on the `follow_up_messages` row and is not retried.
- **No Gmail/Microsoft reply sync, no cloud telephony or SIP, no inbound call control.** `ACTION_DIAL` is
  still the only thing the phone does, and on-device call recording remains deliberately absent.
- **No billing checkout and no 2FA/SSO.**
- **No payout execution.** Phase 6B turns activity into a rupee estimate using versioned rules, but there is
  no payout record, invoice, deduction, approval step or payroll export. The number on the incentives screen
  is a projection, and final payouts stay outside the CRM.
- **No push delivery configuration.** The API stores and rotates FCM tokens and unregisters them on
  sign-out, but no Firebase project exists in this tree, so the Android app reports "push delivery is not
  configured" and relies on local reminders plus manual sync.
- **The webhook attempt history is SQL-only.** Settings → Outbound webhooks manages endpoints, rotates
  secrets, shows the delivery queue and replays failed events (Phase 6C), but the per-attempt
  `webhook_deliveries` log has no screen and is read through `db:query`. Repeated failures are counted but
  never disable an endpoint by themselves.
- **Task reminders are local.** The Android Tasks tab can list, add and complete work, but a reminder is a
  device notification; server-push reminders wait for a Firebase project.
- **Erasure covers the workspace's own lead data, not the paper trail around it.** `audit_logs` rows and
  `webhook_deliveries` payloads that mention the lead stay, because the record of a decision is required to
  prove the decision happened; the export bundle and the erasure counters say what was removed.
- **The data export is a JSON document, not a media archive.** Recording rows are exported as metadata
  (mime type, size, checksum, consent timestamp) — audio bytes stay in the bucket or on disk and are removed
  by erasure and retention, never handed back in the bundle.

Email has two transports: `file` writes JSON into `var/mailbox` for development, `smtp` relays real
messages. Production refuses `file`, and an unreachable or rejecting relay stops the API at startup.

Recordings moved out of that list in Phase 4A: `STORAGE_DRIVER=s3` puts them in an S3-compatible bucket
(AWS S3 or Cloudflare R2), playback can be a short signed URL, and `npm run recordings:retention` purges
files past each organization's `data_retention_policies.recording_days`. `local` remains the default driver.
Tasks, API keys, tenant-wide export, the erasure workflow and durable webhook delivery moved out in Phase 5.
Hosted lead forms and their public ingest endpoint moved out in Phase 6A; versioned incentive rules (estimates
only) moved out in Phase 6B.

`REDIS_URL` is opt-in and switches on the schedulers that stay inert while it is empty: the throttle counters
move from this process to Redis ([redis.ts](../apps/api/src/common/redis.ts), so replicas share one budget),
and the two background jobs become BullMQ — the recording/message/transcript sweep
([retention.queue.ts](../apps/api/src/queue/retention.queue.ts), fixed id `retention-sweep`) and the webhook
drain ([webhook.queue.ts](../apps/api/src/queue/webhook.queue.ts), fixed id `webhook-drain`). Both are
upserted under a fixed id, so restarts and extra replicas cannot stack timers. Without Redis each runs on an
in-process timer instead, which is safe for the drain precisely because the events live in Postgres, not in
the queue. `npm run recordings:retention` remains the manual sweep path and the only one that works without
Redis; `npm run webhooks:drain` runs the outbox drain by hand (it loops in batches of `WEBHOOK_BATCH`, up to
50 rounds, and prints one JSON line with claimed/delivered/retrying/dead totals), and CSV imports stay inside
the request.
