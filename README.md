# Vaani CRM

An India-first, call-led sales CRM for teams of 5–200 agents. This repository contains the
**Phase 1 foundation** — the monorepo, database schema with row-level security, authentication and roles,
organization onboarding, the audit log, the public website and the design system — plus the **Phase 2 lead
slice**: leads, the pipeline board, CSV import and outbound webhooks. What is deliberately absent is listed
at the bottom of this file and in [`docs/phase-1-report.md`](docs/phase-1-report.md) and
[`docs/phase-2-report.md`](docs/phase-2-report.md).

Vaani CRM is an original product. It is not a copy of TeleCRM or any other CRM, and it shares
no source, text, logo, branding or visual design with any of them.

## What is here

| Path              | What it is                                                                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`        | NestJS 11 API. Global prefix `api/v1`, argon2id passwords, rotating refresh tokens, double-submit CSRF, role permissions, audit log, public forms, leads, pipeline, CSV import, webhooks. |
| `apps/web`        | Next.js 15 App Router. Public marketing site, auth pages, the onboarding wizard, the signed-in app shell, leads, pipeline board and import wizard.                                        |
| `packages/shared` | Zod schemas, permissions matrix, plan definitions, phone normalisation, lead constants, locale constants. Single source of truth for both apps.                                           |
| `packages/db`     | Eleven SQL migrations, row-level security policies, grants, the migrate/seed scripts and the RLS integration suite.                                                                       |
| `scripts`         | Local embedded PostgreSQL, the license gate and the copyright-header tool.                                                                                                                |

## Prerequisites

- Node.js 22 or newer (`npm --version` 10+).
- npm only. This repository uses npm workspaces; do not use pnpm or yarn — the lockfile will diverge.
- Docker is **optional**. `npm run db:up` starts a self-contained PostgreSQL for machines without Docker.

## Setup (PowerShell)

```powershell
git clone <your-repository-url> vaani-crm
cd vaani-crm

Copy-Item .env.example .env
notepad .env   # set JWT_SECRET to a unique 32+ character value before anything else

npm ci
npm run db:setup   # start PostgreSQL, apply the 11 migrations, load the reference seed
npm run dev        # API on http://localhost:3001, web on http://localhost:3000
```

Open <http://localhost:3000> and register. Mail is written to disk (`MAIL_TRANSPORT=file`), so
the verification link is in `var/mailbox` — open the newest `.json` file and copy the `token`
into the URL, or use the `/verify-email?token=...` link the file contains.

`npm run db:setup` is the whole first-time path. To start over:

```powershell
npm run db:reset    # drop the public schema, re-apply migrations, re-seed
npm run db:down     # stop the local PostgreSQL
```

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
| `npm run migrate` / `db:seed`             | Apply migrations / load the reference seed against `.env`'s URLs.            |

The API test suite writes to a **separate** database, `vaani_api_test`, and refuses to run
against any database whose name does not end in `_test`. It does not touch `vaani_dev`.

## First things to read

- [`docs/architecture.md`](docs/architecture.md) — modules, the request path, the data model and the RLS contract.
- [`docs/security.md`](docs/security.md) — auth, sessions, CSRF, permissions, audit, logging rules and the honest gap list.
- [`docs/runbook.md`](docs/runbook.md) — local setup, test databases, deployment, the walkthrough accounts left in `vaani_dev`, and what to do when something breaks.
- [`DEPENDENCIES.md`](DEPENDENCIES.md) — the licence policy, the approved build-time exceptions, and the current `npm audit` triage.

## Product status

Public site: home, features, pricing, integrations, use cases, security, help, contact, demo
request, plus the legal pages (terms, privacy, cookies, DPA). The web build emits 35 routes
(27 public/content pages plus app and auth screens).

Signed-in: onboarding wizard (each step persisted server-side), workspace home, members, roles, audit
log, plan, settings, **leads list and detail**, **pipeline board**, and **CSV import**.

Lead visibility follows the role matrix: agents see their own leads, team leads see their team's, and
admin/manager/owner see the whole organization. Leads carry a stage, status, priority, owner, deal value
and next follow-up; every call, note, stage change and assignment appears on an append-only timeline.
CSV import previews and validates in the browser, then commits server-side with per-organization phone
dedupe. Outbound `lead.created` / `lead.assigned` / `lead.stage_changed` webhooks are signed with
HMAC-SHA256.

Roles implemented as a fixed matrix: owner, admin, manager, team_lead, agent, qa_reviewer.

## Not built yet (deliberately out of Phase 3)

The call queue and dialler, tasks and reminders, WhatsApp and email conversations, reports/dashboards,
lead export, API keys, webhook management UI, data export and deletion jobs, retention purge jobs, billing
checkout, S3 uploads, AI scoring and QA, the Android app, Redis/BullMQ workers (webhook delivery is
best-effort in-process), real SMTP (`MAIL_TRANSPORT=smtp` is documented but not implemented), 2FA/SSO and
organization deletion. Hindi strings exist for role/plan labels and navigation, but the app screens are
English-first.

Read [`docs/phase-2-report.md`](docs/phase-2-report.md) for what Phase 2 verified, what it did not, and the
open items. Phase 3 does not start until you approve that report.

## Licence

Proprietary. `UNLICENSED` — see the header on every source file. Third-party terms are listed
in [`DEPENDENCIES.md`](DEPENDENCIES.md).
