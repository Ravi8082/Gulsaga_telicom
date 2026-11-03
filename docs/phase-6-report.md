# Phase 6 report — Vaani CRM

**Status: Phase 6 (6A hosted lead forms and a public inbound endpoint, 6B versioned incentive estimates,
6C webhook secret rotation with the delivery queue and Android tasks, 6D signing secrets encrypted at rest)
is complete and this is the 6 gate.** Everything below is code in this tree, running against a real
PostgreSQL database, with a test behind each claim. The one decision you asked for on the way in — "metrics
only, no payout execution" — is enforced by the absence of a payout table, not by a disabled button (§2.3).

No external service was signed up for in this phase: no AI provider, no SMS/WhatsApp provider, no Firebase
project, no S3 bucket, no payment gateway, and no real HTTPS webhook receiver. Those remain your decisions
(§6). The pilot gate from Phase 3 (ten agents using calling daily for two weeks) still has not happened, and
4A-9 is still waiting on you (SMTP relay, release keystore, invite rehearsal) — code did not move those.

Verified on 2026-11-03 on the local machine (Windows, Node 24.13.0, embedded PostgreSQL 17.10). The same
tree was re-run against PostgreSQL 16 in GitHub Actions after the push; the numbers are in §7.

```
npm run verify                exit 0   →  typecheck + 297 tests + build + licence gate
  typecheck                   exit 0   →  all four workspaces
  npm test                    exit 0   →  297 tests (61 shared / 62 db-RLS / 174 api)
  build                       exit 0   →  shared + api dist + web, including the three new screens
  license:check               exit 0   →  676 packages, approved exceptions only

cd apps/android
./gradlew :app:testDebugUnitTest      exit 0   →  34 JVM tests
./gradlew :app:assembleDebug          exit 0   →  app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:checkLicenses          exit 0   →  Android classpaths clean
```

Phase 6 added **60 tests**: 12 shared (all in the new `incentives.test.ts`), 11 PostgreSQL RLS/definer cases
(10 lead-form and incentive blocks plus the sealed-secret constraint) and 37 API tests (three new suites —
lead forms 11, incentives 10, credential codec/config/service 12 — plus CORS 2, outbox 1 and import/webhook
1). It added **3 migrations** (0025–0027) and **4 tables**; the development database now reports **42
tables, 35 of them `FORCE ROW LEVEL SECURITY`**.

## 1. Phase 6 scope, item by item

| Item                                             | Delivered where                                                                                                                       | Verified by                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 6A Hosted lead forms + public inbound endpoint   | `0026_lead_forms.sql`, `apps/api/src/lead-forms/`, `common/cors.ts`, `common/csrf.guard.ts`, `/app/lead-forms`, `/f/[token]`          | `lead-forms.spec.ts` (11), `cors.spec.ts` (2), `rls.spec.ts` Phase 6A block      |
| 6B Versioned incentive estimates (metrics only)  | `0027_incentives.sql`, `apps/api/src/incentives/`, `packages/shared/src/incentives.ts`, `/app/incentives`                             | `incentives.spec.ts` (10), `incentives.test.ts` (12), `rls.spec.ts` 6B block     |
| 6C Rotation, delivery queue, manual drain, tasks | `webhooks.service.ts` + controller, `webhooks-cli.ts`, `components/app/webhooks-panel.tsx`, Android `TasksScreen.kt`/`TaskBuckets.kt` | `imports-webhooks.spec.ts` rotation case, `TaskBucketsTest.kt` (4), browser pass |
| 6D Signing secrets encrypted at rest             | `0025_encrypt_webhook_secrets.sql`, `security/credential-codec.ts`, `security/credentials.service.ts`, `credentials-cli.ts`           | `credential-codec.spec.ts` (12), `rls.spec.ts` sealed-secret case                |

## 2. Implemented **and** tested

### 2.1 6D — the signing secret stops being plaintext

- `webhook_endpoints.secret` was the only stored credential the database had to hand back verbatim. It is
  now AES-256-GCM ciphertext in `v1.<iv>.<tag>.<ciphertext>`, written by
  [credential-codec.ts](../apps/api/src/security/credential-codec.ts) with a random 12-byte IV.
- The **owning organization is additional authenticated data**, so a row moved into another workspace does
  not decrypt; it fails instead of signing with someone else's key. Tested in `credential-codec.spec.ts`
  together with tampering (a flipped ciphertext byte, a swapped envelope version, a truncated envelope).
- Reading goes through [CredentialsService](../apps/api/src/security/credentials.service.ts) and nowhere
  else, and it **fails closed**: with `CREDENTIAL_ENCRYPTION_KEY` unset the create route answers
  `503 CREDENTIALS_UNCONFIGURED` and the drain records `credential_unreadable` rather than sending an
  unsigned request. Production boot refuses a placeholder key (`config.ts`).
- Postgres cannot compute the envelope because the key lives in the API's environment, so
  `0025_encrypt_webhook_secrets.sql` only adds a `NOT VALID` shape CHECK. New inserts are enforced
  immediately — `webhook_endpoints refuses a plaintext signing secret and accepts a sealed envelope` expects
  SQLSTATE `23514` for plaintext and success for a sealed value. Converting existing rows is an operator
  action: `npm run credentials:encrypt` reports, `-- --apply` seals in place and then validates the
  constraint.
- What was not encrypted, deliberately: `device_push_tokens.token`. The column is `UNIQUE (organization_id,
token)` and the register path upserts on that pair, so a randomized cipher needs a deterministic blind
  index first. It stays a documented gap (`docs/security.md` §15).

### 2.2 6A — hosted lead forms and the public inbound route

- `lead_forms` holds the configuration (name, stage, optional owner, headline, description, success message,
  which optional fields to ask for) and `lead_form_submissions` records one row per visitor attempt,
  including a `duplicate` outcome. Both are `ENABLE` + `FORCE` RLS with tenant policies.
- The public token is `lf_` + 32 base64url characters (24 random bytes) with a `UNIQUE` constraint. It is a
  bearer capability for exactly one form and nothing else.
- Lookup is `public_lead_form_lookup(text)`, `SECURITY DEFINER`, granted to `vaani_app` only. It returns a
  row only while the form is active **and** at least one of owner/creator is an active member, so pausing a
  form or losing both people turns a live link into a clean `404`. The RLS suite tests the tenant filtering,
  the pause/resume behaviour and the grant.
- A submission reuses `LeadsService.create()` inside `withTenant(...)` with the resolved member as the
  actor; the visitor never supplies organization, owner, stage or permissions. Toggles are enforced
  server-side: an off field is dropped even if a crafted request sends it. The lead is created with
  `source = 'website_form'` and `source_detail` naming the form.
- A duplicate phone number still gets the success message; only the team sees `duplicate` in the submission
  log. That is anti-enumeration, and it is tested (the visitor-visible body is identical).
- A hidden `website` honeypot discards bot submissions with a success answer and no writes.
- The one route on this server that accepts any origin is the public POST: CORS reflects any origin only
  under `/api/v1/public/lead-forms/`, never with credentials, and the matching `@AllowAnyOrigin()` CSRF
  opt-out is scoped to that unauthenticated POST. `cors.spec.ts` proves the app's own origin still gets the
  credentialed policy and every other route does not reflect a stranger's origin.
- Unauthenticated rate limits: 60 reads and 10 submissions per minute per network.
- Web: `/app/lead-forms` (owner/admin, `integrations.manage`) creates a form, shows the hosted link and the
  embed code (iframe and script snippets), lists recent submissions and counts, and lets the form be paused
  or removed. `/f/[token]` is the hosted public page; it renders only the configured fields and shows the
  business's success message after submitting.
- Export and erasure know about the new tables: the bundle includes forms and submissions but **omits the
  tokens** (so a downloaded copy cannot mint working links), and erasure blanks the submission's name and
  phone before deleting the lead, keeping the count. Covered by the adjusted data-protection tests.

### 2.3 6B — versioned incentive estimates, metrics only

- A rule is a name, a metric (`connected_calls`, `talk_minutes` or `won_leads`) and an on/off switch. The
  money lives in `incentive_rule_versions`: contiguous slabs (`fromUnits` inclusive, `toUnits` exclusive,
  last one open), a rate per unit, an optional cap and an `effective_from` day.
- **Versions are immutable.** `vaani_app` has `SELECT`/`INSERT` on versions and no `UPDATE`/`DELETE`, so a
  rate used for a past period cannot be rewritten even by a compromised API process. A rate change is a new
  version, and the service refuses a version dated **on or before the latest one** (`422`), which is what
  makes "the version in force at the end of the period" a well-defined question. Both the backdated and the
  same-day cases are tested.
- `0027` adds `leads.won_at` with a trigger: it is stamped when a lead first becomes `won` and stays stable
  afterwards, so "won in this period" means the win, not the last edit. The leads writes the trigger touches
  are covered by the existing leads suite plus the 6B RLS block.
- The preview is computed **per request** from calls and leads over a date range; it is not cached, not
  stored, and there is no payout, ledger, invoice or export row. There is no endpoint that pays anything.
- Slab maths lives in one place, `computeIncentive` in `@vaani/shared`, with 12 unit tests for slab
  boundaries, fractional units (floored), caps and paise rounding; `tiersAreContiguous` rejects gaps,
  overlaps, an open slab that is not last and a non-zero start.
- Scope reuses the lead permissions rather than inventing a parallel one: `leads.view.all` sees the
  workspace, `leads.view.team` the caller's team, an agent exactly one row — themselves. `incentives.view`
  is held by every call-facing role; `incentives.manage` only by owner and admin.
- Web: `/app/incentives` shows a period picker, a total, per-person rows with rule-line breakdowns, and the
  rule list with create/add-version/pause. It states on the page that nothing is paid out.

### 2.4 6C — rotation, the queue in Settings, a drain CLI and Android tasks

- **`POST /webhooks/:id/rotate-secret`** generates a new 24-byte secret, seals it before the transaction
  opens, replaces the column and writes `integrations.webhook_secret_rotated` to the audit log. The plaintext
  is returned in that response only; the list route never returns a secret. The API test rotates, asserts the
  new secret differs and is long enough, reads the column back through SQL to prove it is `v1.` ciphertext
  that does not contain the plaintext, checks exactly one audit row, checks the list response has no secret,
  and deletes the endpoint.
- Rotation is immediate for every future claim, which means **events already queued are signed with the new
  secret**. The UI and the runbook say so; rotate when the receiver is ready to switch.
- **Settings → Outbound webhooks** (owner/admin, `integrations.manage`) lists endpoints with their events,
  last success, last failure and failure count; create shows the secret once with the
  `x-vaani-signature` instruction; rotate and delete both require an inline confirmation.
- **Settings → Delivery queue** renders the same `GET /webhooks/outbox` the API exposes: counts by status,
  and per row the event, endpoint, state, attempts, last error class, next attempt time, and a **Retry now**
  (retrying) or **Resend** (dead) action. It refreshes every 30 seconds.
- **`npm run webhooks:drain`** runs the outbox loop by hand: up to 50 batches of `WEBHOOK_BATCH`, then one
  JSON line with `claimed`, `delivered`, `retrying`, `dead`, `rounds` plus the schedule. It is safe next to a
  running API because the claim function leases rows. It ran on this machine and printed
  `{"claimed":0,"delivered":0,"retrying":0,"dead":0,"rounds":1,...}` against an empty queue.
- **Android** gained a Tasks tab (after My Day): open tasks assigned to the caller or created by them,
  grouped into overdue / today / upcoming in the workspace zone, with overdue days, a priority chip, the
  linked lead, "Open lead" and "Mark done"; the add form creates a self-assigned task due today at 6 pm or
  tomorrow at 10 am. Completion needs the network — there is no offline task queue — and a failure is shown
  with retry. Bucketing is a pure function in
  [TaskBuckets.kt](../apps/android/app/src/main/java/com/vaani/crm/data/TaskBuckets.kt) with 4 JVM tests
  (including the 23:59 IST boundary and junk timestamps).
- **Browser pass (structural, not visual)** on 2026-11-03 in a fresh disposable workspace: created an
  endpoint at `https://hooks.example.com/vaani`, saw the one-time secret and the copy/"Done" controls,
  rotated it and saw the "New signing secret" status with a different value; created a lead through the API
  as the same owner, which enqueued `lead.created`; after one 15-second drain the queue showed
  `1 waiting for the next attempt`, `1 attempt`, `TypeError`, the next attempt time and **Retry now**, while
  the endpoint row showed a last failure and `FAILURES 1`; **Retry now** produced
  `POST /webhooks/outbox/:id/replay 200`; delete asked for confirmation and removed the row. The Browser
  panel reported `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`, so there was **no screenshot and no spacing review**
  (§3.1).

## 3. Implemented but **not** verified in this session

1. **No visual sign-off for any Phase 6 screen.** The Browser panel on this machine cannot produce a
   viewport (`NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`), so the Settings pass was structural: DOM state, network
   calls and visible copy were checked through the live app, but nobody has reviewed spacing, hierarchy or
   dark mode at desktop width. This keeps 4A-8 open. `/app/lead-forms`, `/f/[token]` and `/app/incentives`
   were not walked today at all — their proofs are the API and RLS suites.
2. **The dead-letter branch of the queue UI was not clicked.** Reset to `pending` by **Retry now** was
   observed; the `dead` state (six failed attempts) and its **Resend** button are covered by the API replay
   test but not by a browser session. Driving it would take six backoff waits or a hand-edited row.
3. **Android was compiled, not run.** The APK builds and the 34 unit tests pass, but no emulator or handset
   was attached this session, so the Tasks tab has not been seen rendering, nor has "Add a task" been driven
   against a live API.
4. **No real HTTPS receiver.** Delivery is proven against stubs in tests and against an unresolvable
   `hooks.example.com` live (TypeError, retrying). A 200 from a receiver you own has still never been
   observed, and rotation "the receiver accepted the new secret" is therefore untested end-to-end.
5. **Incentive numbers are not reconciled with payroll.** The estimate is a projection computed from live
   rows; there is no comparison against a real month's incentive paid to a real agent, and no export.
6. **Lead-form abuse is limited, not proven.** Honeypot plus 60/10-per-minute limits are in place; no load
   test or CAPTCHA exists, and a distributed spam run has not been attempted.
7. **Existing databases need `npm run db:seed`** for the two new permissions: 0026/0027 add tables but no
   `role_permissions` rows, so a workspace that never re-seeds will show agents without
   `incentives.view`. Same caveat as Phase 5 (§4).

## 4. What Phase 6 changed in an older contract

- **CORS is now two policies.** The API used to answer every route with the web origin + credentials. It now
  switches by path: the app keeps the credentialed policy, and only `/api/v1/public/lead-forms/` reflects
  any origin without credentials. `main.ts` mounts the new middleware. This is the one place where an
  embedding surface had to loosen a browser rule, and it is pinned by `cors.spec.ts`.
- **CSRF gained a scoped opt-out.** `@AllowAnyOrigin()` marks the single public submission POST; the guard
  still applies the double-submit check to every authenticated mutation.
- **`leads` writes now carry `won_at`.** The 0027 trigger stamps it on the transition to `won` and clears it
  when the status leaves `won`. Existing won leads were backfilled from `updated_at`.
- **`webhook_endpoints.secret` has a shape constraint.** After `npm run credentials:encrypt -- --apply`
  validates it, no role — including `vaani_app` — can store a plaintext secret.
- **The export bundle and erasure grew two tables.** Lead forms and submissions are exported without tokens;
  erasure scrubs submission names and phones.
- **Permission set grew.** `incentives.view` is on every call-facing role; `incentives.manage` only on owner
  and admin. Lead forms reuse `integrations.manage`.

## 5. Not built (stated so the gap is unmissable)

- **No payout.** An incentive estimate is not a payroll record: no ledger, no invoice, no payout run, no
  adjustment, no export. "Metrics only" was your choice and it is the boundary of the code.
- **No per-attempt webhook history screen.** The delivery queue shows live work; `webhook_deliveries` (the
  append-only log with status code, error and timing) is still SQL-only through `db:query`.
- **No automatic endpoint disable or alert.** Repeated failures are counted; the row goes `dead` and waits
  for an operator. There is no email/Slack alert, and a `dead` row is not surfaced outside the queue panel.
- **No rotation scheduling or overlap window.** A receiver that needs both secrets valid at once has to
  accept failures for the in-flight events, as the copy says.
- **No CAPTCHA on lead forms** and no per-form rate limit beyond the per-network limit; no file uploads, no
  UTM capture, no thank-you redirect configuration.
- **No Android offline task queue, no task notifications from the server.** Task reminders are local device
  notifications; server push waits for a Firebase project.
- Still not built from earlier phases, unchanged: a real AI provider behind `CALL_AI_PROVIDER`, WhatsApp or
  SMS sending and reply sync, telephony/SIP or predictive dialling, billing checkout, 2FA, push delivery
  configuration, tenant-level storage bucket isolation, an admin console, a signed release APK.

## 6. Decisions I need from you (carried over, plus one)

1. **Where recordings live** — S3/R2 plus credentials, or local disk. Still decides whether file removal has
   ever run anywhere but this laptop.
2. **Who runs Redis**, so both schedulers (retention, webhooks) stop falling back to in-process timers.
3. **A Firebase project** for push, and whether the debug APK goes on handsets now or a signed release first.
4. **SMTP** relay and a verified `MAIL_FROM` domain, to prove one real invitation delivery (4A-9).
5. **DPDP stance on transcription** — third-party audio processing is a compliance call you own.
6. **A WhatsApp or SMS provider**, if those channels must actually send.
7. **Who may approve an erasure** — only owner holds `data.delete` today.
8. **A reachable HTTPS receiver you own**, so `lead.created` can be observed with a 200 and rotation can be
   rehearsed end-to-end without sending lead data to a third-party inspector.
9. **New in Phase 6 — is "won" the right incentive trigger?** The metric reads `leads.won_at`. If your floor
   also credits renewals or partial payments, the rule engine needs a metric for it before the first payout
   conversation; today only connected calls, talk minutes and won leads exist.

## 7. Update after the push: CI

Every Phase 6 commit ran green on **PostgreSQL 16** in GitHub Actions, all four jobs (typecheck/test/build/
licence gate, Android, dependency advisories, image build):

| Commit    | Run         | What it carried                      |
| --------- | ----------- | ------------------------------------ |
| `132b974` | 41583973525 | 6D encrypted signing secrets         |
| `d9b7a5d` | 41587058333 | 6A hosted lead forms + CORS split    |
| `b3b0c47` | 41590275484 | 6B versioned incentive estimates     |
| `7c0136f` | 41592401850 | 6C rotation, queue, drain CLI, tasks |
| `90e01b6` | 41593507031 | this report                          |

The load-bearing line is the 62-case `rls.spec.ts` on PostgreSQL 16, because it now includes the lead-form
and incentive tenant blocks, the definer lookup function's grants and the sealed-secret constraint on the
version the product is pinned to. CI has no Redis, no external receiver and no device, so §3 stays true
after a green run.

## 8. Addendum, 2026-11-03: self-hosted Whisper transcriber

After the 6 gate the owner asked for call intelligence to be switched on without a hosted vendor. The chosen
route is a **self-hosted Whisper server**, so the audio never leaves infrastructure the operator controls.

- `CALL_AI_PROVIDER=whisper` is the third value. The provider reads the stored recording through the same
  `StorageService` the player uses and posts it to `{WHISPER_BASE_URL}/v1/audio/transcriptions` as multipart
  `file` + `model`, adding `Authorization: Bearer` only when `WHISPER_API_KEY` is set. faster-whisper-server
  and Speaches expose that OpenAI-compatible route; a bare whisper.cpp `whisper-server` does not.
- The seam had to carry the storage key: `CallAiContext.recording` now includes `storageKey` and
  `CALL_FOR_ANALYSIS` selects `r.storage_key`. The provider needs the recording (`requiresRecording = true`),
  so a call without one still fails `422 RECORDING_REQUIRED` before any audio is read.
- What it produces is bounded by what Whisper can do: the transcript is verbatim, the summary is
  **extractive** (the first whole sentences of the transcript), the suggested disposition is `null` and the
  score is `null`. Sentiment still comes from the outcome the agent recorded, not from tone.
- Boot validation: `whisper` without `WHISPER_BASE_URL`, or with a non-http(s) URL, refuses to start. `none`
  and `stub` behave as before, and `stub` is still refused in production.
- Failure paths log `ai.transcribe_unreachable` / `ai.transcribe_rejected` / `ai.transcribe_empty` /
  `ai.recording_unreadable` with an event, model, status and exception class — never audio, transcript,
  endpoint URL or key — and answer `502 INTERNAL` with a fixed message.

**Tests added: 9** (183 API tests, up from 174). `call-ai-whisper.spec.ts` (8) drives the provider with a
stubbed `fetch`: multipart contents and byte-for-byte audio, bearer header on/off, language handling,
unreachable/timeout/non-JSON/empty-body mapping, the 422 without a recording, the boot gates, and the
extractive summary (including that every quoted sentence exists in the transcript).
`call-ai-whisper-route.spec.ts` (1) drives the real `POST /api/v1/calls/:id/analyse` against PostgreSQL 17:
it asserts the 422 before upload, uploads a recording, transcribes it, then reads back the `call_transcripts`
row and the `call.analysed` audit metadata `{ provider: 'whisper' }` without the transcript text.

```
npm run verify                exit 0   →  typecheck + 306 tests + build + licence gate
  npm test                    exit 0   →  306 tests (61 shared / 62 db / 183 api)
  license:check               exit 0   →  676 packages, approved exceptions only
```

CI run 41605021518 for `8e5422f` passed all four jobs on PostgreSQL 16 (typecheck/test/build/licence,
Android, dependency advisories, image build).

Not claimed: no Android change, no hosted-vendor adapter, and no real Whisper server was run in this session —
the transport is proven against a stubbed receiver, exactly like the webhook tests in §3.1. To switch it on,
run a compatible server inside your network and set `CALL_AI_PROVIDER=whisper` and `WHISPER_BASE_URL`. The
DPDP decision still sits with you; this route was chosen because the audio stays in your infrastructure.
