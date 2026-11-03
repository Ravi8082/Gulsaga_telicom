# Vaani CRM — Local runbook

Windows PowerShell is the primary path (this project was developed on `win32`); bash equivalents are
noted where they differ.

## 1. Prerequisites

- Node.js **>= 22** (`engines` in [package.json](../package.json); developed on Node 24).
- npm workspaces — no pnpm/yarn; `npm ci` is what CI uses.
- **Docker is not required.** `npm run db:up` starts an embedded PostgreSQL so a machine without Docker
  still gets a working database. Docker is only needed for `docker-compose.yml`, which is described as
  unverified in [docs/phase-1-report.md](phase-1-report.md#3-implemented-but-not-verified).
- **`docker-compose.yml` is a deployment target, not a local stack.** Both app services run with
  `NODE_ENV=production`, so compose refuses to interpolate unless `WEB_ORIGIN` (https), `COOKIE_SECURE`
  (true) and `NEXT_PUBLIC_API_URL` (the public API origin, baked into the web bundle _and_ used for the CSP)
  are set in `.env`. Put a TLS-terminating proxy in front of ports 3000/3001 — the containers themselves
  speak plain HTTP, and a plain-HTTP session is now a startup failure rather than a silent
  downgrade of the session cookies.
- For the Android app: **JDK 17** and the **Android SDK** with platform 36 / build-tools 35.0.0, the version
  pinned by `buildToolsVersion` in [apps/android/app/build.gradle.kts](../apps/android/app/build.gradle.kts).
  The Gradle wrapper pins 8.13. A working emulator or handset on API 26+ is needed to run it.

## 2. First-time setup

```powershell
Copy-Item .env.example .env      # then fill in the blanks: section 3 lists them
npm ci
npm run db:setup                 # db:up -> migrate -> seed
npm run dev                      # api on :3001, web on :3000
```

bash: `cp .env.example .env`. `.env.example` deliberately contains **no** usable secret: the URLs,
`DEV_DB_ADMIN_PASSWORD`, `DEV_DB_APP_PASSWORD`, `DEV_DB_AUTH_PASSWORD` and `JWT_SECRET` have to be written
by whoever runs the stack, and every script fails with a named variable instead of inventing a password.
`npm run db:setup` builds `@vaani/shared` first because the seed script imports the permission and plan
definitions from it. Demo organizations and demo logins are only seeded when `VAANI_DEMO_PASSWORD` is set;
without it the seed writes reference data (permissions, system roles, plans) and nothing else.

The database cluster itself lives **outside this repository** — `~/VaaniData/pgdata` unless
`DEV_DB_DATA_DIR` says otherwise — so `git clean -fdx`, a re-clone or a deleted project folder cannot touch
the data.

Open <http://localhost:3000>. The API is <http://localhost:3001/api/v1> with `GET /healthz` and
`GET /readyz` (the latter actually queries Postgres).

## 3. Environment variables

`.env.example` is the reference; values below are the dev defaults.

| Key                                                                  | Default               | Notes                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `API_PORT`, `WEB_ORIGIN`, `API_ORIGIN`                               | 3001, :3000, :3001    | `WEB_ORIGIN` is the CORS **and** CSRF Origin allow-list — exact match.                                                                                                                                                                                           |
| `ADMIN_DATABASE_URL`                                                 | none — you write it   | migrations + seed + test provisioning only. Never used by the API at runtime.                                                                                                                                                                                    |
| `DATABASE_URL` (`vaani_app`) / `AUTH_DATABASE_URL` (`vaani_auth`)    | none — you write them | two pools, RLS-scoped and identity-only. They must carry the same passwords as the next row.                                                                                                                                                                     |
| `DEV_DB_PORT` / `DEV_DB_NAME` / `DEV_DB_TEST_NAME`                   | 55432 / none / none   | embedded cluster port and database names. A mixed-case name is kept as written, so the URLs must match it exactly.                                                                                                                                               |
| `DEV_DB_DATA_DIR`                                                    | `~/VaaniData/pgdata`  | where the cluster stores its data. Outside the repository on purpose; `db:up` refuses to start a new cluster while `var/pgdata` holds one.                                                                                                                       |
| `DEV_DB_ADMIN_USER` / `DEV_DB_ADMIN_PASSWORD`                        | `postgres` / none     | the superuser `scripts/dev-db.mjs` connects as to create databases; `ADMIN_DATABASE_URL` must use the same pair.                                                                                                                                                 |
| `DEV_DB_APP_PASSWORD` / `DEV_DB_AUTH_PASSWORD`                       | none                  | login passwords for `vaani_app` / `vaani_auth`. `migrate.mjs` refuses to guess them.                                                                                                                                                                             |
| `VAANI_DEMO_PASSWORD`                                                | none                  | set it to seed the demo organizations/accounts/leads/calls; empty leaves reference data only. Never printed.                                                                                                                                                     |
| `JWT_SECRET`                                                         | none                  | min 32 chars, generated by you. The API refuses to boot in production while it contains `dev-only`.                                                                                                                                                              |
| `CREDENTIAL_ENCRYPTION_KEY`                                          | none                  | 32 bytes, base64 (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). Seals webhook signing secrets at rest. Blank or a `dev-only` placeholder stops a production boot; losing it makes every stored secret unreadable.              |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`                 | 900, 30               |                                                                                                                                                                                                                                                                  |
| `LOGIN_MAX_FAILURES`, `LOGIN_LOCK_MINUTES`                           | 8, 15                 | lockout counters live in Postgres, so they survive restarts.                                                                                                                                                                                                     |
| `PASSWORD_RESET_TTL_MINUTES`, `EMAIL_VERIFICATION_TTL_HOURS`         | 30, 48                |                                                                                                                                                                                                                                                                  |
| `COOKIE_SECURE`                                                      | `false`               | **must be `true` in production** — the API refuses to boot without it (see security.md §1).                                                                                                                                                                      |
| `COOKIE_DOMAIN`                                                      | empty                 | leave empty on localhost.                                                                                                                                                                                                                                        |
| `TRUST_PROXY`                                                        | `false`               | set `true` behind one reverse proxy hop or throttling/IP-hashing are wrong.                                                                                                                                                                                      |
| `MAIL_TRANSPORT`                                                     | `file`                | `file` writes to `MAILBOX_DIR`; `smtp` sends through a relay. **Production must use `smtp`** — the API refuses to boot otherwise.                                                                                                                                |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`                              | empty, 587, `false`   | required when `MAIL_TRANSPORT=smtp`. 587 + `false` is STARTTLS; 465 + `true` is implicit TLS. The relay is verified at startup.                                                                                                                                  |
| `SMTP_USER`, `SMTP_PASSWORD`                                         | empty                 | both or neither. A rejected login stops the API from starting; neither value is ever logged.                                                                                                                                                                     |
| `MAILBOX_DIR`                                                        | `var/mailbox`         | git-ignored, files written `0600`.                                                                                                                                                                                                                               |
| `REDIS_URL`                                                          | empty                 | empty: one process's throttle counters, sweep by hand. Set it to share the budget across replicas and let the API schedule the sweep.                                                                                                                            |
| `STORAGE_DRIVER`                                                     | `local`               | `local` or `s3`. `s3` is required for more than one API replica.                                                                                                                                                                                                 |
| `RECORDING_DIR`                                                      | `var/recordings`      | `local` driver only; consented files written `0600`. Git-ignored.                                                                                                                                                                                                |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | empty                 | all four required when `STORAGE_DRIVER=s3`; the API refuses to boot otherwise.                                                                                                                                                                                   |
| `S3_ENDPOINT`                                                        | empty                 | S3-compatible URL (Cloudflare R2); forces path style when set.                                                                                                                                                                                                   |
| `RECORDING_URL_TTL_SECONDS`                                          | `300`                 | lifetime of a presigned playback link (`s3` driver only).                                                                                                                                                                                                        |
| `RETENTION_BATCH`                                                    | `200`                 | rows per pass for `npm run recordings:retention`; 1-1000.                                                                                                                                                                                                        |
| `RATE_LIMIT_PER_MINUTE`                                              | `120`                 | global per-agent budget; sign-in, public forms and call writes keep tighter per-route limits.                                                                                                                                                                    |
| `RETENTION_CRON`                                                     | `10 2 * * *`          | 5-field cron for the queued sweep; used only when `REDIS_URL` is set.                                                                                                                                                                                            |
| `RETENTION_TIMEZONE`                                                 | `Asia/Kolkata`        | IANA zone the sweep cron is read in.                                                                                                                                                                                                                             |
| `WEBHOOK_MAX_ATTEMPTS`                                               | `6`                   | sends per queued event before it is dead-lettered; 1-20.                                                                                                                                                                                                         |
| `WEBHOOK_BACKOFF_SECONDS`                                            | `30`                  | first retry delay, doubled each attempt up to a one-hour ceiling.                                                                                                                                                                                                |
| `WEBHOOK_BATCH` / `WEBHOOK_LEASE_SECONDS`                            | 25, 120               | outbox rows claimed per drain; seconds before an abandoned `delivering` lease is reclaimed.                                                                                                                                                                      |
| `WEBHOOK_TIMEOUT_MS`                                                 | `5000`                | per-request receiver timeout; 500-30000.                                                                                                                                                                                                                         |
| `WEBHOOK_POLL_SECONDS` / `WEBHOOK_AUTO_DRAIN`                        | 15, `true`            | drain cadence. With `REDIS_URL` it is a BullMQ repeatable job, otherwise an in-process timer; `false` leaves draining to the operator.                                                                                                                           |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`              | empty                 | all set or all blank; blank disables push and the app reports it.                                                                                                                                                                                                |
| `CALL_AI_PROVIDER`                                                   | `none`                | `none` refuses analysis with `503`. `stub` is a demo provider that never touches audio and is **refused in production**. `whisper` posts the recording to `WHISPER_BASE_URL` (a self-hosted, OpenAI-compatible server) and refuses to boot if that URL is blank. |

`.env` is git-ignored, and every secret line in `.env.example` is blank on purpose — no script falls back
to a default, so a missing value fails loudly instead of silently using a guessable one. Keep the database
passwords out of the repository entirely: rotate them with `ALTER ROLE`, update `.env`, and never commit a
file that contains them.

## 4. Day-to-day commands

| Command                       | What it does                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `npm run db:up`               | start the embedded PostgreSQL on `DEV_DB_PORT` (initialises the cluster on first run) |
| `npm run db:status`           | report whether it is running                                                          |
| `npm run db:down`             | stop it (data stays in `DEV_DB_DATA_DIR`, outside the repository)                     |
| `npm run db:migrate`          | apply pending migrations, recorded in `schema_migrations`                             |
| `npm run db:seed`             | idempotent permissions/roles/plans + demo organizations                               |
| `npm run db:admin`            | create or re-password an owner account; the password comes from the environment       |
| `npm run db:query`            | list every table with its row count, describe one, or run SQL                         |
| `npm run usage:digest`        | read-only weekly usage per organization and the pilot-gate count                      |
| `npm run credentials:encrypt` | report (or, with `--apply`, seal) webhook secrets still stored as plaintext           |
| `npm run webhooks:drain`      | drain the outbound webhook queue by hand (up to 50 batches), prints JSON              |
| `npm run db:reset`            | `migrate --reset` (drops schema `public`) then re-seed                                |
| `npm run dev`                 | API + web concurrently, shared rebuilt first                                          |
| `npm test`                    | shared (vitest) → db (vitest, needs `db:up`) → api (jest, needs `db:up`)              |
| `npm run typecheck`           | all workspaces                                                                        |
| `npm run build`               | shared, api, web (prints the route list)                                              |
| `npm run format`              | prettier `--write .` — CI runs `format:check`, so format before pushing               |
| `npm run license:check`       | licence gate over `node_modules`, including scoped packages                           |
| `npm run headers`             | add the copyright/SPDX header to any file missing it                                  |
| `npm run verify`              | `typecheck && test && build && license:check` — the phase gate                        |

### Sealing webhook secrets (Phase 6D, once per deployment)

Migration 0025 adds a `NOT VALID` CHECK to `webhook_endpoints.secret`, so new rows must be ciphertext while
rows created before the upgrade are unconverted. The conversion is the operator's step because the key lives
in the API's environment, not in Postgres:

1. Set `CREDENTIAL_ENCRYPTION_KEY` in `.env` (32 bytes base64) and restart the API.
2. `npm run credentials:encrypt` — read-only; prints how many endpoints still hold plaintext.
3. `npm run credentials:encrypt -- --apply` — seals that batch (max `--batch`, default 200) and prints
   `{"converted":n,"remaining":m}`. Repeat until `remaining` is 0.
4. `npm run credentials:encrypt -- --validate` — runs `ALTER TABLE … VALIDATE CONSTRAINT`. From then on no
   role, including `vaani_app`, can write a plaintext secret.

The CLI reads through `ADMIN_DATABASE_URL` because it spans every workspace; the API never uses that
connection. Until the sweep is done, a delivery to an unconverted endpoint fails closed with
`credential_unreadable` in `webhook_deliveries` — it is not sent unsigned. There is no un-seal: keep
`CREDENTIAL_ENCRYPTION_KEY` in the secret manager, or the stored secrets must be reset by replacing those
endpoints.

### Outbound webhooks (Phase 5D + 6C)

- **Settings → Outbound webhooks** (owner/admin, `integrations.manage`) lists endpoints with their event
  subscriptions, last success, last failure and failure count. Creating one shows the HMAC signing secret
  once; the list never returns it.
- **Rotate** replaces the secret in place after a confirmation and shows the new value once. Every delivery
  claimed after that point — including events already queued — is signed with the new secret, so update the
  receiver first or accept failed attempts until you do. The change is audited as
  `integrations.webhook_secret_rotated`.
- **Delivery queue** shows what is waiting, retrying or dead with the last error class and the next attempt
  time, and offers **Retry now** for a retrying row or **Resend** for a dead one. It refreshes every 30
  seconds and re-reads the same `GET /webhooks/outbox` the API exposes.
- With `WEBHOOK_AUTO_DRAIN=false` nothing is sent until an operator runs the drain:
  `npm run webhooks:drain` prints one JSON line (`claimed`, `delivered`, `retrying`, `dead`, `rounds`) and
  exits; put it on a host cron every minute. It is safe alongside a running API because the claim function
  leases rows.

### Hosted lead forms (Phase 6A)

- Create and manage forms in **Administration → Lead forms**. The list shows live, paused and "not accepting"
  states; the last means the owner and creator have both left the workspace and no active member remains as
  the fallback.
- The embed code is an `<iframe>` pointing at `<NEXT_PUBLIC_SITE_URL>/f/<token>`; the fetch snippet posts JSON
  to `<NEXT_PUBLIC_API_URL>/public/lead-forms/<token>/submissions`. Both are copyable from the form card and
  need no API key.
- The hosted page reads the form server-side from the API, so the web deployment needs a reachable
  `NEXT_PUBLIC_API_URL` at runtime, not only at build time.
- Pausing takes effect immediately for both rendering and submissions. Deleting is permanent and cascades the
  submission log; erase the lead first if its submission row should be scrubbed instead of dropped.
- Inspect submissions from a shell:
  `npm run db:query -- "select created_at, outcome, name, phone_e164 from lead_form_submissions order by created_at desc limit 20"`.
- A token is a bearer link. To rotate it, delete the form and create a new one; there is no in-place rotation
  in this phase.

### Incentive estimates (Phase 6B)

- Owners and admins manage rules in **Workspace → Incentives**. An agent sees only their own estimate; a
  team lead sees their team; a manager and above see the workspace. The period defaults to the current month
  in the workspace timezone and can be any range up to 366 days.
- A rule pays on one metric: connected calls, talk minutes or won leads. Rate slabs are contiguous from 0 and
  the last is open-ended ("No limit"). The cap, if any, applies after the slabs, per person per period.
- Changing rates always adds a version. Saved versions cannot be edited or deleted, so fix a mistake by adding
  a corrected version with a later effective date; a version dated today changes today's estimate onward, not
  earlier periods.
- Pausing a rule removes it from every preview immediately and keeps its versions for history. Resuming
  brings it back with the same version timeline.
- Nothing is paid out. The estimate is computed per request; no payout, ledger or invoice row is written.
  Close a period by capturing the screen before payroll if a signed-off figure is needed.
- Inspect rules from a shell:
  `npm run db:query -- "select r.name, r.metric, r.is_active, v.version, v.tiers, v.cap_inr, v.effective_from from incentive_rules r join incentive_rule_versions v on v.rule_id = r.id order by r.created_at, v.version"`.
  A `won_leads` number outside expectations usually means the lead's `won_at` moved — check
  `select name, status, won_at, owner_user_id from leads where organization_id = '…' and status = 'won'`.

### Call transcription (self-hosted Whisper)

- The API calls a server **you** run; there is no hosted AI vendor in this tree. It speaks the
  OpenAI-compatible contract: `POST {WHISPER_BASE_URL}/v1/audio/transcriptions` with multipart `file` and
  `model`, plus `Authorization: Bearer <WHISPER_API_KEY>` only when that variable is set.
  faster-whisper-server and Speaches expose this route; a bare whisper.cpp `whisper-server` does not.
- Set `CALL_AI_PROVIDER=whisper` and `WHISPER_BASE_URL`. The API refuses to boot with the provider on and
  the URL empty. Leave `WHISPER_LANGUAGE` empty to let the server detect per call (the transcript row then
  records `auto`), or pin `en`/`hi` when every agent speaks the same language.
- What is generated: the verbatim transcript, and a summary that quotes its first whole sentences. The
  suggested disposition stays empty, the score stays empty, and sentiment still comes from the outcome the
  agent recorded — not from the audio.
- Check the server on its own:
  `curl -sS -F file=@sample.mp3 -F model=whisper-1 http://127.0.0.1:9000/v1/audio/transcriptions` should
  answer `{"text":"…"}`. Then analyse a call from **Calls → a call → Analysis**; a failure there is logged
  as `ai.transcribe_unreachable`, `ai.transcribe_rejected` or `ai.transcribe_empty` with a status and model
  only — never the audio, the transcript or the URL.
- A call without a recording is refused with `422 RECORDING_REQUIRED` before any audio is read. The
  provider reads at most 25 MB (the upload limit) and gives up after `WHISPER_TIMEOUT_MS`.

### Browsing the database

`npm run db:query` is the zero-setup way to read the data: no arguments lists every table with its row
count and whether RLS is enabled on it, one bare word describes that table's columns, and anything else
runs as SQL. It connects through `ADMIN_DATABASE_URL`, so it shows rows from **all** organizations in one
place — exactly what the API can never do. Statements that change data are refused unless `--write` is
passed.

```bash
npm run db:query                        # tables, row counts, rls on/off
npm run db:query -- leads               # columns and types of one table
npm run db:query -- "select name, phone from leads limit 20"
npm run db:query --write -- "update leads set archived_at = now() where id = '…'"
```

For a graphical client (DBeaver, pgAdmin, TablePlus) create a PostgreSQL connection with the same
credentials that are in `.env`: host `127.0.0.1`, port `DEV_DB_PORT` (55432 by default), database
`DEV_DB_NAME`, user `DEV_DB_ADMIN_USER`, password `DEV_DB_ADMIN_PASSWORD`. Connect as `vaani_app` instead
if you want to see RLS in action — an un-set `app.current_org_id` makes tenant tables return zero rows.
Either way that password stays in `.env`; do not paste it into a saved connection file inside the
repository.

### Weekly usage digest

`npm run usage:digest` answers the pilot question — are real agents calling every day? — without
printing a lead, phone number or email. It runs a read-only transaction (`BEGIN READ ONLY`) through
`ADMIN_DATABASE_URL` and reports, per organization: active seats, agents who made calls, call count,
connect rate, talk minutes, recordings, and overdue / next-7-day follow-ups. A pilot-gate block counts
agents who called on at least 10 of the last 14 days.

```bash
npm run usage:digest                    # last 7 days
npm run usage:digest -- --days 14       # the two-week gate window
npm run usage:digest -- --days 14 --json
```

A Monday cron or Task Scheduler entry is enough for a weekly record; append to a git-ignored file rather
than mailing it, since no verified relay is configured yet:

```bash
0 9 * * MON cd /path/to/repo && npm run usage:digest -- --days 14 >> var/usage.log
```

### Android

Run these from `apps/android` (bash; PowerShell uses `.\gradlew.bat`):

```bash
./gradlew :app:testDebugUnitTest      # 34 JVM tests
./gradlew :app:assembleDebug          # debug APK at app/build/outputs/apk/debug/
./gradlew :app:checkLicenses          # licence gate over the Android classpaths
./gradlew :app:installDebug           # to a running emulator/device
```

#### Release build

`assembleRelease`, `bundleRelease` and `installRelease` refuse to run unless the signing key and an HTTPS
API base are supplied. There is no fallback to the debug key — an APK signed with it cannot be updated by a
properly signed build. The four values come from the environment; never put them in the repository or in
`gradle.properties`:

| Variable                  | What it is                                          |
| ------------------------- | --------------------------------------------------- |
| `VAANI_KEYSTORE_PATH`     | path to the `.jks`/`.keystore` file                 |
| `VAANI_KEYSTORE_PASSWORD` | keystore password                                   |
| `VAANI_KEY_ALIAS`         | key alias inside the keystore                       |
| `VAANI_KEY_PASSWORD`      | password for that key (often the same as the store) |

```bash
VAANI_KEYSTORE_PATH=… VAANI_KEYSTORE_PASSWORD=… VAANI_KEY_ALIAS=… VAANI_KEY_PASSWORD=… \
  ./gradlew :app:assembleRelease -PvaaniApiBase=https://crm.example.com/api/v1
./gradlew :app:verifyReleaseSigning      # the guard on its own; fails when anything is missing
```

Create the keystore once with `keytool -genkeypair -keystore vaani-release.jks -alias vaani -keyalg RSA
-keysize 4096 -validity 10000` and keep it out of the repository. Back it up: losing it means no update
can ever replace the installed app.

The default API base is `http://10.0.2.2:3001/api/v1`, which is the emulator's alias for the host machine.
Override it for a handset with `-PvaaniApiBase=http://<host-lan-ip>:3001/api/v1`; the debug build permits
cleartext only for `10.0.2.2`, `localhost` and `127.0.0.1`, so a LAN IP needs the HTTPS API or a debug
manifest change. Sign in with a seeded account (section 6) — the app uses `POST /auth/mobile/login`, not
the browser cookie flow.

If `services.gradle.org` is unreachable, the wrapper cannot download Gradle. Use a locally installed
Gradle 8.13 (`gradle :app:assembleDebug`) instead of fighting the download.

Tests need a running database and always create/replace `vaani_api_test` (`setup-env.ts` refuses any name
that is not `vaani_*_test`, and rewrites `.env` URLs to point at it — the data in `DEV_DB_NAME` is
untouched). `npm run db:query` uses `ADMIN_DATABASE_URL` from `.env`, which keeps pointing at the
development database even while the API suite runs.

## 5. Email

### 5.1 Development: the file mailbox

Verification, reset and invitation links are written as JSON files to `var/mailbox/`. Two ways to get a
link:

1. `GET http://localhost:3001/api/v1/public/dev-mailbox` returns the recent messages as JSON. The register,
   onboarding and members screens link straight to it while `NODE_ENV` is not production, where the
   endpoint is hard-404. There is no styled web page for it — the JSON is the interface.
2. `Get-ChildItem var/mailbox | Sort-Object LastWriteTime | Select-Object -Last 1` then open the file.

Each message carries `to`, `subject`, `text` and the raw `actionUrl` / token. The API tests extract the
token from the newest file for the same reason.

### 5.2 Production: SMTP

Set `MAIL_TRANSPORT=smtp` plus `SMTP_HOST`/`SMTP_PORT`/`SMTP_SECURE` and, if the relay wants a login,
`SMTP_USER`/`SMTP_PASSWORD` in `.env`. At startup the API connects, authenticates and disconnects
(`transporter.verify()`); if that fails it logs `mail.transport_failed` with the relay's error code and
**exits**, so a bad password or a blocked port cannot leave invitations silently undelivered. In production
the hop must be encrypted as well: STARTTLS on 587 satisfies this, a relay that offers no TLS is refused.
`mail.sent` carries nodemailer's message id and the purpose; `mail.send_failed` carries the purpose and the
error code only — never the recipient, the body or the password.

Two limits worth knowing before a pilot:

- A send that fails after startup is logged and **not retried**, and the HTTP request still succeeds. The
  invitation or reset row exists, so re-sending is a deliberate action, not an automatic one. Queued retries
  over BullMQ are not built.
- Nothing has been sent through a real provider from this repository yet (no relay is configured here); the
  transport is covered by `apps/api/test/mail-smtp.spec.ts` against a local SMTP listener. The first real
  message — ideally a test invite to your own address — is the acceptance check.

## 6. Accounts

### Seeded by `npm run db:seed` (safe to rely on)

All demo users share one password: the `VAANI_DEMO_PASSWORD` you passed while seeding. It is never stored
in the repository, never printed by the seed script and never written into these docs.

On the owner's machine the demo accounts were re-set to random values once `vaniCrm` became the real
database, so `demo@vaani.local` no longer signs in there — use the account created by `npm run db:admin`
(section 6) and, if you need the demo logins again, re-run the seed with a password you choose.

| Sign in as          | Name          | Role                                                 |
| ------------------- | ------------- | ---------------------------------------------------- |
| `demo@vaani.local`  | Devansh Mehta | **owner** of Meridian Realty, agent in Asha Coaching |
| `priya@vaani.local` | Priya Nair    | manager, Meridian Realty                             |
| `arjun@vaani.local` | Arjun Rao     | team_lead (Property desk), Meridian                  |
| `sara@vaani.local`  | Sara Khan     | agent (Property desk), Hindi locale                  |
| `rohit@vaani.local` | Rohit Sharma  | agent (NRI desk)                                     |
| `meera@vaani.local` | Meera Iyer    | qa_reviewer                                          |
| `asha@vaani.local`  | Asha Verma    | **owner** of Asha Coaching                           |

On a freshly seeded database, `demo@vaani.local` is the account to use for walkthroughs: `switch-org` lists
both organizations, so it demonstrates multi-tenancy in one browser (on this machine its password was
rotated, so use the owner account instead). There is also a pending invitation for `kabir@example.com`
(agent, 7-day expiry) whose token is **not** recoverable — the seed stores only its hash, so use the
in-app invitation flow if you need a live link.

### Creating an owner account

```bash
VAANI_ADMIN_PASSWORD='…' VAANI_ADMIN_NAME='Ravi Pal' npm run db:admin -- you@example.com \
  --org meridian-realty --org asha-coaching
```

`packages/db/scripts/create-admin.mjs` reads the password from `VAANI_ADMIN_PASSWORD` only — it is never a
command-line argument to the script, never written to a file, and never printed (the script re-derives the
stored Argon2 hash and reports whether it verifies). Re-running it for the same email rotates the password
and clears `locked_until` / `failed_login_count`, so it is also the recovery path for a locked account. The
`--org` flags are required to link anything; there is no cross-organization platform role yet (`vaani_platform`
exists in the schema but no login uses it), so an "admin" is an `owner` in each organization it is told about.

The `users` row is written through `ADMIN_DATABASE_URL`, which bypasses RLS. That is the only place the API
stack uses that connection: request traffic stays on `vaani_app` / `vaani_auth`, so an owner still reads only
its own organizations.

### Left over in the previous local `vaani_dev` from browser verification

The dev database was renamed (currently `vaniCrm`, created fresh from migrations + seed), so the rows below
are in the older `vaani_dev` cluster database rather than the active one. That database additionally held
ad-hoc accounts created while clicking through the UI:
`owner.phase1@vaani.test`, `agent.riya@vaani.test`, `leak.check@vaani.test`, `walker.phase1@vaani.test`,
`agent.phase1@example.com`, organizations `Nisha Test Studio`, `Northline Estates` and
`Walker Demo Estates`, and **one registration with a real personal email address** entered during manual
testing. That last row is PII; it exists only inside your local cluster data directory (outside the
repository since the `DEV_DB_DATA_DIR` move, and never committed) and is deliberately not written into this
documentation. Dropping the old database is the clean way to lose it:
`npm run db:admin`-style admin connection, then `DROP DATABASE vaani_dev;` — confirm first that nothing in it
is still needed.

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

- **PostgreSQL version skew — and where it is gated.** Local `npm run db:up` runs embedded PostgreSQL
  **17.10**; `docker-compose.yml`, the deployment target **and CI** use PostgreSQL **16**. CI is the proof:
  the `verify` job starts `postgres:16-alpine` as a service container and
  [scripts/ci-db-prepare.mjs](../scripts/ci-db-prepare.mjs) fails the job outright if
  `SHOW server_version` answers any other major version, so the 14 migrations, the 33 RLS tests and the API
  suite all run on 16. The local cluster is deliberately **not** downgraded: a PG17 data directory cannot be
  opened by PG16, so switching it would mean dump-and-restore and a chance of losing real rows for no extra
  evidence. Consequence to respect: a green local run still says nothing about 16 — read the CI run instead,
  and note that the first CI run on 16 happens with the push that introduces it.
- **Android is emulator-tested only.** The app has not run on a physical handset or SIM. Emulator screenshots
  are displayed scaled (a 1080×2400 device shown at 900×2000), so tap coordinates read from an image are
  misleading; use `adb shell uiautomator dump` bounds for scripted taps.
- **Docker is not installed on this machine**, but CI has built both images (`images` job) on
  `ubuntu-latest`. They have still never been **started**, and `docker-compose.yml` has not been run anywhere.
  Treat runtime behaviour as untested even though the builds succeed.
- The web Dockerfile deliberately keeps `node_modules` and `.next` because `next.config.ts` does not set
  `output: 'standalone'`. Setting it would make the image much smaller.
- **`NEXT_PUBLIC_API_URL` feeds two things.** `lib/api.ts` uses it for every browser fetch, and
  `next.config.ts` derives `connect-src` in the CSP from the same value. It is inlined at build time, so it
  must be set **before `next build`**, not only in the runtime environment — otherwise the built bundle
  calls `http://localhost:3001` and the production policy blocks it. The API URL in that variable must be
  the public origin (`https://api.example.com/api/v1`), and `COOKIE_SECURE=true` is then mandatory: the API
  refuses to start in production without it.
- `npm run test` must be run from the repository root; running the api workspace alone still works, but the
  db suite needs the shared build.
- This folder **is a git repository** since 2026-10-31, with `origin` pointing at the private GitHub repo.
  `.gitignore` keeps `.env`, `var/`, `node_modules` and build output out of history; check `git status` before
  any `git add -A` anyway.

## 8. CI

[.github/workflows/ci.yml](../.github/workflows/ci.yml) has four jobs:

1. `verify` — node 22, `npm ci`, then the job writes its **own** `.env` with throwaway values (`openssl rand`
   for the two login roles, and a container password derived from `github.run_id`), because `.env.example`
   deliberately carries no password at all. The database is **not** the embedded cluster: the job starts a
   `postgres:16-alpine` service container, and `node scripts/ci-db-prepare.mjs` refuses to continue unless
   `SHOW server_version` answers 16.x, then creates the `DEV_DB_TEST_NAME` database the RLS suite expects.
   After that: typecheck, `npm run test` (shared → db → api), `format:check`, build, licence gate.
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
`.local` and `.internal` are rejected at creation (`422`). Since Phase 5D an event is queued in
`webhook_outbox` **inside** the lead transaction and sent by a later drain, so the first question is whether
the row is queued at all, then whether a drain is running. Open **Settings → Delivery queue** (owner/admin,
`integrations.manage`) — it lists status, attempts, `last_error` and the next attempt time, refreshes every
30 seconds, and has **Retry now** / **Resend** buttons. The same data is at `GET /api/v1/webhooks/outbox`
(session-only) and in the SQL below. Then check, in order:

- `status = 'pending'` and nothing moves → no drain is running. `WEBHOOK_AUTO_DRAIN=false`, or a process with
  `REDIS_URL` set but the API not started, leaves events waiting. Run the API, or set `WEBHOOK_POLL_SECONDS`,
  or drain by hand with `npm run webhooks:drain` (safe alongside a running API — the claim leases rows).
- `status = 'retrying'` → the receiver answered non-2xx or timed out (`WEBHOOK_TIMEOUT_MS`, default 5 s).
  It retries on `nextAttemptAt` with doubling backoff, capped at one hour.
- `status = 'delivering'` for longer than `WEBHOOK_LEASE_SECONDS` → a worker died mid-send; the next drain
  reclaims the lease on its own.
- `status = 'dead'` → `WEBHOOK_MAX_ATTEMPTS` (default 6) is exhausted. Fix the receiver, then press
  **Resend** in Settings → Delivery queue (or `POST /api/v1/webhooks/outbox/:id/replay`) to reset it to
  `pending` with `attempts = 0`. Replaying is audited as `integrations.webhook_replayed`.
- The endpoint is switched off (`is_active = false`) → its queued rows wait; they do not burn attempts and
  resume when it is re-activated.

`last_success_at`, `last_failure_at` and `failure_count` on `webhook_endpoints` summarise the receiver, and
every individual attempt stays in the append-only `webhook_deliveries` (queries below). The `error` column
holds the HTTP status or the exception class only — never a response body. A lead deleted through approved
erasure also has its queued events deleted, so an erased lead cannot leave through the queue.

**An agent gets `404` for a lead they can see in a list elsewhere.** Visibility is `own`/`team`/`all`.
`leads.view.own` only returns leads where `owner_user_id` is that user; `leads.view.team` adds leads on their
active team. Assignment changes require `leads.assign`.

**Call-log sync reports numbers as `discarded`.** Correct behaviour, not a bug: the server inserts a call only
when the number matches one of the **signed-in agent's own non-archived leads**. A number owned by a
teammate, an archived lead or an unknown number is counted as discarded and never stored. The five counters
are disjoint and always sum to `received`: `matched` (stored as a new call), `discarded` (number not yours),
`duplicates` (already synced), `invalid` (start time in the future or more than 90 days old, counted with a
`time_future`/`time_too_old` reason per entry) and `failed` (unparseable number or a rejected insert). The
app labels the same buckets as Recorded / Discarded / Duplicates / Skipped.

**Recording upload returns `422 CONSENT_REQUIRED`.** The `x-recording-consent: confirmed` header is missing.
The app sends it only after the agent ticks the confirmation; a direct API call must send it too. `413`
means the file is over 25 MB; `422` with a `file` field means the MIME type is not in the audio allow-list.

**`GET /calls/:id/recording` returns `404` after a redeploy.** The recording row is in PostgreSQL but the
file was written to another replica's `RECORDING_DIR`. That is what the local driver cannot do; run
`STORAGE_DRIVER=s3` with a bucket (AWS S3 or R2) for any deployment with more than one API process. The
redirect target is a bucket URL, so a `403` there means the bucket policy or keys are wrong rather than the
CRM permission check.

**A `500` on recording upload with `STORAGE_DRIVER=s3`.** The API keeps the message generic on purpose
(bucket names and signed URLs carry credentials). Check the bucket exists in `S3_REGION`, that the key has
`s3:PutObject`, and that `S3_ENDPOINT` is the account URL for R2. The process exits at boot, rather than
failing later, if `S3_BUCKET`/`S3_REGION`/`S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` are incomplete.

**Retention sweep.** The sweep deletes recordings older than each organization's
`data_retention_policies.recording_days`, sets `calls.recording_status = 'none'`, removes the object through
the active driver and writes one `call.recording_retention_swept` audit row per organization. In the same
pass it deletes follow-up messages past `message_days` and transcripts past `transcript_days` (removing each
expired transcript's derived summary and sentiment too), auditing them as `follow_up.retention_swept` and
`call.transcript_retention_swept`. It is safe to re-run. With `REDIS_URL` set, the API upserts one BullMQ scheduler (`RETENTION_CRON` in
`RETENTION_TIMEZONE`) and a worker in the same process runs it; the scheduler id is fixed, so restarting or
running several replicas does not pile up crons. With `REDIS_URL` empty nothing is scheduled and you must
run `npm run recordings:retention` from a host cron yourself.

**Rate limits.** Every signed-in agent gets `RATE_LIMIT_PER_MINUTE` requests per minute, counted against
their user id rather than the office IP. Tighter per-route budgets sit on top: 15/min for
`POST /calls/sync`, 60/min for logging or editing a wrap-up, and the existing IP-based limits for sign-in
(8/min), registration (6/min) and public forms. A rejected request returns `429` with code `RATE_LIMITED`;
the app queues the wrap-up and retries on the next sync. With `REDIS_URL` empty the counters live in one
process, so a second API replica counts separately — set it before scaling out.

**Push is not arriving.** `PushService` returns `skipped` when `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL` and
`FCM_PRIVATE_KEY` are blank. This build has no Firebase project, so no push is expected; the app says
"Push delivery is not configured in this build". Local follow-up reminders still work.

## 10. Inspecting Phase 2 data

There is no web UI for import batches, and no per-attempt webhook history UI: **Settings → Delivery queue**
shows what is still waiting, retrying or dead, but the full `webhook_deliveries` log below is SQL-only. Use
`ADMIN_DATABASE_URL` (which bypasses RLS — local/operator use only, never the API role) to inspect them:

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
without deleting the file leaves an orphan; the API deletes both, so prefer the endpoint. Expired files are
purged by `npm run recordings:retention` (or the BullMQ sweep when `REDIS_URL` is set).

## 12. Inspecting Phase 5 data

Use `ADMIN_DATABASE_URL` (bypasses RLS — local/operator use only). `GET /api/v1/webhooks/outbox` and
`POST /api/v1/webhooks/outbox/:id/replay` cover the common queue cases from the API side; these queries are
for when you need the raw rows.

```sql
-- what is waiting, and when the next attempt is due (a delivered row is deleted, so whatever
-- is in this table has not left yet)
SELECT status, count(*) FROM webhook_outbox GROUP BY status ORDER BY status;
SELECT o.created_at, o.event_type, o.status, o.attempts, o.next_attempt_at,
       o.last_error, e.url
FROM webhook_outbox o JOIN webhook_endpoints e ON e.id = o.endpoint_id
ORDER BY o.next_attempt_at LIMIT 30;

-- dead-lettered events an operator has to decide about
SELECT id, event_type, attempts, last_error, updated_at
FROM webhook_outbox WHERE status = 'dead' ORDER BY updated_at DESC;

-- open work by assignee
SELECT u.full_name AS assignee, count(*) FILTER (WHERE t.due_at < now()) AS overdue,
       count(*) FILTER (WHERE t.due_at >= now()) AS later,
       min(t.due_at) FILTER (WHERE t.status = 'open') AS earliest
FROM tasks t
JOIN users u ON u.id = t.assigned_user_id
WHERE t.status = 'open'
GROUP BY u.full_name ORDER BY overdue DESC;

-- keys that are live, expiring soon or already dead weight
SELECT k.name, k.key_prefix, k.scopes, k.last_used_at, k.expires_at, k.revoked_at,
       u.email AS owner, o.name AS organization
FROM api_keys k
JOIN users u ON u.id = k.created_by
JOIN organizations o ON o.id = k.organization_id
ORDER BY k.revoked_at NULLS FIRST, k.expires_at;

-- erasure queue: the decision trail, not the person
SELECT created_at, status, lead_name, reason, requested_by, decided_by, completed_at
FROM data_erasure_requests ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 30;
```

A completed erasure row has `lead_name = NULL` on purpose — see security.md §12. The lead it describes is
already gone, along with its activities, calls, recordings, transcripts, insights, QA reviews, follow-ups,
tasks, campaign links and any event that was still queued for it.

## Pilot rehearsal before the first two weeks

This is the one pilot step that needs two people: an owner and a colleague with a different inbox and a
phone. Do it once before counting usage, because it touches every integration at once (relay, invite token,
web onboarding, mobile sign-in, call sync, dashboard).

1. Confirm the relay: start the API and look for `mail.transport_ready`. If it is absent, fix `SMTP_*` before
   going further — the API will not have started.
2. As the owner on the web app: **Members → Invite**, using the colleague's real address and role `agent`.
   Give it a team name you will recognise.
3. The colleague opens the email on their phone, follows the invite link, sets a password, and lands on
   My Day. If the email is missing, check spam and the relay's delivery log; do not continue until a real
   message arrives — that delivery is the acceptance test for SMTP.
4. The colleague installs the release APK (`assembleRelease` with your keystore) and signs in through
   `POST /auth/mobile/login`.
5. The colleague calls one lead from My Day, wraps up the call, and syncs. On the owner's **Operations**
   screen the call must appear with the right agent and lead within a minute, and no call from the
   colleague's personal log may appear.
6. Optional but worth it: trigger a password reset for the colleague and confirm the link works once and
   only once.
7. Remove or suspend the test member if the colleague is not staying in the pilot, then run
   `npm run usage:digest -- --days 14` and record the result.

If any step fails, the pilot has not started; the failure will otherwise show up as "agents are not using
it" two weeks later.
