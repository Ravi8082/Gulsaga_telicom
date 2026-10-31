# Phase 1 report — Vaani CRM

**Status: Phase 1 is complete and this is the gate. Phase 2 has not been started.**
Nothing in §"Not built" below is half-finished and quietly working; it is absent.

Verified on 2026-10-30 on the local machine (Windows, Node 24.13, embedded PostgreSQL 17.10).

```
npm run test        exit 0   →  89 tests passing (47 shared / 14 db-RLS / 28 api)
npm run typecheck   exit 0   →  all four workspaces
npm run build       exit 0   →  shared + api dist + web (31 routes, 27 pages)
npm run license:check exit 0 →  633 packages scanned, 3 approved exceptions
```

## 1. Phase 1 scope, item by item (§18 of the build prompt)

| Required                | Delivered where                                                                                    | Verified by                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Repository / monorepo   | `apps/api`, `apps/web`, `packages/shared`, `packages/db`, `scripts/`                               | `npm run verify`                                           |
| Architecture            | [docs/architecture.md](architecture.md)                                                            | review                                                     |
| CI licence gate         | [scripts/check-licenses.mjs](../scripts/check-licenses.mjs), [ci.yml](../.github/workflows/ci.yml) | gate run locally, exit 0                                   |
| Dependency manifest     | four workspace `package.json` + [DEPENDENCIES.md](../DEPENDENCIES.md)                              | `npm ci` in CI                                             |
| PostgreSQL schema       | [8 migrations](../packages/db/migrations), 16 tables                                               | `rls.spec.ts`, api specs run against a migrated schema     |
| Row-level security      | `ENABLE` + `FORCE` on all 10 tenant tables, 2 role pools                                           | 14 RLS tests + 28 API tests                                |
| Authentication          | argon2id, 15-min HS256 access cookie, rotating refresh with family revocation                      | `auth-flow.spec.ts`                                        |
| Roles                   | 6 system roles × 20 permissions, seeded and asserted                                               | `permissions.test.ts`                                      |
| Organization onboarding | `POST /orgs`, `POST /orgs/active/onboarding`, 5-step wizard screen                                 | `auth-flow.spec.ts`, manual browser walkthrough            |
| Audit log               | `audit_logs`, append-only for `vaani_app`, 14 recorded actions                                     | `tenant-isolation.spec.ts`, `GET /orgs/audit`              |
| Public website skeleton | 14 public routes incl. pricing, features, use-cases, security, legal × 5                           | `npm run build` route list, manual browser pass            |
| Design system           | tokens in `globals.css` + `tailwind.config.ts`, Radix primitives, Inter/Fraunces                   | DOM/network walk in a browser; **no screenshots** (see §3) |

## 2. Implemented **and** tested

### Identity

Register → email verification (file mailbox) → login → refresh rotation → logout → forgot/reset password,
with lockout at 8 failures / 15 minutes, dummy-hash timing equalisation, and identical responses for a
duplicate email so accounts cannot be enumerated. Password change and profile update under `/me`.
`[auth-flow.spec.ts](../apps/api/test/auth-flow.spec.ts)`

### Tenancy and isolation

Organization create (auto-switches the active org), `GET/PATCH /orgs/active`, onboarding progress with
skippable steps, retention policy read/write, members list, role and status changes, roles catalogue,
invitation create/list/revoke, public invitation preview + accept, and org switching that rejects a foreign
`organizationId`. Northline-vs-Meridian isolation, the empty-context case (`0` rows, not all rows), and the
agent-role `403`s are all asserted.
`[tenant-isolation.spec.ts](../apps/api/test/tenant-isolation.spec.ts)`

### CSRF and origin

Missing `x-csrf-token` on an authenticated mutation → `403 /security check failed/i`; signed-in cross-origin
mutation → `403 /origin/i`; public endpoint with a foreign `Origin` → `403`; public endpoints without a
session → allowed. All four are covered, which matters because the guard order makes them behave differently.

### Public forms

`POST /public/demo-requests` and `/public/contact-messages` validate with Zod (`422` on bad data, phone
normalisation, consent flag), rate-limit at 5/min, and write a `requestId`-bearing log line without the
submitted body. `GET /public/plans` serves the ₹ INR catalogue. `GET /public/dev-mailbox` is 404 in
production. `[public-forms.spec.ts](../apps/api/test/public-forms.spec.ts)`

### Database layer (`packages/db/test/rls.spec.ts`)

14 tests against a real embedded PostgreSQL: policy presence per table, cross-org invisibility, the
fail-closed NULL-context behaviour, the `vaani_auth` pool's inability to read tenant tables, and the
`users_self_or_same_org` / `users_update_self` policies.

### Shared contracts

47 tests over the permission matrix invariants, plan catalogue, Indian phone normalisation (including
`000…`, `+91…`, `+00…` prefixes), and the request schemas.

### Web

31 routes built (27 content pages): the public site — `/`, `features`, `pricing`, `use-cases`,
`integrations`, `security`, `help`, `contact`, `demo`, `legal`, `legal/terms`, `legal/privacy`, `legal/dpa`,
`legal/cookies` — auth screens `login`, `register`, `verify-email`, `forgot-password`, `reset-password`,
`invite/[token]`, and the app shell `/app`, `/app/onboarding`, `/app/members`, `/app/roles`, `/app/audit`,
`/app/plan`, `/app/settings`. Plus `robots.txt`, `sitemap.xml`, `icon.svg` and `_not-found`. Locale switch
(en/hi) and theme toggle are wired.

### Tooling

Licence gate (including the scoped-package fix below), copyright-header script, Prettier, embedded
PostgreSQL helper, migrate/seed scripts with production guard, CI with three jobs.

## 3. Implemented but **not** verified

Say these out loud before trusting them:

1. **`apps/api/Dockerfile`, `apps/web/Dockerfile`, `.dockerignore`, `docker-compose.yml`.** Docker is not
   installed on this machine, so none of the four has ever been built or started. They were written,
   reviewed and linted only.
2. **GitHub Actions.** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) is syntactically valid and
   follows the local `verify` sequence, but no workflow run exists yet — this folder is **not a git
   repository**, so CI has never executed. `git init` + a first push is the owner's action.
3. **Visual review.** Every screen was opened in a browser against the production build and its DOM walked
   through: all 27 pages returned HTTP 200, and the signup path was completed for real — register (client
   validation correctly rejected a name containing digits before any request left the browser),
   verification link read from the file mailbox, auto sign-in, `Create workspace`, onboarding step 3 at 20 %
   progress. Signing in as `demo@vaani.local` renders `/app` (owner, 10/10 setup), `/app/members` (7 accounts
   with live rows) and `/app/audit` (12 events, including the login that produced them). Both webfonts load
   (`inter-latin-wght-normal.woff2`, `fraunces-latin-wght-normal.woff2`).
   **What that pass does not include:** screenshots. The app's in-app browser could not provide a visible
   viewport, so no pixel-level or responsive check was made — there are no component, Playwright or
   visual-regression tests and no baseline images in the repo. Layout at narrow widths is unverified.
4. **Web app / API integration beyond the walked paths.** The screens above were exercised against the live
   API; the settings, plan and roles screens render and type-check but were not asserted against live
   responses in an automated test.
5. **One transient during verification:** a sign-in attempt reported "We could not reach the server" while
   the API was running under `nest start --watch`; the same request a moment later returned `200`. The
   message is the client's fetch-rejection branch, consistent with the server restarting mid-request. Not
   reproduced, and not expected outside watch mode — but it is the reason this report says "the production
   build was served and walked" rather than "was soak-tested".

## 4. API surface

35 endpoints, all under `/api/v1`. "Session" means `AuthGuard` requires a valid `vaani_at` + live session
row; permission names come from `@vaani/shared`.

| Method + path                      | Guard                            | Throttle /60 s |  Status |
| ---------------------------------- | -------------------------------- | -------------: | ------: |
| `POST /auth/register`              | public                           |              6 |     201 |
| `POST /auth/verify-email`          | public                           |             10 |     200 |
| `POST /auth/resend-verification`   | public                           |              5 |     202 |
| `POST /auth/login`                 | public                           |              8 |     200 |
| `POST /auth/refresh`               | public (cookie `vaani_rt`)       |             60 |     200 |
| `POST /auth/logout`                | public (cookie)                  |           120* |     204 |
| `POST /auth/forgot-password`       | public                           |              5 |     202 |
| `POST /auth/reset-password`        | public                           |             10 |     204 |
| `GET /auth/me`                     | session                          |           120* |     200 |
| `POST /auth/switch-org`            | session + membership             |           120* |     200 |
| `PATCH /me/profile`                | session                          |           120* |     200 |
| `POST /me/change-password`         | session                          |           120* |     204 |
| `POST /orgs`                       | session (no permission: pre-org) |           120* |     201 |
| `GET /orgs/active`                 | `org.view`                       |           120* |     200 |
| `PATCH /orgs/active`               | `org.manage`                     |           120* |     200 |
| `POST /orgs/active/onboarding`     | `org.manage`                     |           120* |     200 |
| `GET /orgs/active/plan`            | `billing.view`                   |           120* |     200 |
| `GET /orgs/active/retention`       | `org.view`                       |           120* |     200 |
| `PUT /orgs/active/retention`       | `org.manage`                     |           120* |     200 |
| `GET /orgs/members`                | `members.view`                   |           120* |     200 |
| `PATCH /orgs/members/:id/role`     | `members.manage`                 |           120* |     200 |
| `PATCH /orgs/members/:id/status`   | `members.manage`                 |           120* |     200 |
| `GET /orgs/roles`                  | `members.view`                   |           120* |     200 |
| `GET /orgs/invitations`            | `members.view`                   |           120* |     200 |
| `POST /orgs/invitations`           | `members.invite`                 |           120* |     201 |
| `DELETE /orgs/invitations/:id`     | `members.invite`                 |           120* |     204 |
| `GET /orgs/audit`                  | `audit.view`                     |           120* |     200 |
| `GET /public/plans`                | public, read-only                |           120* |     200 |
| `POST /public/demo-requests`       | public + Origin check            |              5 |     201 |
| `POST /public/contact-messages`    | public + Origin check            |              5 |     201 |
| `POST /public/invitations/preview` | public                           |             20 |     200 |
| `POST /public/invitations/accept`  | public                           |             10 |     200 |
| `GET /public/dev-mailbox`          | public, non-production only      |           120* |     200 |
| `GET /healthz`                     | public                           |           120* |     200 |
| `GET /readyz`                      | public, pings Postgres           |           120* | 200/503 |

`*` = the global 120 req/min default from `ThrottlerModule.forRoot`. Per-route overrides are the ones that
need a Redis-backed store before horizontal scaling.

## 5. Defects found and fixed during this phase

Two of these were product- or tooling-level, not test-level:

1. **The licence gate silently skipped every scoped package.** `walk()` only read `node_modules/@foo/package.json`
   and never descended into `@scope/` folders, so 179 packages — including all Radix, all `@img/sharp*` and
   both fonts — were invisible to the gate, which then reported success. Fixed in
   [check-licenses.mjs](../scripts/check-licenses.mjs); scanned count went **454 → 633**. Consequence: any
   licence report from before this fix is unreliable, and the fix is what surfaced the OFL and LGPL
   obligations that needed your decisions.
2. **The API test environment could mangle credentials.** `process.loadEnvFile` left `process.env` untouched
   inside the jest sandbox, so connection strings were built with the literal text `undefined` as the
   password and failed as "wrong password for `vaani_auth`". Rewritten to parse `.env` directly and throw a
   named error for any missing key ([setup-env.ts](../apps/api/test/setup-env.ts)).
3. **Exception lookup matched by package name only**, so a family-prefix entry (`@img/sharp*`) could be applied
   to a package with a different licence expression. The licence is now part of the predicate.
4. **Test client ignored CSRF.** Two classes of false failure (403 on register/logout) came from specs that
   reused a cookie jar without the matching `x-csrf-token`. Added `mutate()` / `csrfOf()` / `freshAgent()`
   ([helpers/http.ts](../apps/api/test/helpers/http.ts)).
5. **Wrong assertions I corrected rather than wrong code:** a duplicate registration is designed to return
   `201` with an identical body (anti-enumeration) — the test now proves that instead of expecting `409`;
   permissions are `[]` before an organization exists, so the pre-org assertion changed; a cross-origin
   request while signed in gets `403` from `PermissionsGuard`/`CsrfGuard` ordering, so the origin test was
   split into a signed-in and a public case.
6. **Dockerfile build context errors caught by reading:** `COPY apps/web/public` referenced a directory that
   does not exist, and `COPY packages/db` was broader than needed. Both corrected — but see §3, the images
   have still never built.

## 6. Not built (Phase 2+ — stated so the gap is unmissable)

Leads, calls/dialler, WhatsApp, tasks and reminders, dashboards/reports, CSV import, integrations, API keys,
data export and deletion jobs, billing checkout, S3 uploads, AI scoring and QA, the Android (Kotlin) app,
Redis/BullMQ workers, real SMTP, Hindi copy for the app screens (only the public site and role/plan labels
are translated), 2FA/SSO, and `DELETE /orgs` (organization deletion). `PHASE_NOT_AVAILABLE` is defined in
`@vaani/shared` but thrown by no endpoint yet.

`roles.manage` is granted in the matrix but required by no endpoint, so the roles screen shows the seeded
matrix rather than an editable policy.

## 7. Decisions taken with you during this phase

- Licence gate: allow **0BSD** and **OFL-1.1**, keep `caniuse-lite` (CC-BY-4.0) and `@img/sharp*` as
  `devOnly` exceptions expiring 2027-04-30 — sharp is justified because the web app uses neither
  `next/image` nor `<img>`, verified by grep.
- Formatter: **Prettier only** (no ESLint yet).
- Dev fixtures: **keep and document** the seeded demo organizations.

## 8. Open items I recommend before or at the start of Phase 2

1. `git init` and push — CI, the licence gate and the audit job have no effect until the repository exists
   remotely. Check `git status` shows neither `.env` nor `var/`.
2. Pin one PostgreSQL version: local+CI run 17.10, deploy target is 16.
3. Decide where secrets come from in a real deployment — `.env.example` currently ships a placeholder
   `JWT_SECRET` and four dev database passwords, which is correct for a laptop and wrong for Hostinger.
4. Add a CSP (currently `contentSecurityPolicy: false`) and force `COOKIE_SECURE=true` in production; the
   config validator checks `JWT_SECRET` and `WEB_ORIGIN` but not the cookie flag.
5. Move throttling to Redis storage before running more than one API replica.
6. Alerting for `auth.refresh_reuse_detected` — it is logged today but nobody is told.
7. Build the two Docker images once on a machine with Docker, or delete them.
8. If any real registration happened during manual testing, delete that row (see
   [runbook.md](runbook.md#left-over-in-your-local-vaani_dev-from-browser-verification)).

---

**Stop here.** Phase 2 (leads, dialler, calls) begins only after you approve Phase 1.
