# Vaani CRM — Security and privacy

Describes what Phase 1, the Phase 2 lead slice and the Phase 3 calling core actually enforce, and states
the gaps plainly.
Verification steps for every "tested" claim are in [docs/phase-1-report.md](phase-1-report.md) and
[docs/phase-2-report.md](phase-2-report.md).

## 1. Passwords and sessions

**Hashing.** argon2id via `@node-rs/argon2` with
[memoryCost 19456 KiB, timeCost 2, parallelism 1, outputLen 32](../apps/api/src/auth/auth.constants.ts#L7).
No plaintext password is stored anywhere, including in logs and test fixtures.

**Timing equalisation.** When an email is not found at login, the service still runs
`verifyPassword` against a pre-computed dummy hash
([auth.service.ts:353](../apps/api/src/auth/auth.service.ts#L353)) so "unknown user" and "wrong password"
take comparable time. Registration responses are deliberately identical in shape to avoid account
enumeration — a duplicate email returns `201` with the same body, which
`auth-flow.spec.ts` asserts.

**Access token.** 15-minute HS256 JWT (`ACCESS_TOKEN_TTL_SECONDS=900`), issuer `vaani-crm`, audience
`vaani-web`, carried in the httpOnly `vaani_at` cookie. HS256 with one shared secret is adequate for a
single API issuer; it must be revisited before any second service verifies tokens.

**Refresh token.** 30 days, stored only as `sha256(refreshToken)` in `sessions.refresh_token_hash`, never
plaintext. Rotation: the presenting row is marked `revoked_at` with reason `rotated` and a new row is
inserted carrying the same `family_id` and a `rotated_from` pointer
([auth.service.ts:455-463](../apps/api/src/auth/auth.service.ts#L455-L463)).
**Reuse detection:** presenting a token whose row is already revoked revokes every session in that family
with reason `reuse_detected` and logs `{ event: 'auth.refresh_reuse_detected' }` — the user is written to
the audit trail, the operator's log, but the incident is not yet escalated to anyone. That escalation is
Phase 2 work.

**Email verification / password reset / invitation tokens** are 32 random bytes, base64url, stored hashed
(`auth_tokens.token_hash`, `invitations.token_hash`), with TTLs from config (48 h / 30 min / 7 days).
The plaintext token exists only inside the mail message.

**Cookies** ([cookies.ts](../apps/api/src/common/cookies.ts)): `vaani_at` httpOnly path `/`; `vaani_rt`
httpOnly path `/api/v1/auth` so it is never sent to non-auth endpoints; `vaani_csrf` non-httpOnly so the
web app can read it and echo it in a header. All are `SameSite=Lax`.

- Gap: no `__Host-` / `__Secure-` name prefixes. `__Host-` is impossible for `vaani_rt` because the prefix
  requires `Path=/` and that cookie is scoped to `/api/v1/auth`; `__Secure-` requires the secure flag, so
  the rename has to ship together with the web app's `vaani_csrf` read and with `COOKIE_SECURE` on.
- `secure` follows `COOKIE_SECURE`, which defaults to `false` for local `http://localhost`, and
  [config.ts:118-130](../apps/api/src/config/config.ts#L118-L130) now **refuses to boot in production unless
  `COOKIE_SECURE=true`** — a deployment can no longer forget the flag and silently run session cookies over
  plain HTTP. Covered by `apps/api/test/security-headers.spec.ts`.

## 2. CSRF

Double-submit: the non-httpOnly `vaani_csrf` cookie must equal the `x-csrf-token` header, compared with
`timingSafeEqual` on equal-length buffers ([cookies.ts:63](../apps/api/src/common/cookies.ts#L63)).
`CsrfGuard` also rejects any mutating request whose `Origin` header is present and not exactly
`WEB_ORIGIN`, before the token check.

Ordering is part of the design and is easy to break: guards run Auth → Throttler → Permissions → Csrf,
and the token check is skipped when `request.auth` is absent. Auth runs first so the rate limiter can count
per agent instead of per IP. Consequences, all covered by tests:

- Anonymous `POST /auth/register` / `/auth/login` — no CSRF header needed (there is no session yet).
- The same endpoints called while signed in — CSRF header required, else `403 /security check failed/i`.
- A signed-in cross-origin mutation — `403 /origin/i` (PermissionsGuard may answer first, which is why
  `tenant-isolation.spec.ts` splits origin testing into a signed-in and a public case).
- A public endpoint with a foreign `Origin` (`POST /public/contact-messages`) — `403` even with no session,
  because the Origin check precedes the auth check.

## 3. Authorization

Four independent layers, in this order:

1. `AuthGuard` establishes identity from the access token + live session row (session `revoked_at` /
   `expires_at` are re-checked in Postgres, so logout really ends access). Mobile clients send the same
   access token as `Authorization: Bearer`; the CSRF guard returns early for that auth method because a
   bearer token is not ambient browser authority. Since Phase 5B, a `vka_` bearer token is resolved as a
   **tenant API key** instead: identity becomes the key's creator, `orgId` becomes the key's organization and
   the permission list is replaced by the key's scopes (§12) — and any route that has not opted in to those
   scopes is denied.
2. `PermissionsGuard` compares `@RequirePermissions` (all-of) or `@RequireAnyPermissions` (any-of)
   against the role's permission list resolved from the active organization. No organization →
   `403 NO_ACTIVE_ORG`. Wrong role → `403 FORBIDDEN`. A key that lacks a route's declared scope gets
   `403 FORBIDDEN` too.
3. **Lead row scope** (Phase 2): `own` / `team` / `all`, resolved from the same permission list
   ([lead-access.ts](../apps/api/src/leads/lead-access.ts)) and appended as a SQL predicate to every lead
   query, including counts, board and detail. `team` includes leads owned by the caller plus leads on a team
   the caller is an **active** member of.
4. **Call row scope** (Phase 3): `calls.view.own` / `.team` / `.all` in
   [call-access.ts](../apps/api/src/calls/call-access.ts), applied to list, detail and recording download.
   Writes are narrower: a wrap-up create requires a lead in the caller's lead scope, and update/upload/delete
   require `agent_user_id = caller`. A call id outside the scope returns `404`.
5. Row-level security in PostgreSQL, so a service bug that forgets a `WHERE org_id = $1` still returns
   nothing outside the pinned tenant.

Public endpoints are opt-in via `@Public()`; every route without that decorator requires a session. The
full endpoint/permission table is in [docs/phase-1-report.md](phase-1-report.md#4-api-surface).

The role matrix lives in one place
([permissions.ts](../packages/shared/src/permissions.ts#L107)) and is unit-tested
(`permissions.test.ts`), including the invariants that `owner` holds everything, `agent` is limited to
`org.view` + `leads.view.own` + call logging and own-call visibility, and `data.delete` is owner-only.

Seven functions run `SECURITY DEFINER` and therefore outside RLS: `auth_list_user_organizations` (0008), the
three retention sweeps (0014, 0016, 0019), `auth_resolve_api_key` + `auth_touch_api_key` (0021) and
`webhook_outbox_claim` (0023, re-created by 0024 to hand `lead_id` back with the event). Each is revoked from
PUBLIC and granted only to `vaani_app`, and each carries
its own filter — the membership join, the policy window, the revocation/expiry check, the lease. A change to
any of them is a security change; the full table is in
[architecture.md §3](architecture.md#the-exceptions-secu…ions).

## 4. Tenant isolation

- Every tenant query runs inside `BEGIN` + `set_config(..., true)` so the context cannot outlive the
  transaction ([db.service.ts](../apps/api/src/db/db.service.ts)).
- RLS is `ENABLE`d and `FORCE`d on 31 tables — all 30 tenant-scoped tables (Phase 2 sales, Phase 3 calling,
  Phase 4 follow-ups/campaigns/intelligence, Phase 5 `tasks`, `api_keys`, `data_erasure_requests` and
  `webhook_outbox`) plus `users`; `FORCE` matters because it applies to the table owner too.
- Fail closed: `nullif(current_setting(...), '')::uuid` yields `NULL` when unset and `= NULL` is never
  true. A missing context returns zero rows instead of every row.
- The identity pool (`vaani_auth`) can read only `users`, `sessions`, `auth_tokens` and the
  `organizations` / `roles` / `invitations` rows needed to build a session; it has no grant at all on
  `audit_logs`, `teams`, `subscriptions` or `data_retention_policies`, and INSERT-but-not-SELECT on the two
  public-form tables ([0007_grants.sql](../packages/db/migrations/0007_grants.sql)). Grants are
  deliberately narrower than RLS: RLS decides which rows are visible, grants decide which operations exist.
- `tenant-isolation.spec.ts` proves cross-org invisibility with two separate cookie jars (Northline /
  Meridian), asserts `GET /orgs/active` cannot be flipped to a foreign organization, and asserts a query
  with an empty context sees 0 invitations.

## 5. Logging and PII

- One log line per request with exactly six fields: `requestId, method, path, status, durationMs` plus
  level/time ([request-context.middleware.ts:22-28](../apps/api/src/common/request-context.middleware.ts#L22-L28)).
  **Request and response bodies are never logged**, so passwords, tokens, phone numbers and lead text cannot
  reach stdout by accident.
- The logger takes explicit field objects rather than free strings
  ([logger.service.ts](../apps/api/src/common/logger.service.ts)); there is no `console.log` of user input.
- Error responses are `{ requestId, code, message }`. Stack traces stay in the server log; SQLSTATEs are
  mapped (`23505`→409, `42501`→403) so driver internals never leak into the body
  ([errors.filter.ts:49-62](../apps/api/src/common/errors.filter.ts#L49-L62)). 5xx messages are generic.
- Client IP is hashed (`sha256`) before it is stored on the session row
  ([auth.service.ts:214](../apps/api/src/auth/auth.service.ts#L214)); raw IPs are not persisted.
- `audit_logs.summary` is a short human sentence written by the service, not a dump of the changed record.
  Phase 2 summaries name the action, not the person: `Lead created (Manual)`, `Stage changed to Qualified`,
  `Lead assignment changed`, `Imported 12 leads from a CSV file`. Lead names, phone numbers, emails and
  notes never enter the audit summary or the request log.
- CSV import issues reference the **row number** and a validation message (`Phone is not a valid Indian
mobile number`), never the offending cell value, so a preview error cannot echo PII into a log or a shared
  screenshot.
- Webhook delivery bodies do contain the lead payload by design (that is the integration), and are stored in
  `webhook_deliveries.payload`. That table is RLS-protected and `vaani_app` holds only `SELECT, INSERT`; no
  API endpoint exposes it yet.
- **Unmatched call-log numbers are never persisted or logged.** Sync re-matches each number against the
  caller's own leads; a personal number counts toward `discarded` and appears in no table, request line or
  audit field. The audit row stores counts only (`received`, `matched`, `discarded`, `duplicates`, `invalid`),
  never a phone number.
- **Recording access is audited, not logged.** Upload, download and delete write `call.recording_uploaded`,
  `call.recording_played` and `call.recording_deleted` audit rows with the call id, never the file contents
  or a storage path in the summary. The download response is `Cache-Control: private, no-store`.
- Call notes and dispositions are stored on `calls` and copied into the lead timeline. They are business
  records, not log lines; they are not written to stdout or to the audit summary.
- Test helper failures run `redact()` over Postgres connection strings before printing
  ([test/helpers/db.ts](../apps/api/test/helpers/db.ts)) so credentials cannot appear in CI logs.
- Pre-hydration exposure: inputs for credentials and personal fields have no `name` attribute, so values
  are not serialized into URLs or Next.js search params
  ([lib/form-values.ts](../apps/web/src/lib/form-values.ts)).

## 6. Rate limiting and abuse

Global `RATE_LIMIT_PER_MINUTE` (default 120) **per signed-in agent**, tightened per route
([auth.controller.ts](../apps/api/src/auth/auth.controller.ts),
[public.controller.ts](../apps/api/src/public/public.controller.ts)):

| Route                                              | Limit / 60 s |
| -------------------------------------------------- | -----------: |
| `auth/register`                                    |            6 |
| `auth/login`                                       |            8 |
| `auth/verify-email`                                |           10 |
| `auth/resend-verification`, `auth/forgot-password` |            5 |
| `auth/reset-password`                              |           10 |
| `auth/refresh`                                     |           60 |
| `public/demo-requests`, `public/contact-messages`  |            5 |
| `public/invitations/preview`                       |           20 |
| `public/invitations/accept`                        |           10 |
| `imports/preview`                                  |           20 |
| `imports/:id/commit`                               |           10 |
| `auth/mobile/login`                                |            8 |
| `auth/mobile/refresh`                              |           60 |
| `POST /calls` and `PATCH /calls/:id`               |           60 |
| `POST /calls/sync`                                 |           15 |

Signed-in routes key the counter on `org id + user id`
([rate-limit.guard.ts](../apps/api/src/common/rate-limit.guard.ts)), because a call centre shares one office
IP: one handset's runaway sync must not spend the budget of every teammate. Requests with no session —
sign-in, registration, public forms — keep the IP key, which is also where credential stuffing shows up.
The `test/rate-limit.spec.ts` suite proves both halves: exhausting `/calls/sync` as one agent leaves a second
agent on the same IP untouched, and the eighth sign-in from one IP passes while the ninth is refused.
A grouped sync request can carry up to `CALL_LOG_SYNC_MAX_ENTRIES` entries, so the practical cap is the
request count, not the number of calls.

Account lockout is stored in Postgres (`users.failed_login_count`, `locked_until`; defaults 8 failures /
15 minutes) so it survives an API restart and applies across nodes. Successful login resets both.

Counters live in one process unless `REDIS_URL` is set, in which case
[redis.ts](../apps/api/src/common/redis.ts) keeps them in Redis with a fixed window (`INCR`, then
`PEXPIRE … NX`, then `PTTL` in one transaction, so a hammering client cannot push its own reset time
forward). Until that is pointed at a real server the Redis path is unit-tested against a fake, not proven
against Redis; several replicas without it each count separately.

## 7. Transport, headers, CORS

- CORS is split by path ([cors.ts](../apps/api/src/common/cors.ts)): `/api/v1/public/lead-forms/` reflects the
  caller's origin with `credentials: false` and allows only GET/POST, so a hosted form can be embedded on any
  customer site; every other path allows only `WEB_ORIGIN` with credentials. `TRUST_PROXY=false` by default;
  enabling it sets `trust proxy` to 1 hop, which is what rate limiting and IP hashing depend on.
- `helmet` runs with `contentSecurityPolicy: false` and `crossOriginResourcePolicy: same-site`
  ([main.ts:34-38](../apps/api/src/main.ts#L34-L38)); the CSP is written by this project on both origins:
  - API ([security-headers.ts](../apps/api/src/common/security-headers.ts), mounted at
    [main.ts:39](../apps/api/src/main.ts#L39)): `default-src 'none'; img-src 'self'; media-src 'self';
object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, plus
    `upgrade-insecure-requests` in production. The API only serves JSON, audio and redirects, so nothing
    should ever execute from it. `media-src 'self'` exists only so an operator pasting a recording URL into
    the address bar still gets the browser's media player, which `default-src 'none'` would otherwise block.
  - Web ([next.config.ts:18-37](../apps/web/next.config.ts#L18-L37)): `default-src 'self'`, self-hosted
    fonts/images (fontsource ships the WOFF2 into `/_next/static/media`), and a `connect-src` built from the
    same `NEXT_PUBLIC_API_URL` that [api.ts:4](../apps/web/src/lib/api.ts#L4) calls, so the policy cannot
    drift from the origin the app actually uses. Development adds `'unsafe-eval'` (the dev bundle is
    eval-wrapped) and `ws://localhost:*` for HMR; production drops both and adds
    `upgrade-insecure-requests`.
  - Residual, deliberately: `script-src` keeps `'unsafe-inline'` because the App Router streams its RSC
    payload through inline `<script>` tags, and `'sha256-…'` cannot cover tags that differ per request.
    Closing it needs a per-request nonce (`experimental.csp.scriptSrcNonce`), which turns every page dynamic
    — Phase 5 work, not a pilot blocker. `style-src` keeps `'unsafe-inline'` for React style attributes.
  - Verified: production `next build` + `next start` on `http://localhost:3000` with the policy above —
    home, `/login` and `/register` render with zero console violations and the session check reaches
    `http://localhost:3001/api/v1/auth/me` (401, i.e. the request was allowed and answered).
- Both Dockerfiles run as `USER node` on `node:22-alpine`; the compose file keeps PostgreSQL and Redis on
  an internal network.

## 8. Secrets and dependencies

- `.env` is git-ignored, and `.env.example` now carries **no** secret at all: every password and connection
  string line is blank, `scripts/dev-db.mjs` refuses to start a cluster without `DEV_DB_ADMIN_PASSWORD`,
  `migrate.mjs` refuses to invent the `vaani_app` / `vaani_auth` passwords, `seed.mjs` takes the demo
  password from `VAANI_DEMO_PASSWORD` and never prints it, and compose interpolation uses `${VAR:?…}` so a
  missing value stops the command. The API still refuses to boot in production while `JWT_SECRET` contains
  `dev-only` ([config.ts:151](../apps/api/src/config/config.ts#L151)). CI generates its own throwaway
  passwords instead of copying the template
  ([ci.yml:31](../.github/workflows/ci.yml#L31)).
- `CREDENTIAL_ENCRYPTION_KEY` (32 bytes, base64) is the one key that protects a _reversible_ secret at rest —
  an outbound webhook's HMAC signing secret, which the API has to hand back verbatim to sign with. It is
  env-only, blank in `.env.example`, generated per-run in CI, and the config refuses to start in production
  with it empty or holding a `dev-only` placeholder
  ([config.ts:154-162](../apps/api/src/config/config.ts#L154-L162)). Losing it makes every stored secret
  unreadable — the drain then fails those deliveries closed with `credential_unreadable` instead of sending
  them unsigned.
- The local cluster's data directory is `DEV_DB_DATA_DIR` (`~/VaaniData/pgdata`), outside the repository, so
  `git clean -fdx`, a re-clone or deleting the project folder cannot remove real data — and cannot leak it
  into a commit either.
- Firebase credentials (`FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`) are env-only and must be
  all set or all blank; the config rejects a partial set. With none set, push is `skipped` and no token or
  credential is logged. Pushing is unverified against Google (§ below).
- Recording files are written under `RECORDING_DIR` with mode `0600` and a UUID filename; the storage key is
  tenant-prefixed and checked to stay inside the root, so a crafted key cannot escape the directory. There is
  no encryption-at-rest layer beyond the disk on the `local` driver; `STORAGE_DRIVER=s3` moves the objects
  into a bucket and playback uses short-lived presigned URLs (see §11), and the retention sweep honours each
  organization's `data_retention_policies.recording_days`.
- The Android licence gate is separate from the Node gate and runs in its own CI job. Its three coordinate
  exceptions are documented in `apps/android/app/build.gradle.kts`; EPL-1.0 is accepted only for unit-test
  classpaths (JUnit 4) and never for the app runtime.
- Copyright/SPDX headers are enforced by `scripts/add-headers.mjs` and CI.
- The licence gate blocks known-incompatible licences at build time; scope-walking was broken until this
  phase and is described in [DEPENDENCIES.md](../DEPENDENCIES.md).
- `npm audit` runs in CI at `--audit-level=high` and is **advisory (`|| true`)**; the triage of the current
  findings is in `DEPENDENCIES.md`. Every reachable one is tied to a feature not built yet (multer is unused
  — CSV import parses in the browser, so there is still no upload surface in this repo).

## 9. Privacy and DPDP posture (India)

Implemented: consent-bearing contact/demo forms with source capture, per-organization
`data_retention_policies` (read/write behind `org.view` / `org.manage`), an audit trail that is append-only
for `vaani_app` (`SELECT` + `INSERT`, no `UPDATE`/`DELETE` grant or policy),
email-verified identities, and hashed-at-rest tokens.

Not implemented, and therefore **not compliant** for real customer data yet: a grievance-officer contact on
the legal pages beyond the placeholder text, DPIA, subprocessor list, encryption at rest beyond PostgreSQL
defaults, and any consent-record lineage for imported leads. Phase 1 and the Phase 2 lead slice were built
against an empty tenant; no personal data of real customers exists in this repository.

Data-subject access and erasure moved out of that list in Phase 5C: `GET /data/export` produces a portable
JSON copy of the workspace (behind `data.export`, audited, no secret material in the bundle) and the erasure
queue lets a member request and an owner approve the hard deletion of a lead with every child row. Retention
purge jobs also moved out in Phase 4A/4B — recordings, messages and transcripts are swept against each
organization's own policy window, by host cron or by the queued scheduler. What remains is the paperwork:
the notice, the officer, the DPIA and the subprocessor list.

Phase 2 adds a second store of personal data: a CSV preview keeps the normalized candidate rows (name,
phone, email, company, city, notes) in `lead_imports.rows` until the batch is committed, and committed
batches keep them indefinitely. RLS and grants protect the table, but nothing purges old preview batches.
Imported leads carry `source = csv_import` and no per-row consent lineage — the uploader asserts they have
the right to contact those numbers.

Phase 3 adds a third: call metadata (duration, direction, outcome, notes) and, optionally, a recorded audio
file. Call rows are retained indefinitely; recordings are deleted only when the agent deletes them through
the app. The upload requires an explicit "I may keep and review this recording" confirmation, and the
server records `consent_confirmed_at`, but this is a **technical and evidentiary gate, not legal advice**.
Under the DPDP Act and Indian telecom practice, recording a call without notice can be unlawful regardless
of what the agent clicks; the deployment must add a spoken/IVR notice and a retention policy before real
customer calls are recorded. Unmatched personal call-log entries are discarded before storage, which is the
one privacy boundary this phase implements end to end.

## 10. Leads, CSV import and webhooks (Phase 2)

**Lead visibility.** Three scopes, all enforced in the API before any row leaves Postgres:
`leads.view.all` → whole organization; `leads.view.team` → owned by the caller or on one of their active
teams; `leads.view.own` → owned by the caller. A caller with none of the three gets `403` from
`RequireAnyPermissions` before the service runs. Every read path (list, counts, board, detail) and every
write path (`loadScoped`) uses the same predicate, so changing `:id` to a lead outside the scope returns
`404`, not the other tenant's record. `leads.assign` is required to move ownership or import on behalf of
someone else; assigning validates the target is an active member of the same organization.

**Per-org dedupe.** `UNIQUE (organization_id, phone_e164)` plus a normalized `+91` + 10-digit format
(`CHECK` in [0009_leads.sql](../packages/db/migrations/0009_leads.sql)) means the same phone can exist once
per tenant. Create and update return `409 CONFLICT`; the CSV preview reports the duplicate instead of
failing the batch.

**CSV import.** The browser parses the file (≤ 2 MB), never the API, so no multipart/upload surface exists.
`POST /imports/preview` accepts at most 2000 rows, normalizes phones, rejects missing names, detects
in-file duplicates and existing leads, and persists the validated rows plus the mapping and default source.
`POST /imports/:id/commit` locks the batch row, inserts with `ON CONFLICT DO NOTHING`, writes one `import`
activity per new lead, and refuses a second commit with `409`. Bulk import deliberately does **not** fan out
webhooks: it would turn one upload into thousands of outbound requests.

**Outbound webhooks.** Creating an endpoint (`integrations.manage`, i.e. owner/admin today) returns its HMAC
secret **once**; listing never includes it. The secret is stored as AES-256-GCM ciphertext
(`v1.<iv>.<tag>.<ciphertext>`, [credential-codec.ts](../apps/api/src/security/credential-codec.ts)) sealed
with `CREDENTIAL_ENCRYPTION_KEY` and the owning organization as additional authenticated data, so a row copied
into another workspace refuses to open. Delivery is a JSON `POST` with
`x-vaani-event`, `x-vaani-event-id`, `x-vaani-delivery-id`, `x-vaani-attempt` and
`x-vaani-signature: sha256=<hex>` over the exact body bytes, with `redirect: 'error'` and a
`WEBHOOK_TIMEOUT_MS` deadline (default 5 s). The URL gate accepts only `https://` public hosts and rejects
credentials, IP literals and `.local` / `.internal` names
([webhooks.service.ts:36-57](../apps/api/src/webhooks/webhooks.service.ts#L36-L57)).
With no key configured, creation answers `503 CREDENTIALS_UNCONFIGURED` and the drain refuses to sign rather
than writing or using a plaintext secret.

Since Phase 5D the event is written into `webhook_outbox` **inside the lead transaction**, so a rollback
queues nothing and a restart cannot lose a committed event. A drain claims batches through the
`SECURITY DEFINER` `webhook_outbox_claim(batch, lease)` — `FOR UPDATE … SKIP LOCKED` plus a lease timestamp,
which is what stops two API replicas sending the same event and lets a row abandoned mid-delivery be
reclaimed after `WEBHOOK_LEASE_SECONDS`. Failures retry with exponential backoff
(`WEBHOOK_BACKOFF_SECONDS · 2^(attempt-1)`, capped at one hour) until `WEBHOOK_MAX_ATTEMPTS`, after which the
row goes `dead` and an operator replays it with `POST /webhooks/outbox/:id/replay`. Every attempt still writes
a `webhook_deliveries` row with status, error class and duration — that table is the append-only history, the
outbox is the work queue, and a delivered row is deleted rather than marked. Success resets `failure_count`,
failure increments it and sets `last_failure_at`. The stored error is the HTTP status or the exception
**class**, never the fetch message, because that message can contain the URL. `GET /webhooks/outbox` and the
replay route are session-only: a tenant API key can neither read the queue nor push events back through it,
and the listing never returns the signing secret.

Rows created before Phase 6D are converted once by `npm run credentials:encrypt -- --apply`, which reads them
through `ADMIN_DATABASE_URL` (the API never does), seals each in place, and then validates the
`webhook_endpoints_secret_encrypted` CHECK so no role can write a plaintext secret afterwards. The operator
steps are in [runbook.md](runbook.md).

Gaps in this slice:

- The URL gate is lexical. DNS rebinding to a private address, and a public host that later resolves
  internally, are not stopped; outbound egress must be restricted at the network layer before webhooks are
  used with real data.
- A secret can be rotated through `POST /webhooks/:id/rotate-secret` (Phase 6C); the new value is returned
  once, sealed before the write, and the change is audited. Rotation applies to already-queued events too,
  so the receiver must switch before the next drain or those deliveries fail.
- Repeated failures are counted but never disable an endpoint by themselves, and a `dead` row waits for an
  operator — the queue is now visible in Settings and replayable there, but there is no alert.
- Delivery payloads include lead name and phone. That is intended for the integration receiver, but it means
  the destination system inherits the same DPDP obligations.

## 11. Calls, recordings and device sync (Phase 3)

**Call visibility.** `calls.view.all` sees every call in the organization; `calls.view.team` sees calls by
agents on the caller's active teams; `calls.view.own` sees only the caller's own calls. The predicate is
built once in [call-access.ts](../apps/api/src/calls/call-access.ts) and used by list, detail and
recording download. A call outside the scope returns `404`, not another agent's row.

**Write scope.** Creating a wrap-up is allowed only for a lead the caller can already see, so a crafted
`leadId` cannot attach a call to a foreign or invisible lead. Editing a call, uploading a recording and
deleting a recording require `calls.log` or `recordings.upload` **and** `agent_user_id = caller`; an admin
cannot silently rewrite an agent's wrap-up through this API today.

**Personal-call privacy.** Android sync sends the call-log window to `POST /calls/sync`. The server
normalizes each number, looks it up among the **caller's own non-archived leads**, and inserts only matches.
Every other entry is counted as `discarded` and dropped before any insert, audit field or log line. The
response reports per-entry status (`created`, `duplicate`, `discarded`, `invalid`, `failed`) by index only,
and the five counters are disjoint. The suite's mixed batch of six entries comes back as one recorded, one
discarded unknown number, one duplicate, two `invalid` (`time_future`, `time_too_old`) and one `failed`
unparseable number, so `matched + discarded + duplicates + invalid + failed = received` is asserted on every
sync response.

**Recordings.** The endpoint accepts only `audio/*` MIME types on a fixed list, ≤ 25 MB, a non-empty body,
and the header `x-recording-consent: confirmed`. Consent is stored as `consent_confirmed_at`; the file is
written outside the web root with `0600`, hashed with SHA-256, and is replaced or removed atomically with
its row. Download requires `recordings.listen` plus call read scope, is audited, and is served with
`private, no-store`. The Android app never records cellular audio itself; it uploads a file the agent
selects through the system picker.

**Device tokens.** A push token is stored per organization and token, so a second agent signing in on the
same handset takes the row over instead of leaving the previous agent's copy. The token is never logged.
`SessionManager.logout()` calls `POST /devices/push-token/remove` before clearing the local session, so
signing out detaches the handset; offline, both calls fail and the session is still cleared locally. A send
that FCM reports as `UNREGISTERED` deletes the row server-side. Push delivery requires a Firebase project,
which does not exist in this build, so `PushService` reports `skipped` and no request leaves the server.

Gaps in this slice:

- Recordings on local disk only when `STORAGE_DRIVER=local` (the default): no encryption beyond the
  volume, and multi-replica hosting breaks downloads unless storage is moved to `s3`. The `s3` driver gives
  every replica the same objects and can serve playback through a presigned URL.
- A presigned playback URL is a bearer token for the length of `RECORDING_URL_TTL_SECONDS` (default 300 s,
  30-3600 allowed). Anyone holding it can fetch that one recording until it expires, which is why the API
  audits the listen before issuing it and never puts the link in a log or an email.
- Retention is a cron, not a guarantee: `recordings_delete_expired(batch)` deletes only rows already past
  their organization's `data_retention_policies.recording_days`, and files are removed after the row.
  `follow_up_messages_delete_expired` and `call_transcripts_delete_expired` apply the same rule to messages
  (`message_days`) and transcripts (`transcript_days`, deleting the derived insight with the transcript). If
  the sweep is never scheduled, all three outlive their policy.
- Push delivery is unverified end to end; a token can be registered but no notification has been delivered
  through real FCM (the suite fakes the FCM and OAuth endpoints). The app's sign-out call is compile-checked,
  not walked on a handset.
- A session that ends without a sign-out (expired refresh token, app data cleared, uninstall) leaves the
  token row in place until the handset is registered by the next agent on it, or FCM reports it `UNREGISTERED`
  and the send prunes it.
- Call and recording deletion was agent-driven only until Phase 5C: `data.delete` now gates an audited,
  two-person erasure workflow that hard-deletes a lead with its calls, recordings, transcripts, insights,
  QA reviews, follow-ups, tasks and campaign links, and removes the recording files after the transaction
  commits. It is a subject-request response, not a scheduled purge — the retention sweep remains the
  per-organization policy path.
- Wrap-up editing is proven at the contract level, not on glass: the API tests cover `PATCH /calls/:id`
  (including blank-clears-note and omitted-leaves-value), and the app unit-tests cover the request payload
  and the list-row decode. The edit sheet itself has not been driven on a handset.
- The consent checkbox is not a substitute for call-recording notice under DPDP/telecom rules.

## 12. Tasks, API keys, data protection and the outbox (Phase 5)

**Tasks** are ordinary tenant rows: `tasks` is RLS-forced, the lead it points at is checked against the
caller's own lead scope, and only a caller with `leads.assign` may hand work to somebody else
(`assertActiveMember` additionally requires the target to be an active member of the same organization).
There is no DELETE grant on the table, so cancelling is a status. Task create/update/delete are audited.

**Tenant API keys** (`api_keys.manage`) are the one place a bearer credential acts without a person present:

- The token is `vka_` + 32 random base64url bytes. Only `sha256(token)` is stored, and the plaintext is
  returned once at creation. A database dump therefore does not hand out working credentials, and a lookup
  by hash needs no search over tenant rows (`key_hash` is unique).
- Keys are **default-deny**. `PermissionsGuard` rejects any key on a route that has not listed its scopes
  with `@RequireApiScopes(...)`, so a route added later is closed to integrations until someone opts it in.
  Today the surface is leads read/write, tasks read/write and `GET /dashboards/operations`.
- A key acts as its creator but carries only the permissions implied by its scopes
  (`permissionsForApiScopes`), never the creator's full matrix. Revoking or the `expires_at` deadline stops
  resolution immediately, because `auth_resolve_api_key` filters on both. If the creator is suspended or
  leaves the workspace, resolution returns nothing — a key cannot outlive its owner's membership.
- `auth_resolve_api_key` is `SECURITY DEFINER` (the hash lookup happens before any tenant context exists),
  revoked from PUBLIC and granted only to `vaani_app`. `auth_touch_api_key` writes `last_used_at` at most
  once a minute so a busy integration is not a write per call.
- The key is a session-equivalent bearer token: it goes through the same rate limiter, the `vka_` prefix is
  checked before any hashing work, and no token material is ever logged. A listing shows the name, the
  scopes and the 8-character display prefix — never a hash and never a full token.
- Keys cannot manage keys, read the webhook queue, export data or approve erasure — those routes are either
  permission-gated without a scope declaration or deliberately closed.

**Organization export** (`data.export`) returns the workspace's own rows as JSON. It never includes password
hashes, session or refresh tokens, API-key hashes or prefixes beyond the 8-character display prefix, webhook
signing secrets, or recording storage keys. Each table is capped at `DATA_EXPORT_ROW_LIMIT` rows and any cut
is named in `meta.truncated`, so a consumer can tell a partial copy from a complete one. The export is
audited with the row count. It contains customer PII by design — treat the downloaded file as another copy of
the database.

**Erasure** is the reviewed exception to "leads are archived, never deleted":

- Any member who can see the lead may file a request; only `data.delete` (owner) decides. A second pending
  request for the same lead is refused with `409 ERASURE_PENDING`, and a decided request cannot be re-decided
  (`409 ALREADY_DECIDED`) because the row is locked `FOR UPDATE` first.
- Approval deletes the lead inside one tenant transaction, so the FK cascades remove activities, calls,
  transcripts, insights, QA reviews, follow-ups, tasks and campaign links together; queued webhook events for
  that lead are deleted in the same transaction, the payloads of the webhook **attempts already logged** for
  it are replaced with a redaction marker (the attempt, status code and timestamps stay, so the workspace can
  still prove it told a receiver), and the recording files are removed from the storage driver only after the
  commit, because a file delete cannot be rolled back.
- `data_erasure_requests` keeps the decision after the person is gone: `lead_id` has no FK, and
  `lead_name` is nulled on completion while the reason and the approver stay. That is the evidence a
  grievance response needs; it is also why the queue view is owner-only.
- What is **not** erased is stated plainly: `audit_logs` entries about the lead stay (they name the actor,
  the action and counts, not the customer's phone), and any copy already handed to a webhook receiver or
  exported to a client is outside this system's reach. Since 0024 the local delivery log no longer counts as
  one of those copies: `webhook_deliveries.payload` is redacted for an erased lead.

Gaps in this slice:

- No data-subject self-service portal: a request has to be filed by a member who can see the lead.
- Erasure is per lead. There is no bulk purge of a workspace, and no path that erases a _user's_ own account
  data beyond organization membership.
- The delivery queue is visible and replayable in Settings → Delivery queue (Phase 6C) and signing secrets
  rotate in place there. The per-attempt `webhook_deliveries` history still has no screen and is an SQL
  operator read.
- The claim function sees every tenant's queued payloads in one call. It is granted to `vaani_app` only and
  returns only what the drain needs, but it is a cross-tenant surface and belongs in the same review class as
  the retention functions (see §4 and architecture.md).

## 13. Hosted lead forms (Phase 6A)

- The public link is a 24-byte random token (`lf_` plus 32 base64url characters) with a `UNIQUE` constraint.
  It is a bearer capability: anyone holding it can render this one form and submit to it, and nothing else
  in the workspace is reachable with it.
- Lookup goes through `public_lead_form_lookup(token)`, a `SECURITY DEFINER` function granted only to
  `vaani_app`. It returns a row only when the organization, the form and at least one of the owner/creator
  pair are active, so pausing the form or losing both people makes the token answer `404` with no partial
  data. It returns no audit rows, no other forms and no customer records.
- A submission runs as an ordinary tenant request under `withTenant(...)` with the resolved member as the
  actor, reusing `LeadsService.create()`. The visitor never supplies an organization, owner, stage or
  permission. `email`, `company`, `city` and `message` are dropped server-side when the form's toggle is off,
  so a crafted request cannot smuggle a field the business chose not to collect.
- Duplicate phone numbers receive the same success message as a new lead; only the team sees `duplicate` in
  the submission log. That is deliberate anti-enumeration, not a silent failure.
- A hidden `website` honeypot discards bot submissions with a success response and no writes.
- Unauthenticated rate limits: 60 form reads and 10 submissions per minute per network. The form is for real
  enquiries, not bulk imports.
- CORS reflects any origin only for `/api/v1/public/lead-forms/` and never with credentials. The matching
  `@AllowAnyOrigin()` CSRF opt-out is scoped to that one POST, which is unauthenticated and accepts no
  cookies; every authenticated mutation still requires the double-submit token.
- Erasure blanks `lead_form_submissions.name` and `phone_e164` before deleting the lead. The export bundle
  includes lead forms and submissions but deliberately omits the tokens, so a downloaded copy cannot mint
  working links. Submissions have no retention window of their own yet (see §15).

## 14. Incentive estimates (Phase 6B)

- The permission split is deliberate: `incentives.view` is held by every call-facing role (agent through
  owner), while `incentives.manage` is held only by owner and admin. A team lead can see the numbers but
  cannot set the rates.
- The preview scope reuses the lead permissions: `leads.view.all` returns the workspace, `leads.view.team`
  returns the caller's own team, and an agent-only caller gets exactly one row — themselves. There is no
  separate "incentives scope" that could drift from the lead scope.
- The query joins the caller's organization on every table and runs inside `withTenant`, so RLS is still the
  boundary. The estimate is computed in the request, not cached and not written anywhere; no payout, ledger,
  invoice or export row exists for it.
- Rules and versions are tenant-scoped with composite foreign keys and `ENABLE` + `FORCE` RLS. Versions are
  `SELECT`/`INSERT` only for `vaani_app`: even a compromised API process cannot rewrite a rate that was used
  for a past period.
- Money maths lives in one place (`computeIncentive`) with unit tests for slab boundaries, fractional units,
  caps and paise rounding. The API rejects non-contiguous slabs, more than six slabs, an open slab that is
  not last, caps above ₹1 crore, ranges longer than 366 days and a version dated on or before the latest
  one, so a past estimate's rate cannot be silently replaced.
- Activity is not personal surveillance: the estimate reads only call outcome/duration/day and the lead's win
  timestamp and owner. It does not read transcripts, QA notes, locations or message bodies.

## 15. Known risks still open

1. The CSP ships on both origins, but `script-src` still carries `'unsafe-inline'` (see section 7). Until
   Next supports a nonce without forcing dynamic rendering, an injected inline `<script>` in the web app is
   still executable — the React escaping and the single `dangerouslySetInnerHTML` audit are the real defence.
2. `COOKIE_SECURE` is now forced in production, but the cookies are still unprefixed: no `__Host-` /
   `__Secure-` names, so a subdomain can set a `vaani_at` cookie of its own.
3. Redis throttle storage and the queued sweep exist but have never met a real Redis on this machine; until
   they do, a multi-replica deploy counts separately per process unless `REDIS_URL` is set and verified.
4. Refresh-reuse detection writes to the audit log but raises no alert.
5. `/app/*` protection is client-side; only the API guards are authoritative.
6. `GET /api/v1/public/dev-mailbox` serves the local mailbox (verification and reset links) and is already
   hard-404 in `NODE_ENV=production`
   ([public.controller.ts:119-126](../apps/api/src/public/public.controller.ts#L119-L126)). The residual risk
   is deployment, not code: any environment that is reachable but not marked production exposes every
   live token.
7. `roles.manage` is defined but required by no endpoint yet, so the roles screen reflects the seed matrix
   rather than a live editable policy.
8. HS256 shared-secret JWTs; revisit with RSA/ECDSA before multiple verifiers.
9. Lead row scope is application-level. A future endpoint that queries `leads` directly must reuse
   [lead-access.ts](../apps/api/src/leads/lead-access.ts) or it will show the whole tenant to an agent.
10. Stored CSV previews and webhook delivery payloads hold PII with no retention purge. `lead_imports.rows`
    keeps its normalized candidate rows until the batch is committed and is never swept afterwards, and
    `webhook_deliveries` is append-only by grant, so a delivered payload stays until an owner erases the lead
    or the DBA intervenes.
11. Webhook delivery is durable as of Phase 5D (outbox in Postgres, retry with backoff, dead-letter and an
    operator replay) but it is still only as good as the network egress policy: the URL gate is lexical, so a
    hostname that later resolves to a private address is not caught. Restrict egress before real data flows.
12. Webhook endpoint secrets are AES-256-GCM ciphertext in Postgres as of Phase 6D and rotate in place as of
    Phase 6C, but losing `CREDENTIAL_ENCRYPTION_KEY` makes every one of them unreadable. Rotation is immediate
    for queued events too, so a receiver that has not switched yet will reject deliveries signed with the new
    secret until it does. `device_push_tokens.token` is still plaintext: a random-IV cipher would break its
    `UNIQUE (organization_id, token)` upsert and the two DELETE-by-token paths, so encrypting it needs a
    deterministic blind index (the `api_keys.key_hash` pattern) — deliberately out of this phase.
13. **Android is emulator-verified only.** No physical handset, SIM, dual-SIM chooser or OEM background
    policy has been exercised. WorkManager may be killed by battery optimisation on real devices.
14. **No recording notice.** Consented uploads are evidence of a click, not of lawful notice to the other
    party. A sweep exists (`recording_days`, default 90) but only runs when scheduled (`npm run
recordings:retention` or the BullMQ job with `REDIS_URL`).
15. **Local-disk recordings** are unencrypted at the volume level and tied to one API replica.
16. **Push is not configured**, so the device-token path is storage-only until a Firebase project exists.
17. Call-log sync relies on the agent granting `READ_CALL_LOG`; if it is denied the app reports the gap but
    the CRM still receives manual wrap-ups. There is no in-app explanation flow for the permission beyond
    the system dialog.
18. **Follow-up bodies and transcripts are PII at rest.** `follow_up_messages` stores the recipient address
    and the full message so the outbox can show what was sent. Retention follows `message_days` (default 730) through the same sweep, which must be scheduled to take effect. Transcripts follow
    `transcript_days` (default 365); an expired transcript takes its derived summary and sentiment with it,
    while human QA notes remain part of the call record. The audit log stores neither address nor body.
19. **Transcription is self-hosted, not vendored.** `CALL_AI_PROVIDER=whisper` posts the stored recording to a
    server you run, so audio leaves the API process but not your infrastructure — provided the URL really points
    inside it. Two residual risks: the hop is plain HTTP unless the URL is `https://`, and the server holds the
    model and every recording it receives, so it needs the same access control and log hygiene as the database.
    The provider's error log records an event name, the model, a status code and the exception class — never the
    audio, the transcript, the endpoint URL or the bearer key. There is no hosted-vendor adapter; adding one is
    a DPDP decision and needs a data-processing agreement before it is switched on.
20. **Human QA scores are not identity-proof.** `qa_reviews` records the signed-in reviewer; it cannot stop
    one reviewer from scoring their own call if the role matrix allows them to view it. Restrict `qa.review`
    to dedicated reviewers if that matters.
21. **A tenant API key is a long-lived bearer secret.** It is stored only as a hash, but anyone holding the
    plaintext can read or write inside that workspace until it is revoked or expires: there is no IP
    allow-list, no per-key rate budget (it shares the owning agent's), and no way to narrow a key below its
    declared scopes after creation. Issue short `expiresInDays`, and revoke on any suspicion — revocation is
    immediate because every request re-resolves the key.
22. **`GET /data/export` hands a browser a full copy of the workspace.** The bundle excludes secret material
    but contains customer names, phones, emails, notes, call wrap-ups, transcripts and the audit log, as an
    unencrypted `.json` download. Whoever triggers it must treat the file with the same care as a database
    dump; the action is audited with the row count.
23. **Erasure redacts, it does not everywhere delete.** Approval deletes the lead and its child rows, cancels
    queued webhook events and replaces the payload of every webhook attempt logged for that lead with a
    marker. What survives is deliberate: `audit_logs` (counts and the actor, not the customer's details),
    the erasure request row, and the attempt rows with their status codes and timestamps — the record of the
    erasure has to outlive the person. Anything that already **left** the system stays out there: a receiver
    that was sent the lead keeps its copy, and so does any `.json` export someone downloaded. A data-subject
    response therefore needs the export plus a statement of what left the system.
24. **A lead form's token is a bearer capability.** There is no CAPTCHA, only a honeypot and a per-network
    submission limit. Do not paste a form link where it will be scraped if spam becomes a problem; deleting
    the form and creating a new one rotates the token.
25. **Lead form submissions have no retention policy of their own.** A row survives until the form is
    deleted or its lead is erased (which blanks the name and phone). A duplicate submission has no lead to
    erase, so its name and phone stay until the form is deleted. Decide whether a sweep is needed before a
    long pilot.
26. **An incentive estimate is a projection, not evidence.** It is recomputed from live rows every time it
    is opened, so editing a call, moving a stage or reassigning a lead changes past periods. `won_at` records
    only the current win: a lead that is reopened and won again loses the earlier timestamp, and the win
    follows the current owner rather than whoever closed it. Take a copy of the screen before payroll if a
    signed-off number is required; there is no snapshot table by design in this phase.
27. **A transcript is only as good as its audio.** Nothing checks that the uploaded file is speech, so a
    silent, truncated or wrong-language recording produces a short or empty transcript; an empty answer is
    refused as an error rather than turned into a summary. An empty `WHISPER_LANGUAGE` means the server detects
    per call and the row records `auto` rather than a language nobody verified. The summary is extractive — it
    quotes the transcript and adds no analysis of its own.
