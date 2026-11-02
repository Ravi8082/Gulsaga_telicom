# Dependencies and licences

Last updated: 2026-11-02, when the SMTP transport added MIT-0 to the approved set.

## Ownership

The Vaani CRM work in this repository is proprietary to **Ravi Pal (https://github.com/Ravi8082), India**;
see [LICENSE](LICENSE). That ownership covers our code, schema, design and text. It does **not** cover the
dependencies below — nobody can relicense a third-party component, so each keeps its own licence and notice
and those notices must ship with any distribution of this software.

## The rule

Only permissive licences ship in Vaani CRM: **MIT, MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD,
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

**MIT-0** was added on 2026-11-02 while implementing SMTP (4A-9). `nodemailer` ships under MIT-0 in
every published version, and MIT-0 is MIT minus the attribution clause — strictly fewer obligations
than the MIT packages already approved. It is recorded here rather than hidden in an exception file;
revert this line and `MAIL_TRANSPORT=smtp` stops being deliverable.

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
`@aws-sdk/client-s3` `@aws-sdk/s3-request-presigner` (Apache-2.0), `@vaani/shared` (this repository).

The AWS SDK is the only object-storage dependency and is used solely for recordings: `Put`/`Get`/`Delete`
plus a presigned `GET`. It is Apache-2.0 and its transitive `@smithy/*` tree is Apache-2.0 as well, so it
needs no exception. The same client talks to Cloudflare R2 through `S3_ENDPOINT`. Nothing in the request
path uses it when `STORAGE_DRIVER=local`, which is the default.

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

## Android dependencies

`apps/android` is a separate Gradle build; `scripts/check-licenses.mjs` does not see it. The
`:app:checkLicenses` task walks the **release runtime** and **debug unit-test** classpaths, resolves each
POM's licence, and fails outside MIT / ISC / BSD-2 / BSD-3 / 0BSD / Apache-2.0 / OFL-1.1.

Runtime (all Apache-2.0 or MIT unless noted): AndroidX core/activity/lifecycle/navigation/Compose
(Apache-2.0), Material 3 and Material Icons (Apache-2.0), WorkManager (Apache-2.0),
`androidx.security:security-crypto` (Apache-2.0), OkHttp 4.12 (Apache-2.0), kotlinx.serialization and
coroutines (Apache-2.0), Firebase BOM / Firebase Messaging (**Android SDK License**, see below). Test-only:
JUnit 4.13.2 (**EPL-1.0**, not packaged into the APK) and kotlinx-coroutines-test (Apache-2.0).

Reviewed exceptions, printed by the gate on every run:

| Artifact                                       | Declared licence                            | Why it is accepted                                                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firebase / Google Play services, `Android-SDK` | Android Software Development Kit License    | Not an open-source licence, but it explicitly permits redistribution inside an Android app. Used only for optional FCM push; nothing Firebase-specific is required to build or run. |
| `com.google.guava:listenablefuture:1.0`        | POM omits licence; artifact is Apache-2.0   | Empty placeholder republished by Google, reached transitively through `androidx.concurrent`.                                                                                        |
| `org.hamcrest:hamcrest-core:1.3`               | POM omits licence; artifact is BSD-3-Clause | Test-only, reached through JUnit 4.                                                                                                                                                 |

EPL-1.0/EPL-2.0 are accepted **only** on unit-test classpaths. If a future dependency brings EPL onto the
runtime path the gate fails, which is the intended behaviour.

The Kotlin compiler, AGP, Gradle and the Android SDK are build tools, not redistributed code.

## `npm audit` triage

Current state on 2026-10-31: **29 findings — 4 low, 19 moderate, 4 high, 2 critical.** `npm audit fix`
produces no resolvable non-breaking changes, and `npm audit fix --force` was **not** run. Note that the
count rose from 15 during Phase 1 because npm began reporting the full `jest`/`babel-jest`/`glob`/`minimatch`
transitive tree; none of those are shipped runtime code.

| Package                                                                          | Severity           | Reachable in Phase 3?                                                                                                                                                                                                                               | Decision                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tinypool`, `vitest`, `@vitest/mocker`                                           | critical, moderate | No — test tooling only, never installed on a server                                                                                                                                                                                                 | Accept; upgrade to vitest 5 is a major with config/mock changes.                                                                                                                                                                                                     |
| `multer`, `@nestjs/platform-express`                                             | high               | **No.** Verified by grep: no `FileInterceptor`, `UploadedFile`, `multer` or `AnyFilesInterceptor` in `apps/api/src`. The recording endpoint reads a raw audio body and validates size/MIME itself, so the multer fileFilter DoS path is not reached | Accept. Re-check if any multipart upload is introduced.                                                                                                                                                                                                              |
| `zod`                                                                            | high               | Partially — it validates every request body. The advisory is memory exhaustion on _oversized constrained collections_                                                                                                                               | Accept with mitigation: every collection schema is bounded (`pipelineStages` max 8, `workingHours.days` max 7, `pagination.pageSize` max 100, call-sync entries bounded, strings carry max lengths). Migrate to zod 4 is a breaking change across every schema file. |
| `next`, `postcss`                                                                | moderate, high     | Build-time / framework. The postcss advisory concerns CSS stringify output, not user data                                                                                                                                                           | Accept. Next 16 is a major upgrade; schedule with the React upgrade.                                                                                                                                                                                                 |
| `jest`, `create-jest`, `@jest/*`, `glob`, `minimatch`, `babel-*`, `test-exclude` | low–moderate       | No — dev-only                                                                                                                                                                                                                                       | Accept. npm's suggested "fix" for several is a downgrade; not taken.                                                                                                                                                                                                 |

None of the acceptances above is a claim that the vulnerability is imaginary. Each records why it does not
affect the current attack surface. The zod and multer entries must be re-reviewed before any file-upload
surface (S3 recordings, CSV upload server-side) is added.

## Android licence tooling

The Android gate is implemented in [apps/android/app/build.gradle.kts](apps/android/app/build.gradle.kts)
and runs in the `android` CI job. It differs from the Node gate in one way worth knowing: it resolves POMs
from the Gradle cache, so an offline build checks only what is already resolved. A clean CI checkout
resolves everything first.

## Local Postgres version skew — read this before trusting a green test run

Local development and the CI job use `npm run db:up`, which starts **embedded-postgres
17.10.0-beta.17** (PostgreSQL 17). The deployment target and `docker-compose.yml` use
**postgres:16**. Every migration, RLS policy and test in this repository was therefore verified
on 17, not on 16.

The SQL used here (generated columns are avoided, `set_config(..., true)`, row-level security
policies, `format()`, SECURITY DEFINER with an explicit `search_path`) is common to both, so the
risk is low — but it is unverified. Phase 2 should run the same suites against a `postgres:16`
service container before anything is called production-ready.
