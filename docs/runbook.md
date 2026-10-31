# Vaani CRM — Local runbook

Windows PowerShell is the primary path (this project was developed on `win32`); bash equivalents are
noted where they differ.

## 1. Prerequisites

- Node.js **>= 22** (`engines` in [package.json](../package.json); developed on Node 24).
- npm workspaces — no pnpm/yarn; `npm ci` is what CI uses.
- **Docker is not required.** `npm run db:up` starts an embedded PostgreSQL so a machine without Docker
  still gets a working database. Docker is only needed for `docker-compose.yml`, which is described as
  unverified in [docs/phase-1-report.md](phase-1-report.md#3-implemented-but-not-verified).
- For the Android app: **JDK 17** and the **Android SDK** with platform 36 / build-tools 36.0.0. The Gradle
  wrapper pins 8.13. A working emulator or handset on API 26+ is needed to run it.

## 2. First-time setup

```powershell
Copy-Item .env.example .env      # then read section 3: the placeholders must stay local
npm ci
npm run db:setup                 # db:up -> migrate -> seed
npm run dev                      # api on :3001, web on :3000
```

bash: `cp .env.example .env`. `npm run db:setup` builds `@vaani/shared` first because the seed script
imports the permission and plan definitions from it.

Open <http://localhost:3000>. The API is <http://localhost:3001/api/v1> with `GET /healthz` and
`GET /readyz` (the latter actually queries Postgres).

## 3. Environment variables

`.env.example` is the reference; values below are the dev defaults.

| Key                                                               | Default                                       | Notes                                                                            |
| ----------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| `API_PORT`, `WEB_ORIGIN`, `API_ORIGIN`                            | 3001, :3000, :3001                            | `WEB_ORIGIN` is the CORS **and** CSRF Origin allow-list — exact match.           |
| `ADMIN_DATABASE_URL`                                              | `postgres:postgres@127.0.0.1:55432/vaani_dev` | migrations + seed + test provisioning only. Never used by the API at runtime.    |
| `DATABASE_URL` (`vaani_app`) / `AUTH_DATABASE_URL` (`vaani_auth`) | dev passwords in `.env`                       | two pools, RLS-scoped and identity-only.                                         |
| `DEV_DB_PORT` / `DEV_DB_NAME` / `DEV_DB_TEST_NAME`                | 55432 / `vaani_dev` / `vaani_test`            | embedded cluster ports and names.                                                |
| `JWT_SECRET`                                                      | `dev-only-…`                                  | min 32 chars. API refuses to boot in production while it contains `dev-only`.    |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`              | 900, 30                                       |                                                                                  |
| `LOGIN_MAX_FAILURES`, `LOGIN_LOCK_MINUTES`                        | 8, 15                                         | lockout counters live in Postgres, so they survive restarts.                     |
| `PASSWORD_RESET_TTL_MINUTES`, `EMAIL_VERIFICATION_TTL_HOURS`      | 30, 48                                        |                                                                                  |
| `COOKIE_SECURE`                                                   | `false`                                       | **must be `true` in production** — nothing enforces it yet (see security.md §1). |
| `COOKIE_DOMAIN`                                                   | empty                                         | leave empty on localhost.                                                        |
| `TRUST_PROXY`                                                     | `false`                                       | set `true` behind one reverse proxy hop or throttling/IP-hashing are wrong.      |
| `MAIL_TRANSPORT`                                                  | `file`                                        | `smtp` is not implemented; it logs `mail.transport_missing`.                     |
| `MAILBOX_DIR`                                                     | `var/mailbox`                                 | git-ignored, files written `0600`.                                               |
| `REDIS_URL`                                                       | empty                                         | parsed, **never used** (webhook delivery and jobs run in-process).               |
| `RECORDING_DIR`                                                   | `var/recordings`                              | where consented recording files are written (`0600`). Git-ignored.               |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`           | empty                                         | all set or all blank; blank disables push and the app reports it.                |

`.env` is git-ignored. If you use this project for anything real, replace `JWT_SECRET` and all four
database passwords before the first commit of a real deployment, and note that
[docs/phase-1-report.md](phase-1-report.md) lists the placeholder secrets that are currently in
`.env.example`.

## 4. Day-to-day commands

| Command                 | What it does                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `npm run db:up`         | start embedded PostgreSQL 17 on `DEV_DB_PORT` (initialises the cluster on first run) |
| `npm run db:status`     | report whether it is running                                                         |
| `npm run db:down`       | stop it (data stays in `var/pgdata`)                                                 |
| `npm run db:migrate`    | apply pending migrations, recorded in `schema_migrations`                            |
| `npm run db:seed`       | idempotent permissions/roles/plans + demo organizations                              |
| `npm run db:reset`      | `migrate --reset` (drops schema `public`) then re-seed                               |
| `npm run dev`           | API + web concurrently, shared rebuilt first                                         |
| `npm test`              | shared (vitest) → db (vitest, needs `db:up`) → api (jest, needs `db:up`)             |
| `npm run typecheck`     | all workspaces                                                                       |
| `npm run build`         | shared, api, web (prints the route list)                                             |
| `npm run format`        | prettier `--write .` — CI runs `format:check`, so format before pushing              |
| `npm run license:check` | licence gate over `node_modules`, including scoped packages                          |
| `npm run headers`       | add the copyright/SPDX header to any file missing it                                 |
| `npm run verify`        | `typecheck && test && build && license:check` — the phase gate                       |

### Android

Run these from `apps/android` (bash; PowerShell uses `.\gradlew.bat`):

```bash
./gradlew :app:testDebugUnitTest      # 26 JVM tests
./gradlew :app:assembleDebug          # debug APK at app/build/outputs/apk/debug/
./gradlew :app:checkLicenses          # licence gate over the Android classpaths
./gradlew :app:installDebug           # to a running emulator/device
```

The default API base is `http://10.0.2.2:3001/api/v1`, which is the emulator's alias for the host machine.
Override it for a handset with `-PvaaniApiBase=http://<host-lan-ip>:3001/api/v1`; the debug build permits
cleartext only for `10.0.2.2`, `localhost` and `127.0.0.1`, so a LAN IP needs the HTTPS API or a debug
manifest change. Sign in with a seeded account (section 6) — the app uses `POST /auth/mobile/login`, not
the browser cookie flow.

If `services.gradle.org` is unreachable, the wrapper cannot download Gradle. Use a locally installed
Gradle 8.13 (`gradle :app:assembleDebug`) instead of fighting the download.

Tests need a running database and always create/replace `vaani_api_test` (`setup-env.ts` refuses any name
that is not `vaani_*_test`, and rewrites `.env` URLs to point at it — your `vaani_dev` data is untouched).

## 5. Reading email without SMTP

Verification, reset and invitation links are written as JSON files to `var/mailbox/`. Two ways to get a
link:

1. `GET http://localhost:3001/api/v1/public/dev-mailbox` returns the recent messages as JSON. The register,
   onboarding and members screens link straight to it while `NODE_ENV` is not production, where the
   endpoint is hard-404. There is no styled web page for it — the JSON is the interface.
2. `Get-ChildItem var/mailbox | Sort-Object LastWriteTime | Select-Object -Last 1` then open the file.

Each message carries `to`, `subject`, `text` and the raw `actionUrl` / token. The API tests extract the
token from the newest file for the same reason.

## 6. Accounts

### Seeded by `npm run db:seed` (safe to rely on)

Password for every demo user: **`VaaniDemo2026!`** (printed by the seed script).

| Sign in as          | Name          | Role                                                 |
| ------------------- | ------------- | ---------------------------------------------------- |
| `demo@vaani.local`  | Devansh Mehta | **owner** of Meridian Realty, agent in Asha Coaching |
| `priya@vaani.local` | Priya Nair    | manager, Meridian Realty                             |
| `arjun@vaani.local` | Arjun Rao     | team_lead (Property desk), Meridian                  |
| `sara@vaani.local`  | Sara Khan     | agent (Property desk), Hindi locale                  |
| `rohit@vaani.local` | Rohit Sharma  | agent (NRI desk)                                     |
| `meera@vaani.local` | Meera Iyer    | qa_reviewer                                          |
| `asha@vaani.local`  | Asha Verma    | **owner** of Asha Coaching                           |

`demo@vaani.local` is the account to use for walkthroughs: `switch-org` lists both organizations, so it
demonstrates multi-tenancy in one browser. There is also a pending invitation for `kabir@example.com`
(agent, 7-day expiry) whose token is **not** recoverable — the seed stores only its hash, so use the
in-app invitation flow if you need a live link.

### Left over in your local `vaani_dev` from browser verification

The local database additionally holds ad-hoc accounts created while clicking through the UI:
`owner.phase1@vaani.test`, `agent.riya@vaani.test`, `leak.check@vaani.test`, `walker.phase1@vaani.test`,
`agent.phase1@example.com`, organizations `Nisha Test Studio`, `Northline Estates` and
`Walker Demo Estates`, and **one registration with a real personal email address** entered during manual
testing. That last row is PII; it is only in your local `var/pgdata` (git-ignored) and is deliberately not
written into this documentation.

Phase 2 browser verification added synthetic rows to Meridian Realty: lead **Browser Test Lead**
(`9876501234`, later assigned to Rohit) and three CSV-imported leads (`Priya Sharma`, `Rahul Verma`,
`Meena Iyer`); a seeded lead, `Imran Qureshi`, was moved to Qualified. They all use fictional names and
disposable numbers. Delete the four browser-created rows with
`DELETE FROM leads WHERE name IN ('Browser Test Lead','Priya Sharma','Rahul Verma','Meena Iyer');`
`lead_imports` rows referencing them can go the same way.

To get back to a clean, seed-only state:

```powershell
npm run db:reset   # drops schema public, re-applies migrations, re-seeds
```

Or remove just the manual rows (run with `ADMIN_DATABASE_URL`; substitute the personal address yourself
rather than pasting it into a file):

```sql
DELETE FROM organizations WHERE slug IN ('nisha-test-studio','northline-estates','walker-demo-estates');
DELETE FROM users WHERE email LIKE '%@vaani.test' OR email = 'agent.phase1@example.com';
```

Note for whoever rotates credentials: during browser verification a sign-in password was briefly visible
in a development URL. It was a throwaway `@vaani.test` account, not a seeded demo account — either reset
that password or delete the row as above.

## 7. Known environment quirks

- **PostgreSQL version skew.** Local and CI use embedded PostgreSQL **17.10**; `docker-compose.yml` and
  the deployment target are PostgreSQL **16**. Nothing in Phase 1–3 uses a version-specific feature
  (migrations 0009–0013 are plain DDL), but do not conclude "it works on 16" from a green local run.
  Pin one version before the first real deployment.
- **Android is emulator-tested only.** The app has not run on a physical handset or SIM. Emulator screenshots
  are displayed scaled (a 1080×2400 device shown at 900×2000), so tap coordinates read from an image are
  misleading; use `adb shell uiautomator dump` bounds for scripted taps.
- **Docker is not installed on this machine**, but CI has built both images (`images` job) on
  `ubuntu-latest`. They have still never been **started**, and `docker-compose.yml` has not been run anywhere.
  Treat runtime behaviour as untested even though the builds succeed.
- The web Dockerfile deliberately keeps `node_modules` and `.next` because `next.config.ts` does not set
  `output: 'standalone'`. Setting it would make the image much smaller.
- `npm run test` must be run from the repository root; running the api workspace alone still works, but the
  db suite needs the shared build.
- This folder **is a git repository** since 2026-10-31, with `origin` pointing at the private GitHub repo.
  `.gitignore` keeps `.env`, `var/`, `node_modules` and build output out of history; check `git status` before
  any `git add -A` anyway.

## 8. CI

[.github/workflows/ci.yml](../.github/workflows/ci.yml) has three jobs:

1. `verify` — node 22, `npm ci`, `cp .env.example .env` **before** `npm run db:up` (the embedded cluster
   reads `DEV_DB_*` at init time), typecheck, tests, `format:check`, build, licence gate, then `db:down`
   on `if: always()`.
2. `images` — builds both Dockerfiles on `ubuntu-latest`. Builds are verified; running the images is not.
3. `audit` — `npm audit --audit-level=high || true`, advisory, see `DEPENDENCIES.md`.
4. `android` — JDK 17, Android SDK 36, `:app:testDebugUnitTest`, `:app:assembleDebug`,
   `:app:checkLicenses`, then uploads `vaani-debug-apk`. **This job has not run on GitHub yet** — Phase 3
   has not been pushed.

`permissions: contents: read` is set at workflow level.

## 9. Incident playbooks

**`403 "Security check failed"` on a signed-in mutation.** The `x-csrf-token` header is missing or no longer
matches `vaani_csrf`. Normal causes: a code path calling `fetch`/axios directly instead of through
`lib/api.ts`, or a stale cookie after `COOKIE_DOMAIN` changed. Refresh the page; if it persists, check the
header is actually sent (it is stripped for cross-origin requests).

**`403 "Request origin is not allowed"`.** The caller's `Origin` is not exactly `WEB_ORIGIN`. If you moved
the web app to another port/host, update `WEB_ORIGIN` and restart the API — a trailing slash is trimmed but
nothing else is forgiving.

**`401` immediately after login.** Session row expired or revoked; also expected if `vaani_rt` is not being
stored (its cookie path is `/api/v1/auth`, so a proxy that rewrites prefixes breaks refresh).

**`NO_ACTIVE_ORG`.** Correct behaviour: the user has no `organization_members` row. Have them create an
organization (`POST /api/v1/orgs`) or accept an invitation.

**`auth.refresh_reuse_detected` in the logs.** A rotated refresh token was replayed. The whole token family
is revoked, so that user is logged out everywhere. Confirm it is the same user/device before escalating:
a browser with two tabs and an old token can trip this benignly; from an unexpected IP it is a live session
theft and you should treat the account as compromised.

**`password authentication failed for user "vaani_auth"` in tests.** First check the test environment, not
the role: [apps/api/test/setup-env.ts](../apps/api/test/setup-env.ts) reads `.env` itself and throws a named
error for any missing key. A literal `undefined` in a connection string means `.env` lost a line, not that
the role is broken.

**Licence gate passed unexpectedly.** Confirm it is walking scoped packages — the count it prints should be
in the hundreds. See the scoped-folder hole and its fix in [DEPENDENCIES.md](../DEPENDENCIES.md).

**CSV preview says 0 importable.** Read the issue list first: it is either an invalid Indian mobile number, a
duplicate inside the file, or a phone that already exists in this organization. Dedupe is per organization on
the normalized `+91` form, so `98765 43210`, `+91 98765 43210` and `098765 43210` are the same lead. Nothing
is written until commit, so fixing the file and previewing again is safe.

**CSV commit returns `409 CONFLICT`.** That batch was already committed. A preview is single-use by design;
start a new preview from the corrected file rather than retrying the commit.

**A webhook is not arriving.** The endpoint must be a public `https://` URL; IP literals, `localhost`,
`.local` and `.internal` are rejected at creation (`422`). Delivery is best-effort with a 5 s timeout, no
retry, and runs after the lead transaction commits, so an API restart in between loses the attempt. Any
non-2xx is recorded as a failure; look at `last_success_at`, `last_failure_at` and `failure_count` on
`webhook_endpoints`, and at the newest rows of `webhook_deliveries` (queries below). The `error` column holds
the HTTP status or the exception class only.

**An agent gets `404` for a lead they can see in a list elsewhere.** Visibility is `own`/`team`/`all`.
`leads.view.own` only returns leads where `owner_user_id` is that user; `leads.view.team` adds leads on their
active team. Assignment changes require `leads.assign`.

**Call-log sync reports numbers as `discarded`.** Correct behaviour, not a bug: the server inserts a call only
when the number matches one of the **signed-in agent's own non-archived leads**. A number owned by a
teammate, an archived lead or an unknown number is counted as discarded and never stored. Separately,
entries with an unparseable phone, a future start time or a start older than 90 days are dropped before
counting, so `received` can exceed the other counters; that silent bucket is a known gap.

**Recording upload returns `422 CONSENT_REQUIRED`.** The `x-recording-consent: confirmed` header is missing.
The app sends it only after the agent ticks the confirmation; a direct API call must send it too. `413`
means the file is over 25 MB; `422` with a `file` field means the MIME type is not in the audio allow-list.

**`GET /calls/:id/recording` returns `404` after a redeploy.** The recording row is in PostgreSQL but the
file is on the previous replica's local disk (`RECORDING_DIR`). Local-disk storage is a Phase 3 limitation;
move to S3/R2 before running more than one API replica.

**Push is not arriving.** `PushService` returns `skipped` when `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL` and
`FCM_PRIVATE_KEY` are blank. This build has no Firebase project, so no push is expected; the app says
"Push delivery is not configured in this build". Local follow-up reminders still work.

## 10. Inspecting Phase 2 data

There is no web UI for import batches or webhook deliveries yet. Use `ADMIN_DATABASE_URL` (which bypasses
RLS — local/operator use only, never the API role) to inspect them:

```sql
-- recent imports and their counts
SELECT id, file_name, status, total_rows, imported_rows, skipped_rows, failed_rows, created_at
FROM lead_imports ORDER BY created_at DESC LIMIT 20;

-- endpoint health
SELECT url, event_types, last_success_at, last_failure_at, failure_count
FROM webhook_endpoints ORDER BY created_at DESC;

-- recent delivery attempts
SELECT d.created_at, e.url, d.event_type, d.status_code, d.error, d.duration_ms
FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
ORDER BY d.created_at DESC LIMIT 20;
```

The CSV file itself is never stored. `lead_imports.rows` holds only the normalized candidate rows that were
importable at preview time; committed batches keep them, and nothing purges old previews yet.

## 11. Inspecting Phase 3 data

Use `ADMIN_DATABASE_URL` (bypasses RLS — local/operator use only):

```sql
-- recent calls with agent, lead and recording state
SELECT c.started_at, c.direction, c.source, c.outcome, c.duration_seconds,
       u.full_name AS agent, l.name AS lead, c.recording_status
FROM calls c
JOIN users u ON u.id = c.agent_user_id
JOIN leads l ON l.id = c.lead_id
ORDER BY c.started_at DESC LIMIT 30;

-- sync runs: counts only, no phone numbers
SELECT created_at, actor_email, summary, metadata
FROM audit_logs WHERE action = 'call.sync_run'
ORDER BY created_at DESC LIMIT 20;

-- recordings and consent evidence
SELECT r.created_at, r.mime_type, r.size_bytes, r.consent_confirmed_at, r.storage_key
FROM call_recordings r ORDER BY r.created_at DESC LIMIT 20;

-- registered devices
SELECT user_id, platform, device_label, created_at, last_seen_at
FROM device_push_tokens ORDER BY created_at DESC;
```

Recording files are under `var/recordings/<org-id>/<call-id>-<uuid>.<ext>` (git-ignored). Deleting a row
without deleting the file leaves an orphan; the API deletes both, so prefer the endpoint. There is no
retention purge yet.
