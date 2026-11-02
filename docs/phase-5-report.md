# Phase 5 report — Vaani CRM

**Status: Phase 5 core (5A tasks, 5B tenant API keys, 5C data export + right-to-erasure, 5D durable webhook
delivery) is complete and this is the 5 gate.** Everything below is code that exists in this tree, running
against a real PostgreSQL 16/17 database, with a test behind each claim. Nothing external was signed up for:
no SMS/WhatsApp provider, no payment gateway, no AI vendor, no push project, no S3 bucket. Those remain your
decisions (§6), exactly as in Phase 4.

Two things from your brief that Phase 5 does **not** close, stated up front so the gate is not mistaken for a
launch: the Phase 3 → Phase 4 usage gate (10 real agents using calling daily for two weeks) still has not
happened, and 4A-9 (real email delivery, a signed release APK, the two-person invite rehearsal) is still
waiting on you, not on code.

Verified on 2026-11-02 on the local machine (Windows, Node 24.13.0, embedded PostgreSQL 17.10). The same tree
was re-run against PostgreSQL 16 in GitHub Actions after the commit; those numbers are in §7 and they match the
local ones.

```
npm run verify                exit 0   →  typecheck + 237 tests + build + licence gate
  typecheck                   exit 0   →  all four workspaces
  npm test                    exit 0   →  237 tests (49 shared / 51 db-RLS / 137 api)
  build                       exit 0   →  shared + api dist + web (40 routes)
  license:check               exit 0   →  675 packages, approved exceptions only
```

Phase 5 added **27 API tests** (4 new suites), **18 PostgreSQL RLS/definer cases** (51 total, up from 33) and
**5 new migrations** (0020–0024, 37 tables, 31 of them FORCE-RLS). No shared-workspace test was added: the new
scope→permission mapping is covered by API behaviour tests, not by a unit test in `@vaani/shared` (§3.6).

0024 was not in the original Phase 5 plan. It closed a right-to-erasure gap found during the 5C browser
walkthrough: `webhook_deliveries` kept the full event body — including a lead's name and phone number — after
that lead had been erased. You chose **"keep the row, scrub the payload"**, so the attempt record survives with
its id, attempt number, status code and error, and only the personal content is replaced by a redaction marker
(§2.3, §2.5).

## 1. Phase 5 scope, item by item

| Item                                          | Delivered where                                                                                                                                                   | Verified by                                                      |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 5A Tasks and reminders as first-class records | `0020_tasks.sql`, `apps/api/src/tasks/`, `apps/web/src/app/(app)/app/tasks/`, `components/app/lead-tasks.tsx`, My Day task card                                   | `tasks.spec.ts` (6), `rls.spec.ts` Phase 5 blocks                |
| 5B Tenant API keys                            | `0021_api_keys.sql`, `apps/api/src/api-keys/`, bearer path in `auth/auth.service.ts`, `common/decorators.ts`, `components/app/api-keys-panel.tsx`                 | `api-keys.spec.ts` (5), `rls.spec.ts` resolver cases (6)         |
| 5C Data export + right-to-erasure             | `0022_data_erasure_requests.sql`, `0024_delivery_log_redaction.sql`, `apps/api/src/data/`, `components/app/data-protection-panel.tsx`, `erasure-request-form.tsx` | `data-protection.spec.ts` (6), `rls.spec.ts` erasure/grant cases |
| 5D Durable webhook delivery                   | `0023_webhook_outbox.sql`, `webhooks/webhook-outbox.service.ts`, `queue/webhook.queue.ts`, outbox routes in `webhooks.controller.ts`                              | `webhook-outbox.spec.ts` (10), `rls.spec.ts` claim cases (6)     |

## 2. Implemented **and** tested

### 2.1 5A — tasks

- `tasks` is a real table, not a field on a lead: owner, due time, priority (`low|normal|high`), status
  (`open|done|cancelled`), optional lead, notes, `completed_at`. It stands alone for internal work
  ("renew the office lease") and points at a lead when there is one.
- The lead reference is a **composite** foreign key — `(organization_id, lead_id) → leads (organization_id, id)`
  — so a task in org A cannot point at org B's lead even if the application code had a bug. That is a DB test,
  not a comment: `a task cannot point at another organization's lead` expects SQLSTATE `23503`.
- Grants are `SELECT, INSERT, UPDATE`. **No DELETE**: cancelling is a status, and erasure goes through the
  audited 5C path. Covered by `tasks, api_keys and erasure requests reject DELETE by grant`.
- Visibility is decided in `tasks.service.ts`, not in the controller: an agent sees their own tasks; assignment
  to somebody else requires `leads.assign`; a lead-linked task is only reachable through the lead scope the
  caller already has. Tested by `hides a task from another agent and from another workspace`,
  `refuses assignment across members without leads.assign and rejects unknown assignees`,
  `scopes a lead-linked task to the lead the caller can see`.
- Complete / reopen keeps one row and records `completed_at`
  (`completing and reopening a task keeps one row and records closed time`).
- My Day now returns `tasks` plus `taskCounts` bucketed into overdue / due today / upcoming
  (`surfaces due tasks on My Day with overdue and today buckets`).
- Web: `/app/tasks` (the sidebar entry that was a "coming soon" placeholder is now a real screen), a task
  block on the lead page, and the My Day card. **Not** on Android (§5).

### 2.2 5B — tenant API keys

- A key is `vka_` + 32 random base64url bytes. The database stores only `sha256(token)` in a unique `key_hash`
  column plus an 8-character `key_prefix` for display. The plaintext is returned exactly once, by the create
  response. Verified by `issues a key once, stores only its hash and audits it` (which reads `key_hash` back and
  asserts it is the digest, and that no plaintext column exists to leak).
- Scopes are a closed list: `leads:read`, `leads:write`, `tasks:read`, `tasks:write`, `reports:read`. Expiry
  defaults to 90 days and is capped at 365. Revoking is an `UPDATE … revoked_at`, never a delete, so the audit
  trail keeps a row that refers to something real.
- **Keys are default-deny.** A route only accepts a key if it lists the scope via `@RequireApiScopes(...)`;
  every other route refuses the key with `403`, including routes that need no permission at all. The scopes of
  a key _replace_ the creator's role permissions — a key never inherits a person's whole permission set
  (`API_SCOPE_PERMISSIONS` in `packages/shared/src/permissions.ts` maps each scope to the narrowest permissions
  the service actually needs). Tested by `uses the key as a bearer identity and keeps every other route closed`
  and `lets a write-scoped key create leads and tasks as its creator`.
- Resolution happens in `auth_resolve_api_key` (`0021_api_keys.sql`), a `SECURITY DEFINER` function that joins
  the key to an **active** membership and an **active** user and filters `revoked_at IS NULL AND expires_at >
now()`. So suspension kills access immediately, without a cleanup job:
  `stops revoked, expired and cross-tenant keys`, `suspends a member's keys the moment their membership stops`.
- Because that function runs before any organization context exists, the tests pin down what it does and does
  not do: it is addressed by hash, so the **key** decides the workspace, and the API must trust the returned
  `org_id` rather than the session (`addresses a key by its hash, not by the caller's organization context`);
  `EXECUTE` is granted to `vaani_app` only and revoked from PUBLIC, and the identity role cannot call it
  (`is not callable by the identity role`).
- `last_used_at` is written at most once a minute per key by `auth_touch_api_key`, so a busy integration cannot
  turn every request into a row update (`records last use, but does not rewrite it on every call`).
- Web: Settings → API keys panel (create with name/scopes/expiry, show-once token, revoke), gated on the new
  `api_keys.manage` permission. Owner has it through `ALL_PERMISSIONS`; manager does not.

### 2.3 5C — export and erasure

- `GET /api/v1/data/export` (permission `data.export`) returns a versioned JSON bundle of 24 top-level keys —
  21 of them row arrays (`leads`, `activities`, `tasks`, `calls`, `recordings`, `transcripts`, `insights`,
  `qaReviews`, `followUps`, `campaigns`, `campaignLeads`, `auditLogs`, `apiKeys`, `webhooks`,
  `webhookDeliveries`, `erasureRequests`, plus teams, members, pipelines, stages, imports), `organization` and
  `retention` as objects, and `meta` — for the caller's own workspace, as a download. Each row array is capped at
  `DATA_EXPORT_ROW_LIMIT` = 20 000 rows and a cut table is named in `meta.truncated`, so one huge workspace
  cannot exhaust API memory or silently under-report.
- **No secret material enters the bundle**: no password hashes, no session refresh hashes, no API-key hashes,
  no webhook signing secrets, no recording storage keys. The export test asserts their absence by name rather
  than trusting the column lists. Verified by `exports the workspace as a JSON download without any
credentials` and `refuses the export to a caller without data.export`.
- Erasure is a workflow, not a button: a member who can see a lead raises a request; only `data.delete`
  approves or rejects. `pending → completed|rejected`, one pending request per lead enforced by a **unique
  partial index** in the database, so two people raising it at once cannot both queue work.
  `lets a member raise an erasure request and keeps one open request per lead` covers both `409 ERASURE_PENDING`
  and the queue's own scoping.
- Approval locks the row `FOR UPDATE`, counts what is about to go (activities, calls, recordings, follow-ups,
  tasks, campaign links), deletes the lead and lets FK cascades take the rest, then nulls `lead_name` on the
  request so the queue row stops naming a person who no longer exists. Recording **files** are removed from the
  storage driver only after the transaction commits, because a file delete cannot be rolled back.
  `erases the lead and every record hanging off it when an owner approves`.
- Rejection keeps the lead and the decision note; a fresh request may then be raised
  (`rejects a request without touching the lead and allows a fresh request`).
- `data_erasure_requests` has `SELECT, INSERT, UPDATE` and **no DELETE** — a decided request is the evidence
  that the decision happened.
- Approval also calls `outbox.cancelForLead(...)`, so an erased lead cannot still leave the building through a
  queued webhook event (`refuses to let an erased lead leave through the queue`), and
  `outbox.redactForLead(...)`, so the attempts already logged for that lead lose their body (§2.5). Both counts
  land in the audit metadata: `queuedEventsCancelled` and `deliveryLogsRedacted`.
- Web: Settings → Data protection panel (download export, erasure queue with approve/reject and a decision
  note), gated on `data.export`, with the decision buttons appearing only for `data.delete`.
- **Walked through in the browser, both branches**, as the owner in the Data protection panel. In the order the
  audit trail records it: exported the workspace at 16:01 (`data.exported` = `{ rows: 17, truncated: [] }` — 17
  rows summed across the 21 row arrays, nothing cut); raised a request on a lead with a task and approved it at
  16:14 (`removed: { activities: 1, tasks: 1 }`, the request row kept with `lead_name` nulled); raised a second
  request and **rejected** it at 16:20 with the note "Legal hold: the contract dispute needs this lead kept
  until…" — that lead stayed untouched and kept its name on the request; raised a third on the lead that had a
  queued webhook event and approved it at 16:25 (`removed: { activities: 1 }`,
  `queuedEventsCancelled: 1`, and the lead, its event and its outbox row gone). That pass is what found the gap
  fixed by 0024 — the two delivery rows those webhooks had already logged still carried the customer's name and
  number afterwards.

### 2.4 5D — durable webhook delivery

- The old code called the receiver inside the request that changed the lead, so a slow or dead endpoint either
  slowed the save down or lost the event. Now the event is **written into `webhook_outbox` in the same
  transaction as the lead**. If that transaction rolls back, no event was ever queued
  (`queues nothing when the lead transaction rolls back`).
- Delivery is a drain: `webhook_outbox_claim(batch, lease)` is `SECURITY DEFINER` because the drain has no
  organization context until a row is claimed. It picks due rows across all tenants with
  `FOR UPDATE … SKIP LOCKED`, marks them `delivering` with a lease timestamp and increments `attempts` in the
  same statement. Two drains therefore cannot take the same row, and a second claim inside the same lease
  window returns nothing: `leases every due row across tenants exactly once and counts the attempt`,
  `marks what it hands out as delivering with a lease`.
- A worker that dies mid-delivery does not strand the event: a `delivering` row whose lease is older than the
  lease window is picked up again and counts as another attempt. Tested at both layers —
  `reclaims the lease of a drain that died mid-delivery` in `rls.spec.ts` (stale lease → `attempt = 2`) and the
  same-named API test against the service.
- Retry follows `WEBHOOK_BACKOFF_SECONDS × 2^(attempt−1)`, capped at one hour regardless of configuration
  (`doubles the backoff and never past an hour` — a pure function test). After `WEBHOOK_MAX_ATTEMPTS` the row
  is `dead`, with the reason kept in `last_error`: `backs off and retries a receiver that answers 500`,
  `dead-letters after the last attempt and resends on an operator's order`.
- Operators get visibility and control through the API, not just SQL: `GET /api/v1/webhooks/outbox` (per-status
  counts plus the 100 rows due soonest) and `POST /api/v1/webhooks/outbox/:id/replay`, which resets a row to
  pending at attempt 0 and is audited as `integrations.webhook_replayed`. Replay refuses an endpoint that is
  switched off — it returns 404 rather than re-arming an event nobody is listening for. Both routes live under
  `integrations.manage` and carry **no** `@RequireApiScopes`, so an API key cannot read or empty the queue —
  asserted by `keeps the queue inside its workspace and away from API keys`.
- An endpoint that is switched off does not silently consume the retry budget: its queued rows are not claimed
  at all and stay `pending` with `attempts = 0`, so re-enabling it resumes delivery instead of finding the
  queue dead-lettered (`waits rather than burning attempts while an endpoint is switched off`).
- Scheduling follows the retention queue's existing shape: with `REDIS_URL` set, one upserted BullMQ interval
  job (`webhook-drain`); without Redis, an in-process timer; `WEBHOOK_AUTO_DRAIN=false` leaves draining to the
  operator. `status()` reports which of the three is live. The timer is disposable — the outbox is what holds
  the events.
- What is stored per failure is a bounded `HTTP <status>` or the exception **class name**, never a response
  body and never the URL (`reasonOf`), because a fetch rejection message can contain the endpoint address.
  `webhook_deliveries` stays the attempt log — rows are added, never deleted (§2.5); delivered rows are deleted
  from the outbox, which is a queue and not a record.
- Observed live against the real 15-second in-process drain: an endpoint pointing at
  `https://vaani-hooks.invalid/...` went `pending → retrying` with `attempts = 1`, `last_error = TypeError` and a
  next attempt 30 seconds out, exactly as the backoff says. No third-party receiver was used, so an actual 200
  response is still only proven by tests that stub one (§3.1).

### 2.5 0024 — the delivery log honours an erasure

`webhook_deliveries` is the attempt log: one row per delivery attempt, with the request body it sent. The body
is the webhook payload, and the payload contains the lead — name, phone, stage. Erasing the lead left those rows
behind with the customer's data still legible in them. That is now closed:

- `0024_delivery_log_redaction.sql` adds `webhook_deliveries.lead_id`, backfills it from `payload → data → lead → id`
  for rows that were written before the column existed, and indexes it per workspace. `lead_id` has **no foreign
  key**, for the same reason as in 0023: the log must outlive the lead it describes rather than cascade away and
  take the evidence with it.
- `webhook_outbox_claim` is re-created to hand `lead_id` back with the claimed row, so every attempt written from
  now on is attributable without parsing JSON, and the drain keeps one insert statement.
- On approval, `redactForLead` replaces the payload with
  `{redactedAt, redactedBecause: 'data.erasure_completed', leadId, eventType}` — the row, its attempt number, its
  status code and its error stay. The update is `NOT payload ? 'redactedAt'`-guarded, so re-running an erasure
  changes nothing (asserted: after the first redaction, zero un-redacted rows remain for the lead).
- 0024 also redacts **retroactively**: any logged row whose `lead_id` no longer resolves to a lead is scrubbed by
  the migration itself. Verified on the local database, where two leftover dev rows still held
  `Outbox Drain Lead` and `+919876500088` before the migration and carried only the marker after it.
- The RLS contract changes in one place and is tested there: `webhook_deliveries` gains a
  `deliveries_update` policy plus `GRANT UPDATE`, confined to the row's own workspace.
  `webhook_deliveries may be redacted by its own workspace and by no other` proves the three cases — own-org
  update affects 1 row, cross-org update affects 0, `DELETE` is still refused with `42501`.
- `docs/architecture.md` and `docs/security.md` are updated, including risk 23, which now reads
  **"Erasure redacts, it does not everywhere delete."** The panel text says the same thing to the operator.
- Honest split: the **forward** path (approval calls `redactForLead` and audits the count) is proven by the API
  test, which drives the real `POST /api/v1/data/erasure-requests/:id/approve` route against the real
  PostgreSQL 17 —
  `keeps the attempt record but redacts a logged payload once the lead is erased` asserts the two rows keep
  their ids, attempts, `status_code` and error, that the name and phone number are gone from every payload, that
  `deliveryLogsRedacted: 2` lands in the audit metadata, and that a second pass finds nothing left to redact.
  The three browser erasures above happened _before_ this code existed, so their audit metadata shows
  `deliveryLogsRedacted: null` and their leftovers were cleared by the migration instead.
- What this does **not** do: it cannot recall a payload already delivered to a receiver. A third party that
  accepted `lead.created` yesterday still has the phone number (§5).

## 3. Implemented but **not** verified in this session

1. **The 5C flows work in a browser; the 5A/5B screens do not yet have a visual sign-off.** This session drove
   the Data protection panel end-to-end through the real web app against the real API — export, raise, approve,
   raise, reject — and read the resulting rows back in SQL. That is a functional pass, not the visual one: the
   Browser panel here reports `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`, so nothing was measured at desktop width,
   and the export is a blob download, which freezes the automation surface until it is dismissed. `/app/tasks`,
   the lead-page task block, the My Day card and the API keys panel were reloaded and render, but nobody has
   reviewed their spacing or hierarchy. **Do not treat 5A/5B as visually accepted**, and 4A-8 stays open for the
   same reason.
2. **Redis-backed drain untested against a real Redis.** Local runs use the timer path; the BullMQ scheduler
   code is shared with the retention queue and is unit-tested for `status()` selection only. The CI gate has no
   Redis service, so "two replicas with BullMQ" is asserted by `SKIP LOCKED` semantics in SQL, not observed in
   a distributed run.
3. **Multi-replica contention not observed.** The claim function's `FOR UPDATE … SKIP LOCKED` behaviour is
   proven with two claims inside a transaction; two separate processes on two separate connections under load
   has not been run.
4. **Large exports unproven.** The 20 000-row-per-table cap is code and a `meta.truncated` field, tested by
   unit-level row logic, not by exporting a workspace with tens of thousands of real leads. Likewise, erasure
   file removal was tested against the local driver; **removal from an S3-compatible bucket has never run**,
   because there is no bucket (§6.1).
5. **`data.delete` is not in any default role** other than owner (`ALL_PERMISSIONS`). Admin, manager and
   agent can raise requests but cannot approve them. That is deliberate — but it means the erasure workflow is
   an owner task until you decide who else should hold it.
6. **`permissionsForApiScopes()` has no shared unit test**; the mapping is only covered indirectly by API
   behaviour. A one-case test in `@vaani/shared` would be cheaper to trust than the two API tests that
   currently cover it.
7. **Existing databases need a re-seed** to pick up `api_keys.manage` / `data.export` on owner and manager:
   the Phase 5 migrations add tables but, unlike 0016/0018, no `role_permissions` inserts. `npm run db:seed`
   re-derives them; a deployment that never re-sees will show owners without the API-keys and export panels.

## 4. What Phase 5 changed in an older contract

`0022_data_erasure_requests.sql` adds `GRANT DELETE ON leads TO vaani_app`, because an approved erasure has to
delete the lead. That broke a Phase 2 RLS assertion which expected `leads rejects DELETE` with SQLSTATE
`42501`. The test now asserts the **new** contract instead of the old one: `DELETE FROM leads` is confined by
RLS (a cross-tenant delete affects 0 rows), a same-tenant delete affects 1, and the activity timeline is
cascaded away — `leads DELETE is confined by RLS and cascades to the activity timeline`.

This is worth reading carefully, because it is the one place where Phase 5 widened what the application role
can destroy. The grant is real and the only supported ways to reach it are the audited erasure path and a
hand-written query with the tenant GUCs set. `DELETE` is still refused on `tasks`, `api_keys` and
`data_erasure_requests` (5A/5B/5C), on `calls` (Phase 3), and on the audit tables. `webhook_endpoints` has had
`DELETE` since Phase 2, because an endpoint is a thing you can remove; `webhook_outbox` gets it in Phase 5 only
so that a delivered event can leave the queue.

## 5. Not built (stated so the gap is unmissable)

- **No web UI for the outbox beyond the API.** `GET /webhooks/outbox` and the replay endpoint exist; no screen
  renders them. Attempt history (`webhook_deliveries`) is SQL-only, as in Phase 2 (§10 of the runbook).
- **No webhook secret rotation** and no automatic endpoint disable after repeated failures. A dead endpoint
  must be deleted and re-created to change its signing secret.
- **No manual drain CLI** for the outbox (there is one for retention: `npm run recordings:retention`). With
  `WEBHOOK_AUTO_DRAIN=false` today you would have to call the drain through the API or turn the flag back on.
- **No IP allow-list, no per-key rate limit, no per-key request budget** for API keys. A leaked `vka_` token is
  a long-lived bearer credential until someone revokes it — see `docs/security.md` risk 21.
- **Tasks are web + API only.** Android has no task list, no task reminder notification, and WorkManager does
  not know tasks exist. Signing in on a handset changes nothing in Phase 5.
- **Erasure redacts the delivery log, it does not delete it.** `webhook_deliveries` keeps its row after an
  approval, with the payload replaced by a marker (§2.5); audit logs and the erasure request itself survive on
  purpose, as the evidence trail. Nothing here reaches a receiver: a lead's phone number that already left
  through a delivered webhook is not retrievable from that third party, and no deletion notice is sent to it.
- **Export is metadata, not media**: recording files, imported CSVs (never stored) and attachment bytes are not
  in the bundle.
- Still not built from earlier phases, unchanged here: a real AI provider behind `CALL_AI_PROVIDER`, WhatsApp or
  SMS sending and reply sync, telephony/SIP or predictive dialling, billing checkout, 2FA, push delivery
  configuration, tenant-level storage bucket isolation, an admin console.

## 6. Decisions I need from you (carried over, plus two new)

1. **Where recordings live** — local disk versus S3/R2, and the credentials. This also decides whether the 5C
   file-removal path has ever been exercised anywhere but on my laptop (§3.4).
2. **Who runs Redis** — managed instance or a container on the same host. Without it, both BullMQ schedulers
   (retention, webhooks) fall back to in-process timers.
3. **A Firebase project** for push, and whether the debug APK goes on handsets now or a signed release build
   first.
4. **SMTP** relay + verified `MAIL_FROM` domain, to prove one real invitation delivery (4A-9).
5. **DPDP stance on transcription** — sending recorded customer audio to a third party is your compliance call.
6. **A WhatsApp or SMS provider**, if those follow-up channels must actually send.
7. **Housekeeping**: the old local `vaani_dev` database still exists and holds one real personal email address.
   Say the word and I drop it.
8. **New in Phase 5 — who may approve an erasure.** Only owner holds `data.delete` today. A five-second answer
   is enough ("owner only" is a valid answer, and the current default).
9. **New in Phase 5 — a reachable https receiver for 5D.** The delivery path is proven against stubbed servers in
   tests and against a deliberately unroutable `https://vaani-hooks.invalid/...` endpoint live. To call 5D
   _observed_ rather than _tested_, I need one real HTTPS sink you own (or permission to use a public request
   inspector, which means sending lead data to a third party — I will not do that without you saying so).

## 7. Update after the push: CI

Run 41437066720, commit `4d66d48` ("Extend the right to erasure into the webhook delivery log"), event `push` to
`main`, started 2026-11-02T11:28:06Z. **All four jobs green.**

```
typecheck, test, build, license gate    success   3m02s   PostgreSQL 16.15 (image), RLS test db created fresh
  Verify the PostgreSQL major version             →  server_version 16.15
  Typecheck every workspace                       →  exit 0
  Run the test suites                             →  49 shared + 51 db-RLS + 137 api = 237 passed, 0 failed
  Check formatting                                →  exit 0
  Build for production                            →  shared + api + web, 40 routes
  License gate                                    →  checked 681 installed packages, passed
Android assemble, unit tests, licence gate  success  1m24s
Dependency advisories                     success   23s
Build the API and web images              success   2m24s   (runs after the verify job)
```

The load-bearing line is the 51-case `rls.spec.ts` run on **PostgreSQL 16.15**, because that suite now includes
`webhook_deliveries may be redacted by its own workspace and by no other` and the claim cases that expect
`lead_id` back from `webhook_outbox_claim`. 0024 therefore applies and behaves the same on the version the
product is pinned to, not only on the 17.10 that sits on my laptop. CI keeps no Redis and no cloud provider, so
the §3 gaps above are still gaps after a green run — a green CI proves the SQL and the request/response
contracts, not the integrations that are not configured anywhere yet.
