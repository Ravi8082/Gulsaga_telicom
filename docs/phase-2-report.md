# Phase 2 report — Vaani CRM

**Status: Phase 2 (leads, pipeline, CSV import, outbound webhooks) is complete and this is the gate.
Phase 3 has not been started.** Nothing in §"Not built" below is half-finished and quietly working; it is
absent or explicitly marked as a gap.

Verified on 2026-10-31 on the local machine (Windows, Node 24.18.0, embedded PostgreSQL 17.10). Pushed the
same day to the private GitHub repository, where all three CI jobs (`verify`, `images`, `audit`) are green.

```
npm run verify        exit 0   →  typecheck + 119 tests + build + licence gate
  typecheck           exit 0   →  all four workspaces
  npm test            exit 0   →  119 tests (47 shared / 25 db-RLS / 47 api)
  build               exit 0   →  shared + api dist + web (35 routes)
  license:check       exit 0   →  633 installed packages, approved exceptions only
```

The first attempt at this gate failed twice in the web build (`/404` `_document`, then `/icon.svg`
invariant) because a running `next dev` and then Next's incremental cache corrupted `.next`. The dev server
was stopped and the build made deterministic by clearing `.next` in a `prebuild` script; two consecutive
web builds then passed. See §5.

## 1. Phase 2 scope, item by item

| Required      | Delivered where                                                                                                                                                                                | Verified by                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Schema        | 3 migrations ([0009](../packages/db/migrations/0009_leads.sql), [0010](../packages/db/migrations/0010_leads_rls.sql), [0011](../packages/db/migrations/0011_import_batches.sql)), 7 new tables | `rls.spec.ts` against a migrated schema                         |
| RLS           | `ENABLE` + `FORCE` on all 7 new tables; 17 tenant tables in total                                                                                                                              | 11 Phase 2 RLS tests (25 db tests total)                        |
| Leads API     | create, list, search/filter/sort, counts, board, detail, update, stage move, assign, log activity, archive/restore                                                                             | `leads.spec.ts` (10 tests)                                      |
| Role scoping  | `own` / `team` / `all`, applied to every read and write path                                                                                                                                   | `leads.spec.ts` agent-scope case; API-level by design           |
| Pipeline      | Default pipeline with six stages created with each organization; board grouped by stage                                                                                                        | `leads.spec.ts` board case, browser walk                        |
| CSV import    | Browser parse → `POST /imports/preview` → `POST /imports/:id/commit`, per-org phone dedupe                                                                                                     | `imports-webhooks.spec.ts` (preview, commit, re-commit, dedupe) |
| Webhooks      | Create/list/delete endpoints, HMAC-SHA256 signing, https/SSRF gate, delivery log                                                                                                               | `imports-webhooks.spec.ts`, `webhook-signature.spec.ts`         |
| Web UI        | `/app/leads`, `/app/leads/[id]`, `/app/pipeline`, `/app/import`                                                                                                                                | browser walkthrough (narrow viewport; see §4)                   |
| Documentation | [architecture.md](architecture.md), [security.md](security.md), [runbook.md](runbook.md), this report                                                                                          | review                                                          |

## 2. Implemented **and** tested

### Leads (`apps/api/test/leads.spec.ts`, 10 tests)

- Create lands in the first default stage (`New`), status `open`, owner = creator, with a system timeline
  entry; duplicate phone in the workspace → `409`, non-Indian number → `422`.
- Search by name and the shared filter/sort query schema.
- Counts (open, won, overdue, unassigned) respect the caller's row scope.
- Logging a call requires an outcome; the lead's `last_outcome` and `next_follow_up_at` update and the
  timeline records the activity.
- Moving to a `won` stage syncs `status = won`; the board groups leads by stage.
- Archive is a status change (no delete); restore returns the lead to the stage-category status.
- A sales agent sees only their own leads, cannot fetch another agent's lead (`404`), is refused assignment
  (`403`) and cannot create a lead owned by someone else; a team lead sees leads owned by either agent on
  their team but not the other team's; the owner sees all three. A second workspace sees none of them.

### CSV import (`apps/api/test/imports-webhooks.spec.ts`)

- Preview separates one importable row, one in-file duplicate and one invalid phone; sample rows are
  returned without exposing the whole file.
- Commit imports the valid row, counts the invalid one as failed, creates the lead with
  `source = csv_import` and owner = importer, and a second commit of the same batch returns `409`.
- Re-previewing an existing phone reports "already exists" with `importable = 0`.
- An agent cannot import on behalf of someone else (`403`) but can import for themselves.
- Commit wraps each row in a `SAVEPOINT`; a failing row rolls back only itself, so the batch-level
  `failed` count is meaningful instead of aborting every later row.

### Webhooks (`imports-webhooks.spec.ts`, `webhook-signature.spec.ts`)

- Endpoints are hidden from sales agents (`403`).
- Create returns the signing secret exactly once; list never includes it; delete works only in the tenant.
- `http://`, IP-literal and `localhost` URLs are rejected with `422`.
- The signature is HMAC-SHA256 over the exact bytes; the URL gate accepts a public https URL.

### Database (`packages/db/test/rls.spec.ts`, 25 tests; 11 new)

- Every Phase 2 table fails closed with no org context (including INSERT denied by `WITH CHECK`).
- Cross-tenant SELECT/UPDATE/DELETE see or affect zero rows; writing a lead with another org id is
  rejected.
- Append-only grants: `lead_activities`, `webhook_deliveries` reject UPDATE/DELETE; `leads` rejects DELETE
  (archive is a status change).
- Phone dedupe is per organization: duplicate within one org → `23505`, the same phone in another org is
  allowed.

### Web screens

Built against the existing design system (`card-surface`, `field-label`, `btn-*`, `chip`, `State*` guards):
leads table with metrics, filters and pagination; lead detail with timeline, activity form, stage/priority/
owner editors, value and follow-up; pipeline board with per-card stage moves; import wizard with mapping,
preview issues and commit result. Sidebar entries for unbuilt modules are marked **Coming soon** rather than
linking to dead pages.

## 3. Implemented but **not** verified

Say these out loud before trusting them:

1. **No live webhook delivery.** Signing and URL validation are unit-tested; no test or browser pass sent a
   real request to an external receiver. There is no webhook UI, and no API to read
   `webhook_deliveries`. The dispatch path (fetch, timeout, failure counters) has been read and built but not
   observed end-to-end.
2. **Browser pass is narrow-width only.** All golden paths were walked in the in-app browser at roughly
   528 px: list/filters/counts, create lead, log a call with follow-up, move stage, assign owner, move on
   the board, preview → commit a 3-row CSV, re-preview duplicates (0 importable), search, imported-lead
   timeline, archive → restore. **No desktop-width or responsive check was made, and there are no
   screenshots or visual-regression tests.** The Phase 1 desktop caveat still stands.
3. **CI and Docker were exercised for the first time on 2026-10-31, after the push to GitHub.** The first
   runs found and fixed three fresh-clone defects: typecheck ran before `@vaani/shared` was built; the Linux
   sharp libvips packages report plain `LGPL-3.0-or-later`; and the web Dockerfile never built the shared
   package. The final run makes all three jobs green — `verify` (typecheck, 119 tests, format, build, licence
   gate), `images` (both Dockerfiles build) and `audit`. The images have still not been **started**, and
   `docker-compose.yml` has not been run anywhere.
4. **PostgreSQL version skew.** Local and CI run 17.10, deployment targets 16. Migrations 0009–0011 are plain
   DDL, but "green locally" is not proof on 16.
5. **The savepoint failure path has no failure-injection test.** The invalid-row case is counted during
   preview, not during commit, so the new per-row rollback is exercised by code review only. A row that fails
   at insert time will be counted `failed` and the batch will continue, but that has not been forced in a
   test.
6. **Bulk import is intentionally partial.** Each row commits or rolls back independently inside the batch
   transaction; there is no all-or-nothing mode and no idempotency key, so re-uploading the same file after
   a partial failure relies on phone dedupe rather than batch identity.

## 4. API surface added

15 endpoints under `/api/v1` (Phase 1 had 35; 50 total). "Lead view" means any of
`leads.view.own|team|all` via `@RequireAnyPermissions`.

| Method + path                | Guard                            | Throttle /60 s | Status |
| ---------------------------- | -------------------------------- | -------------: | -----: |
| `GET /pipelines`             | lead view                        |            120 |    200 |
| `GET /leads`                 | lead view, query schema          |            120 |    200 |
| `GET /leads/counts`          | lead view                        |            120 |    200 |
| `GET /leads/board`           | lead view, optional `pipelineId` |            120 |    200 |
| `GET /leads/:id`             | lead view, row-scoped            |            120 |    200 |
| `POST /leads`                | lead view                        |            120 |    201 |
| `PATCH /leads/:id`           | lead view, row-scoped            |            120 |    200 |
| `POST /leads/:id/stage`      | lead view, row-scoped            |            120 |    200 |
| `POST /leads/:id/assign`     | lead view + `leads.assign`       |            120 |    200 |
| `POST /leads/:id/activities` | lead view, row-scoped            |            120 |    200 |
| `POST /imports/preview`      | lead view                        |             20 |    200 |
| `POST /imports/:id/commit`   | lead view                        |             10 |    200 |
| `GET /webhooks`              | `integrations.manage`            |            120 |    200 |
| `POST /webhooks`             | `integrations.manage`            |            120 |    201 |
| `DELETE /webhooks/:id`       | `integrations.manage`            |            120 |    204 |

Writes on every route are CSRF-protected once a session exists; the `Origin` check applies regardless of
session. Read-only endpoints are marked `@Public` nowhere — they all require a session.

## 5. Defects found and fixed during this phase

1. **`next build` was not repeatable.** After one successful build, a second build in the same `.next`
   failed (`PageNotFoundError: /_document`, then `Invariant: no direct app page entry found for /icon.svg`).
   Root cause is Next 15.5's incremental cache over the `icon.svg` metadata route plus a concurrently
   running dev server. Fixed with a `prebuild` script that removes `.next`; two consecutive builds now pass.
   This was a real gate failure, not a flake to shrug off.
2. **The lead detail page initially flattened stages from every pipeline.** Fixed to use the default
   pipeline only, matching the board.
3. **`StageSelect` had an impossible conditional prop type** and could render an enabled empty select;
   it is now typed as a stage list and disabled with "Loading stages…" until data arrives.
4. **`runCommit` could reject outside React Query's error state**, producing an unhandled rejection from the
   click handler; wrapped so the mutation error renders instead.
5. **CSV commit's per-row error handling was wrong for PostgreSQL.** The code caught a statement error and
   continued, but Postgres marks the whole transaction aborted, so the next insert — and the final batch
   update — would fail and roll everything back. Each row now runs under a `SAVEPOINT` and rolls back to it
   on failure. Found by reading the path while writing this report, not by a failing test.
6. **Small UI corrections** found during the walkthrough: a mismatched singular/plural sentence, a missing
   `ReactNode` import, and a stale snapshot that briefly suggested navigation had failed when it had not.

## 6. Not built (Phase 3+ — stated so the gap is unmissable)

Call queue/dialler, tasks and reminders, WhatsApp and email conversations, reports/dashboards, lead export,
API keys, webhook management UI and delivery-log API, automated webhook retries/dead-letter, data
export/erasure and retention purge jobs, billing checkout, S3 uploads, AI scoring/QA, Android app,
Redis/BullMQ workers, real SMTP, 2FA/SSO, organization deletion, and Hindi copy for app screens.

Permissions still wider than the surface: `leads.export`, `qa.review`, `reports.view`, `api_keys.manage`,
`data.export`, `billing.manage` and `roles.manage` have no endpoint yet. `integrations.manage` currently
only covers webhooks (no UI).

## 7. Open items I recommend before Phase 3

1. ~~`git init` and push~~ — done 2026-10-31: private repo, `main`, CI green. Keep checking that `.env` and
   `var/` stay untracked.
2. Pin PostgreSQL to one version for local, CI and deployment.
3. Force `COOKIE_SECURE=true` in production and add a CSP (report-only first).
4. Move throttling and webhook delivery to Redis/BullMQ before more than one API replica; today delivery is
   best-effort in-process.
5. Add an egress allow-list for webhook receivers, then a real end-to-end delivery test and retry policy.
6. Purge old `lead_imports` preview rows and expire `webhook_deliveries` on a schedule; both hold PII.
7. Add a CSV failure-injection test that proves one row can fail without aborting the batch, and a
   team/own/all scope matrix test if the role matrix becomes editable.
8. Decide whether imported leads need a consent/source record beyond `source = csv_import` before real
   customer data is loaded.
9. Replace the plaintext webhook secret with a rotation flow (or accept delete-and-recreate explicitly).

---

**Stop here.** Phase 3 does not begin until you review and approve this report and the Phase 2 gate.
