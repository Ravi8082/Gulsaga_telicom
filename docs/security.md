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
   bearer token is not ambient browser authority.
2. `PermissionsGuard` compares `@RequirePermissions` (all-of) or `@RequireAnyPermissions` (any-of)
   against the role's permission list resolved from the active organization. No organization →
   `403 NO_ACTIVE_ORG`. Wrong role → `403 FORBIDDEN`.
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

`auth_list_user_organizations` is `SECURITY DEFINER` and therefore runs outside RLS; its membership join is
the only filter. See [architecture.md](architecture.md#the-one-exception-to-be-aware-of).

## 4. Tenant isolation

- Every tenant query runs inside `BEGIN` + `set_config(..., true)` so the context cannot outlive the
  transaction ([db.service.ts](../apps/api/src/db/db.service.ts)).
- RLS is `ENABLE`d and `FORCE`d on all 20 tenant tables (Phase 2 adds seven sales tables, Phase 3 adds
  `calls`, `call_recordings`, `device_push_tokens`); `FORCE` matters because it applies to the table owner
  too.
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

- CORS is enabled only for `WEB_ORIGIN` with credentials
  ([main.ts:35-38](../apps/api/src/main.ts#L35-L38)). `TRUST_PROXY=false` by default; enabling it sets
  `trust proxy` to 1 hop, which is what rate limiting and IP hashing depend on.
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
  `dev-only` ([config.ts:119](../apps/api/src/config/config.ts#L119)). CI generates its own throwaway
  passwords instead of copying the template
  ([ci.yml:31](../.github/workflows/ci.yml#L31)).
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

Not implemented, and therefore **not compliant** for real customer data yet: data-subject access/export,
erasure, retention purge jobs (the policy row is stored but nothing reads it on a schedule), a grievance-
officer contact on the legal pages beyond the placeholder text, DPIA, subprocessor list, encryption at rest
beyond PostgreSQL defaults, and any consent-record lineage for imported leads. Phase 1 and the Phase 2 lead
slice were built against an empty tenant; no personal data of real customers exists in this repository.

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
secret **once**; listing never includes it. Delivery is a JSON `POST` with
`x-vaani-event` and `x-vaani-signature: sha256=<hex>` over the exact body bytes, `redirect: 'error'`, a 5 s
timeout, and a best-effort in-process fan-out after the tenant transaction commits — a failing receiver never
rolls back a lead change. The URL gate accepts only `https://` public hosts and rejects credentials, IP
literals and `.local` / `.internal` names
([webhooks.service.ts:35-56](../apps/api/src/webhooks/webhooks.service.ts#L35-L56)). Every attempt writes a
`webhook_deliveries` row with status, error class and duration; success resets `failure_count`, failure
increments it and sets `last_failure_at`. The error stored is the HTTP status or the exception **class**,
never the fetch message, because that message can contain the URL.

Gaps in this slice:

- The URL gate is lexical. DNS rebinding to a private address, and a public host that later resolves
  internally, are not stopped; outbound egress must be restricted at the network layer before webhooks are
  used with real data.
- Webhook secrets are stored in the database in plaintext (they must be, to sign) and cannot be rotated
  through the API; deleting and recreating the endpoint is the only path.
- No retry/backoff, no dead-letter queue, no automatic disabling after repeated failures, and no delivery
  log API or UI.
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
- Call and recording deletion is agent-driven only; there is no admin erasure workflow. The retention sweep
  covers the scheduled case but is per-organization policy, not a subject-access response.
- Wrap-up editing is proven at the contract level, not on glass: the API tests cover `PATCH /calls/:id`
  (including blank-clears-note and omitted-leaves-value), and the app unit-tests cover the request payload
  and the list-row decode. The edit sheet itself has not been driven on a handset.
- The consent checkbox is not a substitute for call-recording notice under DPDP/telecom rules.

## 12. Known risks to carry into Phase 4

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
10. Stored CSV previews and delivery payloads hold PII with no retention purge.
11. Webhook delivery is best-effort and single-process; a restart loses in-flight attempts. Move it to
    BullMQ (and add retries, a dead-letter state and an egress allow-list) before relying on it.
12. Webhook endpoint secrets are plaintext in Postgres and cannot be rotated without deleting the endpoint.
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
19. **Transcription is not enabled.** `CALL_AI_PROVIDER` defaults to `none` and the only alternative in this
    tree is the demo stub, which writes a labelled sample transcript without reading any audio. Nothing
    leaves the deployment. When a real provider is added, sending customer audio to it becomes a DPDP
    decision and needs a data-processing agreement before it is switched on.
20. **Human QA scores are not identity-proof.** `qa_reviews` records the signed-in reviewer; it cannot stop
    one reviewer from scoring their own call if the role matrix allows them to view it. Restrict `qa.review`
    to dedicated reviewers if that matters.
