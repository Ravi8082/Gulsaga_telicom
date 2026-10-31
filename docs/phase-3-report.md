# Phase 3 report — Vaani CRM

**Status: Phase 3 (agent calling, call-log sync, consented recording sync, My Day, Team and Operations)
is complete and this is the gate. Phase 4 (AI call processing) has not been started.** The Phase 3 gate
in your brief is not a code gate: **at least 10 real agents must use the core calling workflow daily for
two weeks** before expensive AI work begins. That usage has not happened; this report covers what is
built and what was actually verified.

Verified on 2026-10-31 on the local machine (Windows, Node 24.18.0, JDK 17, embedded PostgreSQL 17.10,
Android emulator at 1080×2400). The Phase 3 tree is **not committed or pushed**; the private repository
still ends at Phase 2.

```
npm run verify        exit 0   →  typecheck + 135 tests + build + licence gate
  typecheck           exit 0   →  all four workspaces
  npm test            exit 0   →  135 tests (47 shared / 33 db-RLS / 55 api)
  build               exit 0   →  shared + api dist + web (36 routes)
  license:check       exit 0   →  633 installed packages, approved exceptions only

apps/android (Gradle 8.13)
  :app:testDebugUnitTest   exit 0   →  26 unit tests
  :app:assembleDebug       exit 0   →  debug APK built
  :app:checkLicenses       exit 0   →  165 modules, 3 documented exceptions
```

Everything below was exercised against a running API and database; the Android walkthrough used an
emulator with a seeded workspace, not a physical handset or SIM.

## 1. Phase 3 scope, item by item

| Required                                   | Delivered where                                                                                                          | Verified by                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Assigned lead list on the phone            | My Day queue in `apps/android` (`MyDayScreen.kt`), backed by `GET /dashboards/my-day`                                    | Emulator walkthrough; API test                                         |
| One-tap calling through the agent SIM      | `ACTION_DIAL` intent from the My Day card plus an in-app active-call card                                                | Emulator walkthrough (dialer opens with the lead's E.164 number)       |
| Post-call outcome form                     | Wrap-up sheet: outcome, disposition, notes, next follow-up                                                               | Emulator walkthrough; `calls.spec.ts` idempotency and scope cases      |
| Call-log sync under permissions            | `CallLogScanner` + `POST /calls/sync`; numbers re-matched server-side against the caller's own leads                     | Emulator walkthrough (3 matched, 3 unrelated discarded); API test      |
| Offline queue with WorkManager             | `PendingWrapUpStore` (JSON file) + `CallLogSyncWorker` (periodic 6 h and one-time), stable `clientCallId`                | Android unit tests; emulator offline walkthrough                       |
| Retry and sync status                      | `SyncStatusStore`, "N wrap-ups waiting" on My Day, Sync now, automatic flush after a successful My Day load              | Emulator walkthrough                                                   |
| FCM notifications                          | Token registration endpoint, device table, notification service, guarded Firebase integration                            | API test for the token endpoint; **push delivery not verified** (§3)   |
| Notes, reminders, next actions             | Wrap-up notes and follow-up date land on the lead timeline and clear the stale follow-up                                 | API test; emulator walkthrough                                         |
| Secure auth and session expiration         | Mobile bearer tokens (`/auth/mobile/login`, refresh, logout), encrypted token store, 401 → sign-out, rotation on refresh | `calls.spec.ts`; emulator force-stop/reinstall walkthrough             |
| Store only calls tied to known leads       | Sync discards unmatched numbers without writing, logging or auditing them                                                | `calls.spec.ts` + RLS suite; emulator walkthrough with unrelated calls |
| Recording only when legitimately available | User-picked `audio/*` file (≤ 25 MB) with explicit consent header; no attempt to record cellular audio                   | `calls.spec.ts`; earlier emulator upload walkthrough                   |
| Recording file storage primitive           | `calls`, `call_recordings`, `device_push_tokens`, RLS and grants                                                         | `rls.spec.ts` (8 new tests)                                            |
| Team and Operations dashboards             | Web `/app/team`, `/app/operations`; Android Team and Operations screens                                                  | API access tests; Android walkthrough; web build                       |

## 2. Implemented **and** tested

### Calls, sync, recordings, devices, dashboards (`apps/api/test/calls.spec.ts`, 8 tests)

- **Mobile auth.** `POST /auth/mobile/login` returns a bearer access token and a rotating refresh token;
  refresh issues a new pair; logout revokes. Bearer requests bypass CSRF but a bad token is still `401`.
- **Wrap-up idempotency and scope.** The same `clientCallId` posted twice creates one call and one
  timeline entry. An agent cannot wrap up a lead they cannot see (`404`) and cannot read another agent's
  call; the same call is visible to a team lead with `calls.view.team`.
- **Privacy on sync.** A mixed batch (known lead, other lead, personal number, duplicate) is counted as
  `matched` / `discarded` / `duplicates`; only rows joined to the caller's own non-archived leads are
  inserted. Discarded entries produce no call row, no activity, no audit metadata — the audit line holds
  counts only. A retried entry is reported `duplicate`, not inserted twice.
- **Recording.** Upload is refused without `x-recording-consent: confirmed` (`422`), with an empty body,
  over 25 MB (`413`) or with a non-audio MIME type. With consent the file is stored, the call's
  `recording_status` becomes `available`, download returns the bytes with `private, no-store`, and delete
  removes both the row and the file. Downloading is audited.
- **Push tokens.** Registering the same token twice upserts; removal deletes only the caller's token.
- **Dashboards.** My Day is available to an agent for their own queue. Team requires `reports.view` or
  `calls.view.team`; an agent gets `403`. Operations requires both `reports.view` and `calls.view.all`;
  an agent and a team lead get `403`.
- **List filters.** `leadId`, `agentUserId`, `outcome`, `from`/`to`, sort and pagination return the
  expected rows and a truthful `total`; another agent's row is not in scope.

### Database (`packages/db/test/rls.spec.ts`, 33 tests; 8 new)

- All three Phase 3 tables return zero rows with no org context, and INSERT is denied by `WITH CHECK`.
- Org B sees none of org A's calls, recordings or tokens, and vice versa.
- Cross-tenant UPDATE/DELETE affect zero rows while a same-org UPDATE succeeds.
- A call pointing at another organization's lead is rejected by the composite tenant foreign key.
- A retried `client_call_id` is unique per agent.
- Grants: `calls` rejects DELETE (retention/erasure is a later phase); `call_recordings` allows
  replacement and deletion.

### Android (`apps/android/app/src/test`, 26 tests)

- `CallLogMappingTest` (7): Android call-log types map to CRM direction/outcome, durations clamp to the
  0–24 h column bound, numbers normalise to E.164, and unknown/missing numbers are skipped.
- `PendingWrapUpStoreTest` (5): entries survive a reload, keep insertion order, remove exactly one entry,
  count correctly, and remain parseable after a corrupt line is dropped.
- `TimeTest` (8): IST day boundaries, "today/tomorrow" labels and relative talk-time formatting.
- `ApiPayloadTest` (4): the create-call JSON always sends `nextFollowUpAt` explicitly as `null` when the
  agent chose no follow-up, and omits unset optional fields instead of sending empty strings.
- `FormattingTest` (2): Indian lakh/crore grouping (`₹1,25,45,000`, `₹72,00,000`, `₹50,000`, `₹1`) and
  `1 call` / `12 calls`.

### Licence gate for the Android build

`checkLicenses` walks the release runtime and debug-unit-test classpaths and fails outside the approved
set. Three exceptions are printed on every run and documented in `apps/android/app/build.gradle.kts`:

- `Android-SDK` — the licence Firebase / Google Play services declare. It permits redistribution inside an
  app but is not open source; it is accepted only because push is optional.
- `com.google.guava:listenablefuture:1.0` — Apache-2.0 in the artifact, POM declares none.
- `org.hamcrest:hamcrest-core:1.3` — BSD-3-Clause, test-only, POM declares none.

EPL-1.0 is accepted **only** for unit-test classpaths (JUnit 4 pulls it in); it is not on the app path.

### Licence and ownership pass (2026-10-31)

The work is attributed to the owner everywhere it is ours to attribute:

- [LICENSE](../LICENSE) — proprietary, all rights reserved, **Copyright (c) 2026 Ravi Pal
  (https://github.com/Ravi8082), India**, with the third-party carve-out, a contribution-assignment
  clause and a no-warranty section.
- 234 source, SQL, Kotlin and XML files re-headed from "Vaani CRM" to
  `Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.` while keeping
  `SPDX-License-Identifier: UNLICENSED`; `scripts/add-headers.mjs` now stamps the new holder on future
  files, and it added headers to 4 Phase 3 files that were missing one.
- Package metadata: root and all four workspace manifests now carry `license: UNLICENSED`,
  `author: Ravi Pal (https://github.com/Ravi8082), India` and the GitHub repository URL.
- Site footer shows `© <year> Ravi Pal · Vaani CRM`.
- [DEPENDENCIES.md](../DEPENDENCIES.md) gained an "Ownership" section; [README.md](../README.md) has a
  "Licence and ownership" section.

What this does **not** do, and cannot do: the open-source dependencies stay under their own licences. MIT,
ISC, BSD, Apache-2.0, 0BSD and the two OFL-1.1 fonts keep their notices and must ship with them;
`caniuse-lite` (CC-BY-4.0) needs attribution; Firebase and Google Play services components remain under
the Android SDK License. Nothing in the repo was copied from TeleCRM or any other CRM — the code, schema,
copy and visual design were written for this project, and the licence gate plus the CI audit step keep the
third-party boundary honest. If you want this assigned to a company instead of to you personally, that
needs a new LICENSE drafted with a lawyer, not an edit of this file.

## 3. Implemented but **not** verified

Say these out loud before trusting them:

1. **No physical device, no SIM, no real cellular call.** Every Android flow was walked on an emulator:
   session persistence, dial intent, wrap-up, recording upload, call-log sync, offline queue and flush.
   India-specific behaviour (dual-SIM chooser, carrier call-log quirks, OEM battery killers stopping
   WorkManager, Android 14 foreground restrictions) is untested.
2. **Push delivery is not configured.** The API can store a token and the app can register one, but no
   Firebase project exists. `FCM_PROJECT_ID` / `FCM_CLIENT_EMAIL` / `FCM_PRIVATE_KEY` are blank, so the
   push path is skipped and the app says "Push delivery is not configured in this build". No notification
   was ever delivered through FCM. Local reminder notifications work.
3. **No recording capture.** The app cannot record cellular audio and does not try. Upload accepts only a
   file the agent picks through the system file chooser, with a consent confirmation. Whether an OEM
   recorder produces a usable file on a real handset is unverified.
4. **Recordings are on local disk.** `StorageService` writes under `RECORDING_DIR=var/recordings`; there is
   no S3/R2 backend, no encryption at rest beyond the disk, and no retention job. Multi-replica deployment
   would serve recordings from only the replica that received the upload.
5. **Web dashboards have no dedicated browser walkthrough recorded in this phase.** `/app` (My Day),
   `/app/team` and `/app/operations` compile into the 36-route build, reuse the Phase 1/2 design system,
   and their APIs are tested for access and content, but I did not repeat the Phase 2-style click-through
   at desktop width for them. **No desktop-width or visual-regression check was made.**
6. **The new Android CI job has not run on GitHub.** It was added to `.github/workflows/ci.yml`
   (assemble, unit tests, licence gate, APK artifact) but, because this phase was not pushed, it has only
   been run locally.
7. **PostgreSQL version skew.** Local and CI run 17.10, deployment targets 16. Migrations 0012–0013 are
   plain DDL; "green locally" is not proof on 16.
8. **Call-log sync is best-effort, not a background guarantee.** The 6-hour WorkManager job only runs when
   Android schedules it; the app also syncs on My Day load/refresh and on Sync now. There is no push-triggered
   sync and no server-visible "last synced at" beyond the audit row.
9. **Sync accounting has a silent bucket.** Entries whose phone cannot be normalised, whose start time is
   in the future, or that are older than 90 days are dropped before counting; they appear as neither
   `discarded` nor `failed`. `received` can therefore exceed matched + discarded + duplicates + failed.
   The app shows the server's numbers as-is. This should become an explicit `invalid` count in Phase 4.
10. **Wrap-ups cannot be corrected in the app.** `PATCH /calls/:id` exists and is tested, but the Android
    UI has no edit screen; correcting an outcome or note requires the API today.
11. **Signing out does not unregister the push token.** The endpoint exists and is tested, but the app
    never calls it; a shared handset keeps the previous agent's token row. Harmless while push is
    unconfigured, wrong as soon as FCM is enabled.

## 4. API surface added

16 endpoints under `/api/v1` (Phase 2 had 50; 66 total). Permissions added: `calls.log`,
`calls.view.own`, `calls.view.team`, `calls.view.all`, `recordings.upload`, `recordings.listen`. Owner, admin and manager
receive all six; team lead receives all except `calls.view.all`; agent receives `calls.log`,
`calls.view.own`, `recordings.upload`, `recordings.listen`; `qa_reviewer` has no call or recording
permission in Phase 3.

| Method + path                     | Guard                                        | Throttle /60 s | Status |
| --------------------------------- | -------------------------------------------- | -------------: | -----: |
| `POST /auth/mobile/login`         | public, login schema                         |              8 |    200 |
| `POST /auth/mobile/refresh`       | public, refresh token                        |             60 |    200 |
| `POST /auth/mobile/logout`        | session or bearer, optional refresh token    |            120 |    204 |
| `GET /calls`                      | any `calls.view.*`, filters + pagination     |            120 |    200 |
| `GET /calls/:id`                  | any `calls.view.*`, row-scoped               |            120 |    200 |
| `POST /calls`                     | `calls.log`, caller-owned visible lead       |            120 |    201 |
| `PATCH /calls/:id`                | `calls.log`, own call only                   |            120 |    200 |
| `POST /calls/sync`                | `calls.log`, server-side lead re-match       |            120 |    200 |
| `PUT /calls/:id/recording`        | `recordings.upload`, consent header, ≤ 25 MB |            120 |    200 |
| `GET /calls/:id/recording`        | `recordings.listen`, row-scoped, audited     |            120 |    200 |
| `DELETE /calls/:id/recording`     | `recordings.upload`, own call only           |            120 |    204 |
| `GET /dashboards/my-day`          | `org.view`                                   |            120 |    200 |
| `GET /dashboards/team`            | `reports.view` **or** `calls.view.team`      |            120 |    200 |
| `GET /dashboards/operations`      | `reports.view` **and** `calls.view.all`      |            120 |    200 |
| `POST /devices/push-token`        | `org.view`                                   |            120 |    200 |
| `POST /devices/push-token/remove` | `org.view`                                   |            120 |    204 |

All Phase 3 business routes use the global 120/min default. Bearer requests skip CSRF; cookie requests
still require it. Login and refresh are the only public routes here; every other route requires a session
or a valid bearer token.

## 5. Defects found and fixed during this phase

1. **Rupee amounts rendered in Western grouping.** `NumberFormat(Locale.forLanguageTag("en-IN"))` and
   `DecimalFormat("#,##,##0")` both produced `₹1,25,45,000` as `₹12,545,000` because the JVM's COMPAT
   provider and Java's one-grouping-size model do not implement lakh/crore. Replaced with explicit digit
   grouping in `Labels.kt`, used by lead detail, Team and Operations.
2. **A notes-only wrap-up lost its note in the lead timeline.** The activity summary was built from the
   outcome label before the disposition/notes fallback, so an agent who wrote only a note saw nothing in
   the timeline. Summaries now use `disposition → notes → outcome` in one helper, and the API test asserts
   a note-only call appears verbatim.
3. **A wrap-up without a follow-up left a stale `next_follow_up_at` on the lead.** The Android JSON
   encoder omitted null fields, so the server could not distinguish "no change" from "clear it". The
   payload now always sends `nextFollowUpAt` (explicit `null` when cleared), and the server only updates
   the column when the key is present. Covered by `ApiPayloadTest` and an API test.
4. **"1 calls" on the My Day metrics.** Added `callsLabel`; singular/plural is now correct on Android Team
   and Operations and in the queue metrics.
5. **Offline copy promised automatic sending that did not happen.** The UI said queued wrap-ups would
   send when the connection returned, but flush only ran on Sync now or the 6-hour worker. A successful
   My Day load now flushes the queue first and reloads the dashboard, so reconnecting and opening the app
   is enough. Verified by reinstall: the pending badge cleared and the server timeline gained the note.
6. **A merged Kotlin import line** (`Lifecycleimport`) blocked compilation after an edit; split back into
   two imports.

## 6. Not built (Phase 4+ — stated so the gap is unmissable)

AI transcription, call scoring, QA review queues, coaching, WhatsApp and email conversations, tasks and
reminders as first-class records, lead export, API keys, webhook management UI and delivery-log API,
webhook retries, S3/R2 storage, billing checkout, real SMTP, 2FA/SSO, organization deletion, retention
and erasure jobs, data export, Hindi app copy, push delivery configuration, and any kind of automated
dialler. `dialer` remains a human-initiated `ACTION_DIAL` intent.

Permissions still wider than the surface: `leads.export`, `qa.review`, `api_keys.manage`, `data.export`,
`billing.manage` and `roles.manage` have no endpoint. `reports.view` currently gates the two dashboards
only.

## 7. Open items before Phase 4

1. **Run the two-week, 10-agent pilot.** This is your gate, not a code change. Until agents use My Day,
   dial, wrap up and sync call logs daily, AI work would be built on assumptions.
2. **Install on real handsets** with real SIMs, including at least one dual-SIM device and one aggressive
   OEM (Xiaomi/Oppo/Vivo) to see whether WorkManager survives battery optimisation.
3. Configure Firebase, add `google-services.json`, enable the Google Services plugin, and verify one
   delivered push before promising notifications.
4. Move recordings from local disk to S3/R2 with encryption, signed access and a retention policy.
5. Decide the recording-consent wording with your legal advisor; the current UI is a technical gate, not
   legal advice, and the DPDP position for call recordings is stricter than for call metadata.
6. Pin PostgreSQL to one version for local, CI and deployment; then run the same migrations on 16.
7. Push this branch so the new Android CI job runs in GitHub Actions, then confirm the APK artifact.
8. Add a Play Store / internal-distribution path (signing keys, versionCode policy) before agents install.
9. Add a browser walkthrough and desktop-width check for `/app`, `/app/team` and `/app/operations`.

---

**Stop here.** Phase 4 does not begin until you review this report, complete the 10-agent/two-week pilot
gate, and approve the next phase.
