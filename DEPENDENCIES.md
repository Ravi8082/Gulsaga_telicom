# Dependencies and licences

Last updated: 2026-10-30, during Phase 1 verification.

## The rule

Only permissive licences ship in Vaani CRM: **MIT, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD,
Apache-2.0, OFL-1.1**, plus anything the owner has excepted in
[`license-exceptions.json`](license-exceptions.json).

Enforced by `npm run license:check` (`scripts/check-licenses.mjs`), which walks every installed
package and exits non-zero on anything outside that set. It runs in CI as its own step
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), so a licence regression cannot be merged.

Two licence categories were added by explicit owner decision on 2026-10-30, not silently:

- **0BSD** — `tslib@2.8.1`, required by the NestJS decorator/emitter runtime. 0BSD is the
  zero-clause BSD licence, functionally public domain. Excluding it would mean excluding NestJS.
- **OFL-1.1** — the two self-hosted UI fonts. See "Fonts" below for the notice obligations we
  are actually meeting.

## A hole in the gate that was found and fixed

The first version of `scripts/check-licenses.mjs` walked `node_modules` one level deep and only
read a `package.json` sitting directly in each folder. npm nests scoped packages one level
further (`node_modules/@nestjs/common/package.json`), so **every scoped package was invisible to
the check**. It reported 454 packages when 633 were installed, and it passed while two font
packages were OFL-1.1 and two `@img/sharp` packages carried an LGPL clause.

Fixed by descending into `@scope` folders. The count went 454 → 633 and it immediately flagged
four real violations, which are resolved as described below. The gate now also matches an
exception on its licence expression as well as its package name, so one package family can hold
more than one expression.

If you are auditing this project, treat any licence report produced before this fix as unreliable.

## Current exceptions

| Package                | Licence                                                                                                               | devOnly | Expires    | Why                                                                                                                                                                                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- | ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `caniuse-lite`         | CC-BY-4.0                                                                                                             | yes     | 2027-04-30 | Browser-support dataset pulled in by browserslist during the Next.js build. Never served to users. Attribution below.                                                                                                                                                                     |
| `@img/sharp*` (prefix) | Apache-2.0 AND LGPL-3.0-or-later (the wasm build also AND MIT; Linux libvips binaries report plain LGPL-3.0-or-later) | yes     | 2027-04-30 | Optional native image codecs installed by Next.js. Verified by grep: no page in `apps/web/src` imports `next/image` or renders an `<img>`, so sharp is never loaded on a served request. **If image optimisation is introduced, this exception has to be re-reviewed before that ships.** |

The script rejects an exception that is not flagged `devOnly` or has no future expiry, so both
entries expire loudly rather than quietly becoming permanent.

## Fonts (OFL-1.1)

`@fontsource-variable/inter` and `@fontsource-variable/fraunces` are the design system's
typefaces. The SIL Open Font Licence 1.1 requires the licence and copyright notice to travel
with the font software, so both are kept in the repository:

- `licenses/Inter-OFL.txt` — "Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)"
- `licenses/Fraunces-OFL.txt` — "Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)"

Neither font's Reserved Font Name is being changed for resale and the fonts are not distributed
standalone; they are bundled into the web app's build output, which is the use OFL grants.

### Attribution for CC-BY-4.0

`caniuse-lite` is produced by the caniuse.js project (https://caniuse.com) and is used under
CC-BY-4.0. It is a build-time dataset only — no part of it is displayed to users.

## Direct dependencies

Runtime, API (`apps/api`): `@nestjs/common` `@nestjs/core` `@nestjs/jwt`
`@nestjs/platform-express` `@nestjs/throttler` (MIT), `@node-rs/argon2` (MIT), `helmet` (MIT),
`cookie-parser` (MIT), `pg` (MIT), `reflect-metadata` `rxjs` (Apache-2.0), `zod` (MIT),
`@vaani/shared` (this repository).

Runtime, web (`apps/web`): `next` `react` `react-dom` `clsx` `tailwind-merge`
`@tanstack/react-query` `@radix-ui/*` (MIT), `class-variance-authority` (Apache-2.0),
`lucide-react` (ISC), `@fontsource-variable/*` (OFL-1.1), `@vaani/shared`.

Shared (`packages/shared`): `zod` (MIT), `libphonenumber-js` (MIT).

Tooling (dev-only): `typescript` (Apache-2.0), `prettier` (MIT), `jest` + `ts-jest` +
`supertest` (MIT), `@nestjs/testing` (MIT), `vitest` (MIT), `embedded-postgres` (MIT),
`concurrently` (MIT), `tailwindcss` `postcss` `autoprefixer` (MIT), `tsx` (MIT), and the
`@types/*` packages (MIT).

`@node-rs/argon2` and `embedded-postgres` are the two dependencies that carry platform-specific
native binaries. A CI runner or deployment host must match the build architecture, or
`npm run db:up` and password hashing will fail at startup rather than at install time.

## `npm audit` triage

Current state: **15 findings — 7 low, 2 moderate, 4 high, 2 critical.** `npm audit fix` was run
and produced no resolvable changes; every remaining fix requires a major-version bump, and
`npm audit fix --force` was **not** run. Decisions:

| Package                                                  | Severity           | Reachable in Phase 1?                                                                                                                                                                                   | Decision                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tinypool`, `vitest`, `@vitest/mocker`                   | critical, moderate | No — test tooling only, never installed on a server                                                                                                                                                     | Accept for Phase 1. Upgrade to vitest 5 in Phase 2 (major; config and mock API changes).                                                                                                                                                                                                                                                     |
| `multer`, `@nestjs/platform-express`                     | high               | **No.** Verified by grep: no `FileInterceptor`, `UploadedFile`, `multer` or `AnyFilesInterceptor` anywhere in `apps/api/src`. There is no upload endpoint, so the fileFilter DoS path cannot be reached | Accept for Phase 1. This becomes a real obligation the moment CSV import (Phase 2) adds an upload route — fix it before then.                                                                                                                                                                                                                |
| `zod`                                                    | high               | Partially — it validates every request body. The advisory is memory exhaustion on _oversized constrained collections_                                                                                   | Accept for Phase 1 with a mitigation note: every collection schema in `packages/shared/src/schemas.ts` is bounded (`pipelineStages` max 8, `workingHours.days` max 7, `pagination.pageSize` max 100, strings carry max lengths). Migrate to zod 4 in Phase 2; it is a breaking change (`errorMap` → `error`) that touches every schema file. |
| `next`, `postcss`                                        | moderate, high     | Build-time / framework. The postcss advisory concerns CSS stringify output, not user data                                                                                                               | Accept for Phase 1. Next 16 is a major upgrade; schedule with the React upgrade.                                                                                                                                                                                                                                                             |
| `jest`, `create-jest`, `@jest/*`, `deepmerge`, `ts-jest` | low                | No — dev-only                                                                                                                                                                                           | Accept. npm's suggested "fix" is a downgrade to jest 25, which is worse.                                                                                                                                                                                                                                                                     |

None of the acceptances above are a claim that the vulnerability is imaginary. Each is recorded
with the specific reason it does not affect the Phase 1 attack surface, and the two that are
time-bombed for Phase 2 (multer, zod) are called out in the Phase 1 report as work that must be
done before the feature that makes them reachable.

## Local Postgres version skew — read this before trusting a green test run

Local development and the CI job use `npm run db:up`, which starts **embedded-postgres
17.10.0-beta.17** (PostgreSQL 17). The deployment target and `docker-compose.yml` use
**postgres:16**. Every migration, RLS policy and test in this repository was therefore verified
on 17, not on 16.

The SQL used here (generated columns are avoided, `set_config(..., true)`, row-level security
policies, `format()`, SECURITY DEFINER with an explicit `search_path`) is common to both, so the
risk is low — but it is unverified. Phase 2 should run the same suites against a `postgres:16`
service container before anything is called production-ready.
