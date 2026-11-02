# Phase 4 report — Vaani CRM

**Status: Phase 4A (storage, queues, hardening, database tooling) is complete and this is the 4A gate.
The remaining 4D surface — follow-up messages and dialler campaigns (§9) — and the call-intelligence half of
4B (§10) were built afterwards and are covered by the same test suite. The AI part of 4B ships behind a
provider seam that is switched off by default: no audio is processed and no third party is contacted until
you choose a provider (§6.5).** Note that the Phase 3 → Phase 4 usage gate in your brief — _at least 10 real
agents using the core calling workflow daily for two weeks_ — has still not happened. 4A is infrastructure
work that was worth doing regardless; it is not a substitute for that usage evidence.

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
  it deleted so the matching files can be removed. The CLI, config and queue cap the batch at 1–1000; the
  service itself does not reject a large batch, so a scheduled run over a small table can still remove every
  expired row in one pass (which is the intent of the 25-batch loop, not a safety brake).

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
- **A real AI provider.** 4B's pipeline, schema and screens exist (§10), but `CALL_AI_PROVIDER` accepts only
  `none` and `stub` in this tree. The stub writes an explicitly-labelled demo transcript without touching
  audio; nothing sends customer audio anywhere. A real provider needs your DPDP decision (§6.5) and code.
- **Coaching, whisper/barge-in, live assist, call scoring from audio.** The QA scorecard is a human review
  form; nothing scores calls automatically.
- **WhatsApp and SMS sending, and reply sync.** The follow-up channel stores and shows email only; the other
  channels are refused with `503` rather than faked (§9). No inbound message ingestion.
- **Telephony/SIP integration.** Dialler campaigns assign leads to agents; the dial itself is still the
  handset's own dialler through the Android app. There is no predictive dialling or call bridging.
- Billing, tenant isolation at the storage-bucket level, and an admin console for support impersonation.
  Nothing invented here is claimed as done.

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
5. **DPDP stance on transcription.** Transcription means sending recorded customer audio to a third party. That
   is your compliance call, not a technical one. The provider seam is built and switched off (§10); I need your
   decision on the provider and on where audio may be processed before wiring one in.
6. **A WhatsApp or SMS provider**, if you want those follow-up channels to actually send. Email is connected
   through the SMTP relay; the other two channels refuse to pretend.
7. **Housekeeping, still pending your confirmation:** the old local `vaani_dev` database still exists and holds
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
  the log. `npm run verify` exits 0 with 174 tests at that point (47 shared + 33 db + 94 api), and the licence
  gate passes. The current tree stands at 192 tests (§11).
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

## 9. Update, 2026-11-02: follow-up messages and dialler campaigns (4D)

The two 4D surfaces that §8 left open are now built, with the boundaries stated rather than papered over.

**Follow-up messages** (`follow_up_messages`, migration `0015`, RLS in `0016`).

- `POST /api/v1/follow-ups` sends **email only**, through the same mail transport as invitations and resets.
  WhatsApp and SMS are refused with `503 PROVIDER_NOT_CONFIGURED` before anything is written; they are shown
  disabled in the composer rather than pretending to send. Sending requires `follow_ups.send` (owner, admin,
  manager, team lead and agent) and is throttled to 20 per minute.
- The recipient is always the address stored on the lead — the request carries the lead id, channel, subject
  and body, and no recipient field at all, so the endpoint cannot be used as an open relay to an arbitrary
  address. The lead must be inside the caller's lead scope and not archived; a lead without an email is a
  `422`, not a silent no-op.
- The transport answer is recorded honestly: `sent` with a provider reference, or `failed` with the error code,
  in both cases with the same message body. A duplicate send is a new message row, and every attempt lands on
  the lead timeline and the audit trail (`follow_up.sent` / `follow_up.failed`) with neither the address nor the
  body in the audit summary. Messages follow `data_retention_policies.message_days` (730 by default) through the
  `SECURITY DEFINER` sweep in `0016`, so the same retention job that handles calls can remove them.
- Web: a composer on the lead detail page (channel select, subject, 2,000-character body, per-lead history with
  sent/failed state) and an `/app/follow-ups` outbox with channel filter, delivery counts and pagination. Both
  are gated by lead-view permissions; the composer is hidden for archived leads.

**Dialler campaigns** (`dialler_campaigns`, `campaign_agents`, `campaign_leads`).

- `GET/POST /api/v1/campaigns`, `GET /campaigns/:id`, `POST /campaigns/:id/action`, all requiring
  `campaigns.manage` (owner, admin, manager). A campaign is a saved audience: pipeline stage, source, priority,
  a ceiling of 1–500 leads, and the agents who will work it.
- **Start distributes once**, inside the creating transaction. `round_robin` assigns candidates in priority order
  across the selected members; `keep_owner` leaves a lead with its current owner when that owner is still an
  active member and round-robins the rest. Assignments set `next_follow_up_at` when it was empty so the leads
  appear in My Day immediately. `pause`, `resume` and `complete` are guarded transitions — an illegal move is a
  `409 INVALID_STATE`, and an audience with no matching open leads is a `422 NO_MATCHING_LEADS`.
- Every transition is audited (`campaign.started` with the assigned count, then `campaign.paused` /
  `campaign.resumed` / `campaign.completed`). The campaign's assigned, called and connected counts are computed
  from `campaign_leads` joined to the real `calls` rows (latest call per assigned lead), not from maintained
  counters, so the board cannot drift from the call log. Metrics are per campaign; the board does not break
  them down per agent.
- Web: `/app/campaigns` creates campaigns (with a one-shot confirmation before Start, because it reassigns
  leads), shows status, progress and metrics, and expands to the assigned leads with owner and last outcome.
  The nav entry only appears for roles holding `campaigns.manage`.
- **What this is not:** there is no predictive dialling, no SIP/PSTN bridge and no inbound-message ingestion.
  The agent still dials from the Android app; the campaign decides _who_ and _when_, not _how the call is placed_.

**Tests.** `apps/api/test/follow-ups-campaigns.spec.ts` (7 tests) covers the sent email plus timeline and audit,
the disabled-channel and missing-address refusals, outbox and send scoping to the caller's leads, the agent 403
and audience validation, a round-robin start with measured call metrics, keep-owner behaviour, and another
workspace seeing neither campaigns nor messages.

## 10. Update, 2026-11-02: call intelligence behind a provider seam (4B)

The schema, permissions, API and screens for transcripts, summaries and QA scorecards exist. **No audio is
processed in this build.** The only provider that can be selected is a stub, it says so in every transcript it
writes, and production refuses to boot with it enabled.

- **Schema** (`0017`, RLS in `0018`, retention in `0019`): `call_transcripts`, `call_insights` and `qa_reviews`, each unique per
  organization and call, each with a composite foreign key to `calls(organization_id, id)` so a row can never
  point at another tenant's call. Transcript length is bounded at 50,000 characters, summaries at 2,000,
  QA notes at 4,000, and the QA score is 0–100. All three are `ENABLE` + `FORCE` RLS with the same
  `app_current_org_id()` policy as every other tenant table, granted only to `vaani_app`.
- **Provider seam** (`apps/api/src/insights/call-ai.provider.ts`): `CALL_AI_PROVIDER=none` is the default and
  makes analysis return `503 PROVIDER_NOT_CONFIGURED` with a message naming the variable. `stub` produces a
  transcript beginning `[Demo transcript — no audio was processed]`, a summary derived from the recorded
  outcome/disposition/notes, no score, and the provider name `stub`. The stub declares
  `requiresRecording: false`; a future real provider can declare `true`, and the service then refuses (`422
RECORDING_REQUIRED`) when the call has no recording, instead of sending nothing and pretending. Any provider
  exception is mapped to a fixed `502` — the provider's own message never reaches the client.
- **Permissions:** `calls.analyse` is granted to owner, admin, manager, team lead and `qa_reviewer`. The
  migration also gives already-provisioned `qa_reviewer` roles `calls.view.all` and `recordings.listen`, which
  the shared matrix now declares as well, so a QA reviewer can read any call in the organization without being
  made a manager.
- **Endpoints:** `GET /calls/:id/intelligence` (any call-view permission; `404` outside the caller's call
  scope), `POST /calls/:id/analyse` (`calls.analyse`, throttled 10 per minute, HTTP 200), and
  `PUT /calls/:id/qa` (`qa.review`, schema-validated). Analysis reads the call and its recording metadata in a
  tenant transaction, calls the provider **outside** that transaction, then upserts one transcript and one
  insight per call. Re-analysing replaces the text but leaves an existing QA review untouched — a human score
  is never overwritten by a machine run.
- **QA rubric:** exactly six fixed items (greeting, needs, accuracy, consent, next step, etiquette) so scores
  compare across reviewers; the schema rejects duplicates or a partial list, and the API stores the reviewer's
  user id (the display name is joined from `users` at read time). Audit rows carry `call.analysed` (provider
  only) and `qa.reviewed` (score only); transcripts and notes deliberately never enter the audit log.
- **Web:** the lead detail page gains a call-intelligence panel listing the lead's recent calls. It shows the
  demo banner when the provider is the stub, hides **Analyse** from users without `calls.analyse`, and shows it
  disabled with a "not configured" notice when no provider is set. It renders summary, sentiment, suggested
  disposition and score, collapses the transcript, and offers the six-item QA form only to `qa.review` holders;
  everyone else sees an existing review's score if a review was already recorded.
- **Tests.** `apps/api/test/call-intelligence.spec.ts` (7 tests) proves the unconfigured 503, the production
  stub refusal at config load, the full demo analysis plus exactly one audit row that does not contain the call
  notes, permission refusals and cross-tenant 404s, a QA review with a failed consent item, the partial-checklist
  422, re-analysis preserving the QA row with one row per table, and the unknown-call 404.
- **Still needed before this does anything real:** your provider and DPDP decision (§6.5). Until then the
  feature is visible, permissioned, tenant-safe and inert by design — which is the only honest state to ship a
  compliance-sensitive pipeline in.

`npm run verify` exits 0 at **192 tests** (49 shared / 33 database RLS / 110 API), with the typecheck, build and
licence gate green. Next's build table emits 37 routes including `/app/follow-ups` and `/app/campaigns`; the
`.next` tree holds 39 route files because `/` and `/_not-found` are built as well.
A **structural** walkthrough of the two new screens was run against the production build as a temporary owner
of Meridian Realty: the nav entries appear for the right roles, `/app/follow-ups` renders its empty state and
channel filter, the campaign form loads the real pipeline stages, sources and active members, and a draft
campaign was created through the form and deleted afterwards; the console was clean apart from the expected
`401` on the unauthenticated `/auth/me` probe. The temporary account was disabled and its sessions removed.
As in §3.1, this is not a pixel check — the in-app browser still refuses screenshots at a desktop width — so
the visual pass of these pages remains outstanding.

The work is committed and pushed as `aa2ab02`. GitHub Actions run 41401933281 is green on all four jobs:
typecheck/test/build/licence against PostgreSQL 16, the Android build and unit tests, both Docker images, and
the dependency advisory job.

## 11. Update, 2026-11-02: transcript retention joins the sweep (4B)

Section 10 shipped transcripts as stored customer content while the retention sweep still covered only
recordings and follow-up messages. `data_retention_policies.transcript_days` (365 by default) was therefore a
declared number with nothing enforcing it. It is now enforced.

- **Migration `0019_transcript_retention.sql`** adds `call_transcripts_delete_expired(p_batch_size integer)`.
  Like the recording and message functions it is `SECURITY DEFINER` with `search_path = public`, `REVOKE ALL`
  from `PUBLIC` and `GRANT EXECUTE` to `vaani_app` only, so the service can sweep every tenant while each row
  is still compared against **its own** organization's policy via `LEFT JOIN data_retention_policies`. The
  `COALESCE(p.transcript_days, 365)` fallback means an organization without a policy row gets the documented
  default rather than being skipped.
- **The derived insight is deleted with its transcript.** A `call_insights` row is the same customer content
  in shorter form (summary, sentiment, suggested disposition), so leaving it behind would keep dated speech
  content past the window. `qa_reviews` are **not** touched: they are human-authored assessment and stay part
  of the call record.
- **Service** (`apps/api/src/storage/retention.service.ts`): the same batched loop (batch 1–1000,
  `maxBatches = 25`) runs after recordings and messages, sums per-organization counts, and writes one
  `call.transcript_retention_swept` audit row per organization that had at least one removal — a summary
  count only, never the transcript text. `RetentionReport` gains `transcriptsRemoved`. The queue worker logs
  recordings, messages and transcripts in one line; the scheduled path needed no other change because it
  already called `run()`.
- **Tests.** `apps/api/test/retention.spec.ts` gains an `analysedCall` helper that inserts a stub transcript
  and its insight with a backdated `created_at`, and a test that a 400-day-old transcript **and** its insight
  are removed while a 10-day-old pair survives, with the audit row present. The zero-batch test now also
  asserts `transcriptsRemoved: 0`, and `apps/api/test/retention-queue.spec.ts` carries the new field through
  its fake report so the worker's summary stays type-checked.
- Recording, message and transcript windows are now all enforced by the single sweep, whether it is scheduled
  through BullMQ or started by `npm run recordings:retention`. Docs updated to match: `docs/security.md`
  (risk 18 now covers transcripts and their insights), `docs/architecture.md` (§6.1 and the retention
  paragraph), `docs/runbook.md` (audit actions), `README.md` (19 migrations) and the in-app/legal copy that
  described transcript retention as pending.
