# Phase 4 report — Vaani CRM

**Status: Phase 4A (storage, queues, hardening, database tooling) is complete and this is the 4A gate.
Phase 4B (AI call processing) and 4D (expansion) have not been started, and 4B is blocked on a decision
from you (§6).** Note that the Phase 3 → Phase 4 usage gate in your brief — _at least 10 real agents using
the core calling workflow daily for two weeks_ — has still not happened. 4A is infrastructure work that was
worth doing regardless; it is not a substitute for that usage evidence.

Verified on 2026-11-02 on the local machine (Windows, Node 24.18.0, embedded PostgreSQL 17.10) **and** on
GitHub Actions, where the same tree runs against PostgreSQL 16.15. The work is committed and pushed:
`6d97d67` (Phase 4A), `c0c16e0` (Android SDK package list), `ecfede3` (gradlew executable bit).

```
npm run verify                exit 0   →  typecheck + 167 tests + build + licence gate
  typecheck                   exit 0   →  all four workspaces
  npm test                    exit 0   →  167 tests (47 shared / 33 db-RLS / 87 api)
  build                       exit 0   →  shared + api dist + web
  license:check               exit 0   →  approved exceptions only
  format:check                exit 0   →  Prettier

GitHub Actions run 41198455621 — all four jobs green (6m55s)
  verify                      ✓        →  PostgreSQL 16.15, 87 API + 33 RLS + 47 shared, licence gate
  android                     ✓        →  :app:testDebugUnitTest (30 tests), :app:assembleDebug, :app:checkLicenses
  images                      ✓        →  API and web Docker images build
  audit                       ✓        →  npm audit, reported without failing
```

## 1. Phase 4A scope, item by item

| Item                                                  | Delivered where                                                                                                | Verified by                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 4A-1 Pluggable recording storage                      | `apps/api/src/storage/{recording-driver,local-driver,s3-driver}.ts`, signed playback URL                       | `storage.spec.ts` (5 tests) against an in-process path-style S3 fake                    |
| 4A-1 Retention delete of files + rows                 | `storage/retention.service.ts`, `0014_recordings_retention.sql` (`recordings_delete_expired`)                  | `retention.spec.ts`, `rls.spec.ts` scope cases                                          |
| 4A-2 Push token un-register on sign-out               | `POST /devices/push-token/remove`, token ownership rules in `devices/push.service.ts`, Android session         | `push.spec.ts` (4 tests); **delivery to a real handset still unverified** (§3)          |
| 4A-3 Wrap-up edit screen                              | `apps/android/.../ui/WrapUpSheet.kt` on top of `PATCH /calls/:id`                                              | Android unit tests + CI build; **not run on a device this phase** (§3)                  |
| 4A-4 Explicit invalid bucket in sync                  | `CallLogSyncer.kt` accounting: every scanned entry lands in matched / discarded / invalid                      | `CallLogMappingTest.kt`, `ApiPayloadTest.kt`                                            |
| 4A-5 Redis throttling + BullMQ jobs                   | `common/redis.ts`, `common/rate-limit.guard.ts`, `queue/{queue.module,retention.queue}.ts`, `retention-cli.ts` | `throttle-storage.spec.ts` (6), `rate-limit.spec.ts` (3), `retention-queue.spec.ts` (5) |
| 4A-6 CSP + `COOKIE_SECURE` enforcement                | `common/security-headers.ts` + `main.ts`, `apps/web/next.config.ts`, production guards in `config.ts`          | `security-headers.spec.ts` (7), live header check on dev and production builds          |
| 4A-7 PostgreSQL 16                                    | `postgres:16-alpine` service in `.github/workflows/ci.yml`, `scripts/ci-db-prepare.mjs` gate                   | CI logs `server_version 16.15`; the gate fails the build on any other major             |
| Your data, from your database, no credentials in code | `scripts/db-query.mjs`, `packages/db/scripts/create-admin.mjs`, data dir at `~/VaaniData/pgdata`               | Used in this session against `vaniCrm` (§2.5)                                           |
| 4A-8 Desktop-width browser walkthrough                | —                                                                                                              | **Partly blocked by tooling** (§3.1) — structural pass completed, visual pass not       |
| 4A-9 Pilot kit                                        | —                                                                                                              | **Not started** (§5)                                                                    |

## 2. Implemented **and** tested

### 2.1 Recording storage and retention

- `STORAGE_DRIVER=local` (default) writes under the recording directory; `STORAGE_DRIVER=s3` requires bucket,
  region and credentials and refuses to start without them. No silent fallback to a half-configured cloud driver.
- Put, read, delete and checksum round-trip tested against an HTTP fake using path-style addressing;
  a playback URL is signed locally with the expiry it was given.
- A storage key that would escape the recording directory is refused — the path-traversal case is a test, not
  a code comment.
- `recordings_delete_expired(batch_size)` is `SECURITY DEFINER` (retention is the one job that must see every
  tenant at once), revocable from PUBLIC, granted only to `vaani_app`, and returns the storage keys of the rows
  it deleted so the matching files can be removed. The service refuses a batch size that would sweep the whole
  table at once.

### 2.2 Queues and throttling

- Throttle counters live in Redis: `INCR` opens the window, `PEXPIRE NX` fixes it, `PTTL` reads it back. A key
  that has lost its expiry is treated as a fresh window, and a Redis that cannot fix the window is refused rather
  than left as an eternal counter. A Redis error surfaces — the guard does **not** fail open.
- Call syncs are counted **per agent**, so one handset cannot spend the office IP's budget; sign-in stays
  per-IP because nobody is signed in yet.
- The retention sweep is one upserted BullMQ schedule, so a restart or a second replica cannot pile up cron
  entries. With `REDIS_URL` empty the queue stays inert and the CLI (`npm run retention`) is the only way to run
  it — which is exactly what a laptop without Redis needs, and what the dev API logs on boot.

### 2.3 Cookies and Content-Security-Policy

- Production refuses to start with `COOKIE_SECURE=false`, with a placeholder `JWT_SECRET`, or with an `http://`
  `WEB_ORIGIN`. `docker-compose.yml` refuses to interpolate `WEB_ORIGIN`, `COOKIE_SECURE` and
  `NEXT_PUBLIC_API_URL` at all, so a deployment cannot quietly lose them.
- The API sets its own CSP (`default-src 'none'`) on **every** response, including Express's HTML 404, verified
  in a test. `media-src 'self'` exists only so a pasted recording URL still plays in the browser's media viewer.
- The web CSP is generated from the same `NEXT_PUBLIC_API_URL` that `lib/api.ts` uses, so `connect-src` cannot
  drift from the origin the app actually calls.
- Residual, deliberate: `script-src 'unsafe-inline'` is still required by the Next.js App Router for its inline
  RSC payload scripts. A nonce (`experimental.csp.scriptSrcNonce`) forces dynamic rendering, so it is deferred,
  not forgotten.

### 2.4 PostgreSQL 16, without touching your data

A PG17 data directory cannot be reopened by a PG16 server. Converting your `vaniCrm` cluster would have risked
real rows for a version claim, so the split is: **CI proves 16** (`postgres:16-alpine`, migrations, reference
seed, all 167 tests, RLS suite), **local stays 17.10**. `scripts/ci-db-prepare.mjs` reads `SHOW server_version`
and fails the job if the major does not match `CI_PG_MAJOR`, and it creates the isolated `vaani_test` database
before any suite runs. Gate behaviour was proved locally in both directions before it was trusted in CI.

### 2.5 Reading your own database, with no credentials in code

- `npm run db:query` lists tables with row counts and RLS state, describes a table when given its name, and runs
  anything else as SQL. Writes are refused unless you pass `--write`. It reads `ADMIN_DATABASE_URL` from `.env`,
  which is git-ignored; no tracked file contains a password.
- `npm run db:admin <email> -- --org <slug>` takes the password from `VAANI_ADMIN_PASSWORD` for that one
  process, verifies the stored hash, and prints nothing that contains it.
- Used in this session against `vaniCrm`: a temporary owner account was created, used for the walkthrough, then
  suspended through `db:query --write`. `vaniCrm` is 27 tables / 14 migrations and the dashboards read from it.
- **Windows quirk worth knowing:** a multi-line query passed through `npm run db:query -- "…"` is split by
  `cmd.exe` at the first newline and arrives truncated. Pass one-line SQL through npm, or call
  `node scripts/db-query.mjs "…"` directly for multi-line queries.

### 2.6 The authenticated app, walked in a browser

Signed in as that temporary owner of `Meridian Realty` and walked **My Day**, **Team**, **Operations**, plus
**Leads** and **Audit log**. Every number came from `vaniCrm` through the API: Team showed 8 active teammates
with per-person open leads and 5 overdue follow-ups; Operations showed 8 leads created, 1 won (13%), 4 calls at
75% connected, 4m 42s average talk time, a stage funnel in Indian numbering format (₹72,00,000 …) and 7 sources;
Audit showed 15 events, the login itself included. The date-range control was exercised for real: narrowing to
2026-11-01→2026-11-02 refetched `GET /dashboards/operations?from=…&to=…` and correctly returned 0 new leads.
**Console was clean on every authenticated page — no CSP violation, no failed request** — and the CSP header is
present on the app document with `connect-src 'self' http://localhost:3001`.

## 3. Implemented but **not** verified

1. **Desktop-width visual pass (4A-8).** The in-app browser in this environment is pinned to a 578×570 CSS px
   viewport and refuses screenshots while its panel is hidden (`NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`); neither
   `window.resizeTo` nor OS-level window moves changed it. So §2.6 is a **structural** pass — real data, real
   requests, clean console — not a pixel check of the `lg:`/`xl:` layouts. Open the Browser panel and widen it
   and the same walkthrough can be re-run with screenshots.
2. **A real S3/R2 bucket.** The driver is proven against an in-process path-style HTTP fake. SigV4 against real
   AWS, virtual-hosted addressing, bucket policy and KMS behaviour are unproven — that needs your credentials.
3. **A real Redis.** No Redis server exists on this machine. Throttling and BullMQ are tested against fakes;
   multi-instance counter correctness and the scheduled sweep have never run against a live broker.
4. **FCM delivery.** `push.spec.ts` proves token lifecycle and delivery accounting against a stubbed FCM
   response. Actual notification delivery needs a Firebase project and a handset.
5. **Android on a device.** CI compiles the app, runs its 30 unit tests and enforces licences. Nothing was
   installed on an emulator or phone this phase, so the wrap-up edit screen (4A-3) and the invalid-bucket
   accounting (4A-4) are verified at unit level only.
6. **A recording in storage.** `call_recordings` has 0 rows in `vaniCrm`; signed-URL playback has never carried
   a real audio file end to end.
7. **`docker-compose` as a runtime.** Still no Docker on this machine. CI **builds** both images; it does not
   start the stack, so compose wiring (healthchecks, depends_on, real migrations on a fresh volume) is unproven.
8. **A real mail relay.** SMTP is implemented and covered by `apps/api/test/mail-smtp.spec.ts` against a local
   SMTP listener in this process: delivery of To/Subject/body/From, AUTH PLAIN and LOGIN, a rejected login
   stopping startup, and failures logged by error code without the recipient or password. No real provider has
   accepted a message yet, so DNS, SPF/DKIM alignment and inbox placement are unproven.
9. **CSP nonce.** Deferred as described in §2.3; `script-src 'unsafe-inline'` is a real, documented gap.

## 4. Defects found and fixed during this phase

- `db:query` listed tables with `t.relname` after joining on the wrong alias — a real 42703 error. Fixed, and the
  describe path moved to `pg_attribute` + `format_type` because `information_schema` printed `USER-DEFINED`
  for `citext`.
- CI's Android job died in `sdkmanager`: the YAML block scalar for `packages` reaches the tool as **one**
  multi-line package spec. Now a single space-separated line, and its `build-tools` matches the
  `buildToolsVersion` actually pinned in `build.gradle.kts` (35.0.0, not 36.0.0).
- `./gradlew: Permission denied` (exit 126): the wrapper was authored on Windows and carried no exec bit. Set with
  `git update-index --chmod=+x`; the blob itself is LF-clean, so nothing else was needed.
- The first production-build login attempt failed with **CORS**, not CSP — the running server was a stale
  `next start` still holding port 3000 and answering with the production policy. Identified by that policy, killed,
  and re-verified on the configured origin.
- The embedded cluster can be left in `processAlive: true, acceptingConnections: false` after a forced process
  teardown; `db:down` + `db:up` recovers it and data survives. Caught as an `ECONNREFUSED` in the RLS suite rather
  than assumed to be a code fault.

## 5. Not built (stated so the gap is unmissable)

- **4A-9 pilot kit, in progress**: SMTP transport, fail-closed release signing and the usage digest are built;
  still missing invite flow rehearsal with a second person and the real release keystore (nothing is
  distributable until you provide one).
- **Phase 4B** entirely: transcription, call summaries, suggested dispositions, QA scorecards, coaching.
  Blocked on your decision about the provider and on sending customer audio off your infrastructure (DPDP).
- **Phase 4D**: funnel analytics beyond the current stage table, follow-up channel routing, dialler campaigns,
  CSV exports.
- Billing, tenant isolation at the storage-bucket level, an admin console for support impersonation, and any
  telephony/SIP integration. Nothing invented here is claimed as done.

## 6. Decisions I need from you before the pilot

1. **Where recordings live.** Local disk (simplest, single node, backup is your problem) versus an S3-compatible
   bucket (Cloudflare R2 egress-free is the cheap option for audio; AWS `ap-south-1` is the conservative one).
   4A-1 supports both; I need the choice and the credentials to close §3.2.
2. **Who runs Redis.** A managed instance or a container on the same host. Without it, throttling stays
   single-process and the retention sweep only runs through `npm run retention`.
3. **A Firebase project** for push, and whether you want the debug APK on handsets now or a signed release
   build first (4A-9).
4. **SMTP** for real invites — the provider and the sending domain. The transport exists and fails closed; I need
   a relay (host, port, login if any) and a verified `MAIL_FROM` domain to prove one real delivery.
5. **DPDP stance on 4B.** Transcription means sending recorded customer audio to a third party. That is your
   compliance call, not a technical one, and I will not wire a provider into the pipeline without it.
6. **Housekeeping, still pending your confirmation:** the old local `vaani_dev` database still exists and holds
   one real personal email address. Say the word and I drop it; until then it stays untouched.

## 7. Update, 2026-11-02: SMTP shipped (4A-9, first slice)

After the gate above, production mail was the most damaging 4A-9 gap — `send()` logged `mail.transport_missing`
and dropped invitations and password resets. It now has a real transport:

- `MAIL_TRANSPORT=smtp` sends through nodemailer with `SMTP_HOST`/`PORT`/`SECURE` and an optional
  user/password pair. The API calls `transporter.verify()` at startup and **refuses to boot** if the relay is
  unreachable or rejects the credentials; production also requires an encrypted hop (STARTTLS on 587 is
  enough, a relay offering no TLS is refused). Production refuses the `file` transport outright.
- Logs carry `mail.sent` (message id + purpose) and `mail.send_failed` (purpose + error code). The recipient,
  body and password never reach a log line.
- `apps/api/test/mail-smtp.spec.ts` runs a real SMTP listener in-process: it checks the delivered
  To/Subject/body/From, exercises AUTH PLAIN/LOGIN, proves a bad password blocks startup, proves a production
  relay without TLS blocks startup, and proves a failed send is logged by code with no recipient or secret in
  the log. `npm run verify` exits 0 with 174 tests at that point (47 shared + 33 db + 94 api; 175 after §8),
  and the licence gate passes.
- `nodemailer` ships under **MIT-0** in every published version, which the licence gate rejected. MIT-0 is MIT
  minus the attribution clause, so it adds no obligation to a proprietary build; it is now in the approved set
  with the reasoning recorded in `DEPENDENCIES.md`. Say so if you want the gate to reject it anyway — the
  alternative is dropping SMTP.

Still unproven, and needing you: no real provider has accepted a message, so DNS, SPF/DKIM alignment and inbox
placement are untested. A failed send is logged but not retried and the HTTP request still succeeds.

**Release signing.** `assembleRelease`, `bundleRelease` and `installRelease` now depend on a
`verifyReleaseSigning` task that fails before compiling when any of `VAANI_KEYSTORE_PATH`,
`VAANI_KEYSTORE_PASSWORD`, `VAANI_KEY_ALIAS` or `VAANI_KEY_PASSWORD` is missing (or the keystore file does not
exist), or when `vaaniApiBase` is not https. There is no debug-key fallback. Verified locally with a throwaway
keystore outside the repository: the guard failed with nothing set, failed again with only the path set, passed
with all four, and `assembleRelease` produced an APK whose `apksigner --print-certs` shows
`CN=Vaani Pilot Test` (the debug certificate is absent) and whose DEX embeds the https base, not the
`10.0.2.2` alias. The keystore and that APK were deleted afterwards. Your real key is still needed; until then
no pilot build can be distributed.

**Weekly usage digest.** `npm run usage:digest` runs a `BEGIN READ ONLY` transaction over
`ADMIN_DATABASE_URL` and prints, per organization, seats, agents who called, calls, connect rate, talk
minutes, recordings and overdue / next-7-day follow-ups, plus how many agents called on at least 10 of the
last 14 days. It prints no names, phones, emails or notes. Run against `vaniCrm` on 2026-11-02 it reported
5 calls by 4 agents across the two organizations (Meridian 4 calls / 3 agents, Asha 1 / 1), 80% connected,
19 talk minutes, 0 recordings, and 4 agents with any call versus 0 calling daily — the gate is not met, as
expected with one week of demo data.

## 8. Update, 2026-11-02: lead export and daily operations trend (4D slice)

4B is still blocked on your transcription/DPDP decision, so I took the unambiguous half of 4D — data leaving
the product, and reading the existing data over time. Neither needed a schema change or a new provider.

- **Lead CSV export.** `GET /api/v1/leads/export` requires `leads.export` in addition to a lead-view
  permission, applies the same role scope and filters as the list, and caps at 50,000 rows (`X-Row-Count`, plus
  `X-Export-Truncated: true` when the cap is hit). The web page shows **Export CSV** only to roles holding the
  permission, and downloads the current filter selection rather than just the visible page.
- **Safe for spreadsheets.** The file is UTF-8 with a BOM so Excel shows Indian names correctly, cells with
  commas, quotes or newlines are quoted per RFC 4180, and any cell beginning with `=`, `+`, `-`, `@`, tab or CR
  is prefixed with an apostrophe. A lead name or company arrives from the public form, so without that guard a
  crafted name would execute as a formula when an operator opens the CSV.
- **Audited.** Every export writes `lead.exported` with the row count, the sort and whether it was truncated;
  the search text is deliberately not stored. Responses carry `Cache-Control: private, no-store`.
- **Operations daily trend.** The dashboard now returns one zero-filled point per day in the workspace
  timezone — leads created, calls, connected and won — alongside the existing funnel, and each funnel row now
  carries its share of non-archived leads. The page renders the trend newest-first; the series sums exactly to
  the period KPIs (asserted in tests). Ranges are capped at one year so the response stays bounded.
- **Tests.** `leads.spec.ts` (11 tests) covers the agent 403, CSV headers/filename, BOM, comma and quote
  escaping, formula neutralisation, a filtered export and the audit row. `calls.spec.ts` (8 tests) asserts 30
  daily points for the default range and that daily totals reconcile with the KPIs. `npm run typecheck` passes.

Still open in 4D: the follow-up message channel (needs a WhatsApp/SMS provider choice and the DPDP stance) and
dialler campaigns (needs telephony, which is not in the approved stack). 4B remains stopped until you approve
§6.5.
