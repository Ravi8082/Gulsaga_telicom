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

- Gap: no `__Host-` / `__Secure-` name prefixes.
- Gap: `secure` follows `COOKIE_SECURE`, which defaults to `false`, and
  [config.ts:81-88](../apps/api/src/config/config.ts#L81-L88) validates `JWT_SECRET` and `WEB_ORIGIN` in
  production but **does not force `COOKIE_SECURE=true`**. A deployment that forgets the flag runs session
  cookies over plain HTTP without complaint.

## 2. CSRF

Double-submit: the non-httpOnly `vaani_csrf` cookie must equal the `x-csrf-token` header, compared with
`timingSafeEqual` on equal-length buffers ([cookies.ts:63](../apps/api/src/common/cookies.ts#L63)).
`CsrfGuard` also rejects any mutating request whose `Origin` header is present and not exactly
`WEB_ORIGIN`, before the token check.

Ordering is part of the design and is easy to break: guards run Throttler → Auth → Permissions → Csrf,
and the token check is skipped when `request.auth` is absent. Consequences, all covered by tests:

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
  audit field. The audit row stores counts only (`received`, `matched`, `discarded`, `duplicates`), never a
  phone number.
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

Global 120 req/min/IP, tightened per route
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

Call, dashboard and device routes use the global 120/min default. `POST /calls/sync` is therefore also
120/min per IP; a grouped sync request can carry many entries, so the practical limit is the request count,
not the number of calls. A per-agent sync budget is worth adding before large fleets.

Account lockout is stored in Postgres (`users.failed_login_count`, `locked_until`; defaults 8 failures /
15 minutes) so it survives an API restart and applies across nodes. Successful login resets both.

Throttling is in-memory (`@nestjs/throttler`), which is per-process. With more than one API replica the
effective limit multiplies — Redis-backed storage is a Phase 2 requirement.

## 7. Transport, headers, CORS

- CORS is enabled only for `WEB_ORIGIN` with credentials
  ([main.ts:35-38](../apps/api/src/main.ts#L35-L38)). `TRUST_PROXY=false` by default; enabling it sets
  `trust proxy` to 1 hop, which is what rate limiting and IP hashing depend on.
- `helmet` is installed with `crossOriginResourcePolicy: same-site`, but
  **`contentSecurityPolicy: false`** — there is no CSP today. This is the largest single hardening gap in
  Phase 1 and needs a policy that allows the web origin, the API origin, and the font/script sources.
- Both Dockerfiles run as `USER node` on `node:22-alpine`; the compose file keeps PostgreSQL and Redis on
  an internal network.

## 8. Secrets and dependencies

- `.env` is git-ignored; `.env.example` carries obviously fake values and the API refuses to boot in
  production while `JWT_SECRET` contains `dev-only`
  ([config.ts:82](../apps/api/src/config/config.ts#L82)).
- Firebase credentials (`FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`) are env-only and must be
  all set or all blank; the config rejects a partial set. With none set, push is `skipped` and no token or
  credential is logged. Pushing is unverified against Google (§ below).
- Recording files are written under `RECORDING_DIR` with mode `0600` and a UUID filename; the storage key is
  tenant-prefixed and checked to stay inside the root, so a crafted key cannot escape the directory. There
  is no encryption-at-rest layer beyond the disk, no signed URL and no retention purge yet.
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
response reports per-entry status (`created`, `duplicate`, `discarded`, `failed`) by index only. This was
verified with a live mixed batch: six received, three matched, three discarded, two duplicates.

**Recordings.** The endpoint accepts only `audio/*` MIME types on a fixed list, ≤ 25 MB, a non-empty body,
and the header `x-recording-consent: confirmed`. Consent is stored as `consent_confirmed_at`; the file is
written outside the web root with `0600`, hashed with SHA-256, and is replaced or removed atomically with
its row. Download requires `recordings.listen` plus call read scope, is audited, and is served with
`private, no-store`. The Android app never records cellular audio itself; it uploads a file the agent
selects through the system picker.

**Device tokens.** A push token is stored per user and organization and upserted on repeat registration.
It is never logged. `POST /devices/push-token/remove` deletes it, but **the app does not call that endpoint
on sign-out**, so a token survives logout until removed server-side or overwritten by a later login.
Push delivery requires a Firebase project, which does not exist in this build, so `PushService` reports
`skipped` and no request leaves the server.

Gaps in this slice:

- Recordings on local disk only: no encryption beyond the volume, no signed URL, no retention purge, and
  multi-replica hosting would break downloads unless storage is moved to S3/R2 first.
- Push delivery is unverified; a token can be registered but no notification has been delivered via FCM.
- The app never removes its push token on sign-out; a shared handset keeps the previous agent's token row
  (inert while push is unconfigured, but wrong the moment FCM is enabled).
- Call and recording deletion is agent-driven only; there is no admin erasure or retention job.
- `POST /calls/sync` has no per-agent budget beyond the 120/min IP throttle.
- The consent checkbox is not a substitute for call-recording notice under DPDP/telecom rules.

## 12. Known risks to carry into Phase 4

1. No CSP. Add one with a report-only period.
2. `COOKIE_SECURE` not forced in production; no `__Host-` prefixes.
3. In-memory throttling is single-replica only.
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
14. **No recording notice or retention policy.** Consented uploads are evidence of a click, not of lawful
    notice to the other party; recordings never expire automatically.
15. **Local-disk recordings** are unencrypted at the volume level and tied to one API replica.
16. **Push is not configured**, so the device-token path is storage-only until a Firebase project exists.
17. Call-log sync relies on the agent granting `READ_CALL_LOG`; if it is denied the app reports the gap but
    the CRM still receives manual wrap-ups. There is no in-app explanation flow for the permission beyond
    the system dialog.
