# Vaani CRM

An India-first, call-led sales CRM for teams of 5–200 agents. This repository contains the
**Phase 1 foundation** — monorepo, database schema with row-level security, authentication and roles,
organization onboarding, the audit log, the public website and the design system — plus the **Phase 2 lead
slice** (leads, pipeline, CSV import/export, outbound webhooks), the **Phase 3 calling core** (call records,
consented recording sync, call-log privacy, My Day / Team / Operations and a native Android agent app) and the
**Phase 4 expansion**: follow-up email, dialler campaigns, and call transcripts/summaries/QA behind a provider
that stays off until an operator configures it. What is deliberately absent is listed at the bottom of this
file and in the phase reports.

Vaani CRM is an original product. It is not a copy of TeleCRM or any other CRM, and it shares
no source, text, logo, branding or visual design with any of them.

## What is here

| Path              | What it is                                                                                                                                                                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`        | NestJS 11 API. Global prefix `api/v1`, argon2id passwords, rotating refresh tokens, bearer + cookie auth, CSRF, permissions, audit, public forms, leads, pipeline, CSV import, webhooks, calls, recordings, follow-ups, campaigns, call intelligence, dashboards, devices. |
| `apps/web`        | Next.js 15 App Router. Public site, auth, onboarding, app shell, leads, pipeline, import, My Day, Team, Operations, follow-ups outbox, dialler campaigns and the call-intelligence panel on a lead.                                                                        |
| `apps/android`    | Native Kotlin/Compose agent app: My Day queue, one-tap dial, post-call wrap-up, call-log sync, consented recording upload, offline queue.                                                                                                                                  |
| `packages/shared` | Zod schemas, permissions matrix, plan definitions, phone normalisation, lead/call/QA constants, locale constants. Shared contract across API, web and Android.                                                                                                             |
| `packages/db`     | Eighteen SQL migrations, row-level security policies, grants, the migrate/seed scripts and the RLS integration suite.                                                                                                                                                      |
| `scripts`         | Local embedded PostgreSQL, the license gate and the copyright-header tool.                                                                                                                                                                                                 |

## Prerequisites

- Node.js 22 or newer (`npm --version` 10+).
- npm only. This repository uses npm workspaces; do not use pnpm or yarn — the lockfile will diverge.
- Docker is **optional**. `npm run db:up` starts a self-contained PostgreSQL for machines without Docker.
- For the Android app only: JDK 17, Android SDK 36, and an emulator or API 26+ device.

## Setup (PowerShell)

```powershell
git clone <your-repository-url> vaani-crm
cd vaani-crm

Copy-Item .env.example .env
notepad .env   # fill in the blanks: the three database URLs, the four DEV_DB_* passwords, JWT_SECRET.
               # Nothing in the template is a working secret and no script will guess one for you.

npm ci
npm run db:setup   # start PostgreSQL, apply the 19 migrations, load the reference seed
npm run dev        # API on http://localhost:3001, web on http://localhost:3000
```

The cluster's data lives in `DEV_DB_DATA_DIR` (`~/VaaniData/pgdata` unless you change it) — outside the
repository, so deleting the project folder never deletes the databases. Want an owner account instead of
registering? `npm run db:admin -- you@example.com --org <slug>` with `VAANI_ADMIN_PASSWORD` in the
environment; see [docs/runbook.md](docs/runbook.md).

Open <http://localhost:3000> and register. Mail is written to disk (`MAIL_TRANSPORT=file`), so
the verification link is in `var/mailbox` — open the newest `.json` file and copy the `token`
into the URL, or use the `/verify-email?token=...` link the file contains.

`npm run db:setup` is the whole first-time path. To start over:

```powershell
npm run db:reset    # drop the public schema, re-apply migrations, re-seed
npm run db:down     # stop the local PostgreSQL
```

To look at the data itself without a GUI client:

```powershell
npm run db:query                              # every table, its row count, and whether RLS guards it
npm run db:query -- leads                     # the columns of one table
npm run db:query -- "select name, phone from leads limit 20"
```

It uses `ADMIN_DATABASE_URL`, so it sees every organization's rows at once — the API never uses that
connection. Anything that changes data is refused unless you add `--write`.

## Commands

| Command                                   | What it does                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`                             | Runs the API (`ts-node` watch) and the web app together.                     |
| `npm run build`                           | Builds shared, then the API, then the web app.                               |
| `npm run typecheck`                       | Strict `tsc --noEmit` in every workspace.                                    |
| `npm test`                                | Builds `packages/shared`, then runs the shared, database RLS and API suites. |
| `npm run test -w @vaani/api`              | The API suite alone (jest, `--runInBand`).                                   |
| `npm run test -w @vaani/db`               | The RLS suite alone (vitest against `vaani_test`).                           |
| `npm run license:check`                   | Fails if any installed package falls outside the approved licences.          |
| `npm run format` / `format:check`         | Prettier over the repository. CI enforces `format:check`.                    |
| `npm run headers`                         | Adds the copyright and SPDX header to any source file missing it.            |
| `npm run verify`                          | typecheck → test → build → licence gate. The phase gate in one command.      |
| `npm run db:up` / `db:status` / `db:down` | Manage the local embedded PostgreSQL.                                        |
| `npm run db:admin -- …`                   | Create or recover an owner account (password from `VAANI_ADMIN_PASSWORD`).   |
| `npm run db:query`                        | List tables, describe one, or run SQL against the local database.            |
| `npm run migrate` / `db:seed`             | Apply migrations / load the reference seed against `.env`'s URLs.            |

The API test suite writes to a **separate** database, `vaani_api_test`, and refuses to run
against any database whose name does not end in `_test`. Your development database is never touched.

## First things to read

- [`docs/architecture.md`](docs/architecture.md) — modules, the request path, the data model and the RLS contract.
- [`docs/security.md`](docs/security.md) — auth, sessions, CSRF, permissions, audit, logging rules and the honest gap list.
- [`docs/runbook.md`](docs/runbook.md) — local setup, test databases, deployment, the walkthrough accounts left in the local development database, and what to do when something breaks.
- [`DEPENDENCIES.md`](DEPENDENCIES.md) — the licence policy, the approved build-time exceptions, and the current `npm audit` triage.

## Product status

Public site: home, features, pricing, integrations, use cases, security, help, contact, demo
request, plus the legal pages (terms, privacy, cookies, DPA). The web build emits 37 routes.

Signed-in: onboarding wizard (each step persisted server-side), My Day (`/app`), members, roles, audit log,
plan, settings, **leads list and detail**, **pipeline board**, **CSV import/export**, **Team**,
**Operations**, **Follow-ups** (outbox) and **Dialler campaigns**.

Lead visibility follows the role matrix: agents see their own leads, team leads see their team's, and
admin/manager/owner see the whole organization. Leads carry a stage, status, priority, owner, deal value
and next follow-up; every call, note, stage change and assignment appears on an append-only timeline.
CSV import previews and validates in the browser, then commits server-side with per-organization phone
dedupe. Outbound webhooks are signed with HMAC-SHA256.

Follow-ups: email is the only connected channel. A message goes to the address stored on the lead — the
request has no recipient field, so it cannot be used as an open relay. Delivery status comes from the mail
transport, and the message and its result are kept on the lead timeline. WhatsApp and SMS stay disabled until
a provider is connected; the API returns `PROVIDER_NOT_CONFIGURED` rather than pretending to send.

Dialler campaigns: create a campaign with an agent list and optional stage/source/priority filters, then
**Start** it once. Matching open leads are split round-robin or kept with their current owner, capped per
campaign, and each agent sees their share in My Day and the Android app. Metrics come from calls actually
placed after assignment.

Call intelligence: a lead screen lists its calls, and the panel can generate a transcript and summary, then
record a QA scorecard against a fixed six-item rubric. **Analysis is off by default** (`CALL_AI_PROVIDER=none`).
The demo `stub` provider never processes audio, labels its output as a demo transcript, and is refused in
production. `CALL_AI_PROVIDER=whisper` sends the stored recording to a self-hosted, OpenAI-compatible
`/v1/audio/transcriptions` server; the transcript is verbatim, the summary quotes it, and there is no hosted
vendor, generated disposition or audio-based sentiment.

Calling: an agent logs a wrap-up from the app or the API, idempotently by `clientCallId`. The Android app
reads the device call log under `READ_CALL_LOG`, sends the window to `/calls/sync`, and the **server**
stores only numbers matching that agent's own leads — everything else is discarded before storage. A
recording is accepted only as an agent-selected audio file, ≤ 25 MB, with explicit consent. My Day, Team
and Operations show queue, follow-ups, calls, connect rate and talk time.

Roles implemented as a fixed matrix: owner, admin, manager, team_lead, agent, qa_reviewer.

## Not built yet (deliberately out of Phase 4)

WhatsApp and SMS sending, email reply sync and a threaded conversation inbox, tasks and reminders as records,
API keys, webhook management UI, data export and a right-to-erasure workflow, billing checkout, push delivery
(no Firebase project configured), 2FA/SSO, organization deletion, on-device call recording, and AI coaching.
Call analysis is built behind a provider seam but **no real provider is configured**, so in this checkout the
analyse endpoint answers "not configured" and generates nothing. Leads can be exported as CSV
(permission-gated), and Operations shows a daily activity trend. Email can go through SMTP
(`MAIL_TRANSPORT=smtp`, verified at startup and mandatory in production) but no relay is configured in this
checkout, so no real message has been sent from it. Redis throttling and the BullMQ retention sweep now exist
but have never run against a live Redis — without `REDIS_URL` the queue stays inert and `npm run retention` is
the only sweep. Webhook delivery is still best-effort in-process.
Hindi strings exist for role/plan labels and navigation, but the app screens are English-first.

Read [`docs/phase-3-report.md`](docs/phase-3-report.md) for what Phase 3 verified, what it did not, and
the open items. The Phase 3 gate is operational: at least 10 real agents using the core calling workflow
daily for two weeks before Phase 4. Phase 4A (storage, queues, hardening, database tooling) is built and
verified against PostgreSQL 16 in CI; read [`docs/phase-4-report.md`](docs/phase-4-report.md) for what it
covered, what it deliberately did not, and the decisions it needs from you. That report also covers the
pilot kit started after the gate: SMTP that refuses to start without a working relay, release builds that
refuse to run without your key, and `npm run usage:digest` for the two-week gate count. Phase 4D (follow-up
email and dialler campaigns) and the 4B call-intelligence seam are in the same report; the self-hosted Whisper
provider added afterwards keeps the audio inside your own infrastructure and still needs your DPDP decision.

## Licence and ownership

**Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.**

Vaani CRM is proprietary software. The full terms are in [LICENSE](LICENSE): the source code, database
schema, API design, UI and visual design, product text, documentation, tests and the Android app belong to
the owner, and publishing this repository grants nobody any right to copy, modify, distribute, sublicense,
sell, host or rebrand it.

Third-party libraries are the one exception, and they cannot be relicensed by anyone: they stay under
their own licences and their notices must travel with any distribution. The complete inventory, the two
OFL-1.1 font notices in `licenses/`, the build-time exceptions and the attribution for `caniuse-lite` are
recorded in [DEPENDENCIES.md](DEPENDENCIES.md) and [license-exceptions.json](license-exceptions.json). The
Android runtime exceptions (Android SDK licence for Firebase, plus two POM metadata cases) are documented
in `apps/android/app/build.gradle.kts`.

Every source file carries the copyright and `SPDX-License-Identifier: UNLICENSED` header;
`npm run headers` adds it to any file that is missing one.
