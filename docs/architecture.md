# Vaani CRM — Architecture

Phase 1 (foundation) plus the Phase 2 vertical slice: leads, the pipeline board, CSV import and outbound
webhooks. Everything described here exists in this repository and is covered by the tests named in
[docs/phase-1-report.md](phase-1-report.md) and [docs/phase-2-report.md](phase-2-report.md). Features that
are deliberately absent are listed at the end so nobody mistakes a folder for a capability.

## 1. Repository layout

npm workspaces, strict TypeScript everywhere, no framework-generated ORM artefacts.

| Workspace         | Name            | Purpose                                                                                                                                           |
| ----------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`        | `@vaani/api`    | NestJS 11 HTTP API. Auth, organisations, members, invitations, audit log, public forms, leads, pipelines, CSV imports, outbound webhooks, health. |
| `apps/web`        | `@vaani/web`    | Next.js 15 App Router. Public marketing site, auth screens, onboarding wizard, app shell, leads, pipeline board, import wizard.                   |
| `packages/shared` | `@vaani/shared` | Zod schemas, permission matrix, plan catalogue, Indian phone normalisation, lead constants, copy constants. Browser + server.                     |
| `packages/db`     | `@vaani/db`     | SQL migrations, migrate/seed scripts, RLS tests.                                                                                                  |
| `scripts/`        | —               | `dev-db.mjs` (embedded PostgreSQL), `check-licenses.mjs` (licence gate), `add-headers.mjs` (copyright headers).                                   |

`apps/api` runs with a global prefix of `api/v1` ([main.ts:34](../apps/api/src/main.ts#L34)). There is
no REST resource outside that prefix except the two health endpoints, which are also under it
(`/api/v1/healthz`, `/api/v1/readyz`).

## 2. Request lifecycle (API)

```
Request
  └─ RequestContextMiddleware        assigns requestId, emits the single "request" log line on finish
      └─ ThrottlerGuard              default 120 req/min, overridden per route
          └─ AuthGuard               reads vaani_at, verifies HS256 JWT, populates request.auth
              └─ PermissionsGuard    @RequirePermissions(...) all-of, @RequireAnyPermissions(...) any-of
                  └─ CsrfGuard       Origin allow-list, then double-submit token for authenticated mutations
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

23 tables across 11 migrations in [packages/db/migrations](../packages/db/migrations).

| Group    | Tables                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Identity | `users`, `sessions`, `auth_tokens`                                                                                                     |
| Tenancy  | `organizations`, `teams`, `roles`, `permissions`, `role_permissions`, `organization_members`, `invitations`, `data_retention_policies` |
| Audit    | `audit_logs`                                                                                                                           |
| Billing  | `subscription_plans`, `subscriptions`                                                                                                  |
| Public   | `demo_requests`, `contact_messages`                                                                                                    |
| Sales    | `pipelines`, `pipeline_stages`, `leads`, `lead_activities`, `lead_imports`, `webhook_endpoints`, `webhook_deliveries`                  |

RLS is `ENABLE`d **and** `FORCE`d on the 17 tenant-scoped tables: the 10 above plus the seven sales tables
([0006_rls.sql](../packages/db/migrations/0006_rls.sql),
[0010_leads_rls.sql](../packages/db/migrations/0010_leads_rls.sql)). `sessions`, `auth_tokens`,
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
and `audit_logs` keeps its Phase 1 restriction. Import batches are mutable because preview → commit updates
one row; the original file is never stored, only the normalized candidate rows in `lead_imports.rows`
([0011_import_batches.sql](../packages/db/migrations/0011_import_batches.sql)).

### Database roles

| Role             | Used by                        | Reach                                                                                                                                               |
| ---------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vaani_app`      | tenant data path               | tenant tables only, through RLS policies (Phase 2 adds the seven sales tables; `lead_activities` and `webhook_deliveries` are insert-and-read only) |
| `vaani_auth`     | identity path (login, refresh) | `users`, `sessions`, `auth_tokens`, plus narrow read policies on `organizations`, `roles`, `invitations` needed to build a session                  |
| `vaani_platform` | reserved, unused in Phase 1    | `BYPASSRLS` — no code connects as this role                                                                                                         |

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

## 6. Shared contracts

`@vaani/shared` is imported by the API, the web app **and** the DB seed script, so a permission key,
plan code or schema shape cannot drift between tiers. Notable pieces:

- [permissions.ts](../packages/shared/src/permissions.ts) — 20 permission keys, 6 system roles, the role
  → permission matrix, labels (en/hi) and `ASSIGNABLE_ROLES`. `owner` receives all 20; `admin` and
  `manager` receive `leads.view.all` + `leads.assign`; `team_lead` receives `leads.view.team` +
  `leads.assign`; `agent` receives `org.view` + `leads.view.own`; `qa_reviewer` has no lead access.
- [plans.ts](../packages/shared/src/plans.ts) — ₹ INR plan catalogue used by pricing pages and
  `GET /public/plans`.
- [phone.ts](../packages/shared/src/phone.ts) — Indian mobile normalisation (strip separators, `+91`/`0`
  prefixes, 10-digit validation); the same function gates lead create/update and CSV import.
- [schemas.ts](../packages/shared/src/schemas.ts) — every request body the API accepts, including
  `createLeadSchema`, `updateLeadSchema`, `leadListQuerySchema`, `moveLeadStageSchema`, `assignLeadSchema`,
  `logActivitySchema`, `importRowsSchema` (max 2000 rows) and `createWebhookSchema`.
- [constants.ts](../packages/shared/src/constants.ts) — default pipeline stages, lead statuses, priorities,
  outcomes, source keys and their labels.

`roles.manage`, `leads.export`, `qa.review`, `reports.view`, `integrations.manage` (webhook management),
`api_keys.manage`, `data.export`, `billing.manage` are declared in the matrix **before** their full surfaces
exist. `leads.*` and `integrations.manage` now have endpoints; the rest are still reserved names so Phase 3
does not invent a parallel vocabulary.

## 7. Tooling and environment

- `npm run db:up` starts an **embedded PostgreSQL 17.10** on `DEV_DB_PORT` (default 55432) so a machine
  without Docker can still run everything ([scripts/dev-db.mjs](../scripts/dev-db.mjs)). Deployment
  targets `postgres:16-alpine`. That version skew is documented in
  [docs/runbook.md](runbook.md); nothing in Phase 1 or Phase 2 uses a PG16-only or PG17-only feature.
- `packages/db/scripts/migrate.mjs` applies migrations in filename order inside a transaction and records
  them in a `schema_migrations` table; `--reset` drops and re-applies. `seed.mjs` is idempotent
  (`ON CONFLICT`) and refuses to insert demo data when `NODE_ENV=production` unless `--demo` is passed.
- The licence gate ([scripts/check-licenses.mjs](../scripts/check-licenses.mjs)) walks `node_modules`
  including scoped folders, allows MIT/ISC/BSD-2/BSD-3/0BSD/Apache-2.0/OFL-1.1, and fails otherwise
  unless a matching entry in [license-exceptions.json](../license-exceptions.json) declares `devOnly`
  and a future expiry. See [DEPENDENCIES.md](../DEPENDENCIES.md).
- CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) runs typecheck → tests → format check →
  build → licence gate, then builds both Docker images, then `npm audit` (advisory only).

## 8. Not built yet (Phase 3+)

No call queue/dialler, no WhatsApp, no tasks/reminders, no reports/dashboards, no lead export, no API keys,
no data export/delete jobs, no billing checkout, no uploads/S3 (so no CSV file storage — parsing happens in
the browser), no AI/QA scoring, no Android app, no Redis/BullMQ worker (webhook delivery and jobs run
in-process, best effort), no real SMTP transport (`MAIL_TRANSPORT=smtp` logs `mail.transport_missing` and
queues nothing), no 2FA/SSO.

Webhook endpoints can be created, listed and deleted through the API, but there is **no web UI** for them and
no endpoint that lists `webhook_deliveries`; the delivery table is read directly in SQL today. There is no
retry queue, no signature rotation and no automatic disabling after repeated failures.

`REDIS_URL` is parsed by the config module and never used.
