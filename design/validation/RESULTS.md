# Mingrove — Design validation results

**Validation date:** December 21, 2026 (revision 1); revision 2 results are in [section 6](#6-revision-2-addendum)  
**Purpose:** Verify current behavior and the feasibility of important technical choices before beginning implementation.  
**Procedure:** [Reproduction instructions](README.md)  
**Design references:** [Target system](../../MINGROVE_DETAILED_DESIGN.md); the prototype's as-built design and the baseline scripts are kept in the private development history (D-40)

## 1. Environments and scope

All mutating experiments used freshly created synthetic records and disposable databases, a scratch copy of the original source, or the `design/validation` Docker build context. The project application and its original SQLite data were observed separately using source inspection and read-only aggregate checks.

Both complete command blocks in the reproduction README were executed successfully again after documenting them. The original-version repeat used a new dependency install, SQLite migration, seed and production build, followed by all 16 HTTP and nine browser scenarios. The target repeat created a new Compose project with empty PostgreSQL and object storage volumes, reused the already verified Docker build layers, ran both migration sequences and all database/native/browser checks, and removed the project's containers, network and volumes. A final SHA-256 comparison of 44 original source, migration, seed, package and configuration files with the initial scratch copy found them identical. Final read-only SQLite integrity, FK and entity-count checks also matched the initial observation.

| Environment | Observed version/configuration |
| --- | --- |
| Host | macOS 27.2.1, Apple Silicon arm64. |
| Original stack | Node 22.14.0, npm 10.9.2, locked Next.js 15.5.15, Prisma 5.22.0, original React and package lock. |
| Target runtime | Linux arm64, Docker Engine 29.7.2, Compose 5.4.0, Debian Bookworm slim, Node 24.24.0, npm 11.21.3. |
| Target application | Next.js 16.5.3, React/React DOM 19.3.1, Prisma Client/CLI/adapter-pg 7.10.1, TypeScript 5.9.3, pg 8.23.1 and Zod 4.6.7. |
| Security and native libraries | `@node-rs/argon2` 2.2.2, `otplib` 13.6.0, Sharp 0.35.6 and AWS SDK S3 client 3.1194.0. |
| Storage services | PostgreSQL 17.11 and SeaweedFS 4.58 S3-compatible storage. |
| Browser | Locally installed Google Chrome in headless mode, controlled by Playwright Core 1.66.1. |

The pinned test image references and package lock are retained in the [Dockerfile](Dockerfile), [Compose file](compose.yaml) and [package lock](package-lock.json). These describe the combination that passed this experiment. Recheck security updates and compatibility at implementation and release time.

## 2. Original application baseline

### Read-only database observation

| Entity | Original SQLite database | Original seed in fresh scratch database |
| --- | ---: | ---: |
| Users | 10 | 10 |
| Posts | 30 | 30 |
| Comments | 45 | 45 |
| Likes | 97 | 98 |
| Follows | 24 | 23 |

The original database returned `ok` from the SQLite integrity check and zero foreign-key-check rows. Zero original passwords had an Argon2-formatted value. Counts describe two different snapshots. The fresh seed is used for repeatable feature characterization; the source database remains the private version to preserve for a later migration rehearsal.

### Build and runtime

| Check | Result |
| --- | --- |
| Fresh locked dependency installation | PASS |
| Prisma Client generation | PASS |
| Original Prisma migration to new SQLite file | PASS |
| Original seed | PASS |
| Original Next.js production build | PASS |
| Production server startup on loopback | PASS |

The production build completed successfully with the original lockfile and source in the isolated directory. The build prerendered the page shells and included all ten dynamic API handler routes. The Home route showed approximately 105 kB First Load JS in this build output. This resolves the earlier documented SWC/environment reproduction blocker. The number is a build artifact measurement; page runtime and load testing remain separate future measurements.

### Baseline HTTP scenarios

All **16** assertions/scenarios passed. The retained `baseline-api.cjs` (private development history, D-40) additionally uses per-run synthetic credentials and a disposable-copy guard, and was rerun successfully against the isolated build.

| ID | Observed behavior | Result |
| --- | --- | --- |
| B-API-01 | Production server starts. | PASS |
| B-API-02 | Two synthetic accounts can register. | PASS |
| B-API-03 | Correct login returns a user and no session cookie. | PASS — original authentication defect observed |
| B-API-04 | Wrong password returns 401. | PASS |
| B-API-05 | Post creation accepts a caller-supplied author ID. | PASS — original authorization defect observed |
| B-API-06 | Following another account adds its post to the following feed. | PASS |
| B-API-07 | Another account's post can be read through its profile query. | PASS |
| B-API-08 | Repeated like creates one association. | PASS |
| B-API-09 | Comment creation appears in post detail and count. | PASS |
| B-API-10 | Post author can delete a comment on that post. | PASS |
| B-API-11 | Unlike succeeds. | PASS |
| B-API-12 | Unfollowing removes the target's post from the following feed. | PASS |
| B-API-13 | Profile update persists bio and inline avatar data. | PASS |
| B-API-14 | Unauthenticated user read exposes email, omits password. | PASS — original privacy defect observed |
| B-API-15 | Submitted requester ID is compared for ownership; correct owner ID can delete post, which then returns 404. | PASS — original trust boundary observed |
| B-API-16 | Statistics match the changes to the disposable data. | PASS |

### Baseline browser scenarios

All **9** scenarios passed using `baseline-browser.cjs` (private development history, D-40) and the original production build at a desktop viewport of 1,440 × 1,000.

| ID | Observed interaction | Result |
| --- | --- | --- |
| B-UI-01 | Register through the existing form. | PASS |
| B-UI-02 | Log in and load the current-user view. | PASS |
| B-UI-03 | Publish and render a feed post. | PASS |
| B-UI-04 | Like and unlike the post. | PASS |
| B-UI-05 | Reply on the detail page and confirm comment deletion. | PASS |
| B-UI-06 | Edit the profile and observe saved bio. | PASS |
| B-UI-07 | Discover a seeded user, follow and unfollow. | PASS |
| B-UI-08 | Visit the database-backed statistics screen. | PASS |
| B-UI-09 | Log out and verify the browser identity key is cleared. | PASS |

The first browser attempt found a test selector mismatch because the Profile navigation link includes icon text. Correcting the selector to match the accessible link text allowed all nine scenarios to pass. The original application's source was untouched.

## 3. Target framework and database feasibility

### Build and migration outcomes

| ID | Check | Result |
| --- | --- | --- |
| T-BUILD-01 | Locked install on pinned Linux arm64 Node 24 Docker image. | PASS |
| T-BUILD-02 | Validate both reference Prisma schemas, generate V1 and incremental V2 SQL. | PASS |
| T-BUILD-03 | Generate Prisma 7 client, strict TypeScript typecheck and Next.js 16 production build. | PASS |
| T-DB-01 | Deploy V1 PostgreSQL migration with additional SQL constraints and triggers. | PASS |
| T-DB-02 | Deploy again with no pending V1 migrations. | PASS |
| T-DB-03 | Apply V2 additive migration and dependent constraint/index migration after V1 fixture checks. | PASS |
| T-DB-04 | Second V2 deploy reports no pending migrations. | PASS |
| T-DB-05 | Generate V2 client, preserve user count and representative posts, verify version defaults, full-text match, unread index and bookmark uniqueness. | PASS |
| T-UI-01 | Start Docker-built production page, click proof button, complete typed API, display four check results and load a generated 16 × 16 image in Chrome. | PASS |

Observed image manifest list digests were `sha256:99160aee08e398b296ea21735710e33f1dd2298856602bb00681a571b4abfd71` for the original successful proof build and `sha256:311c7572616ba6cf26acbd9bc123742b2a786a164b7208529a195f9a9f828c37` for the reproduction run. Exact output can vary with build inputs, provenance and platform.

The successful browser response included strict Zod request validation, native Argon2id hash/verification, a Prisma PostgreSQL create/read/update/delete path and native image conversion. The app uses the proposed generated Prisma ESM client and `@prisma/adapter-pg`.

### Representative database and concurrent operation checks

All **10** checks in [`scripts/verify-database.mjs`](scripts/verify-database.mjs) passed against real PostgreSQL in the disposable Compose project.

| ID | Scenario and observed invariant | Result |
| --- | --- | --- |
| T-CON-01 | Credential format and self-follow checks reject invalid rows. | PASS |
| T-CON-02 | A second identical like violates uniqueness. | PASS |
| T-CON-03 | Two transactions contend for the same member locks. In both follow/block orders the final state has the block and no prohibited follow. | PASS |
| T-CON-04 | A sensitive mutation waiting on a revoked session rechecks state and is denied. | PASS |
| T-CON-05 | Attachment database guard rejects assigning an avatar to a different owner. Correct-owner avatar attachment, detach and transition to cleanup succeed. The trigger also defines the purpose check for the future full test matrix. | PASS |
| T-CON-06 | Staged attachment finalization rechecks state after an account restriction. | PASS |
| T-CON-07 | Ten competing independent PostgreSQL connections contend for one final quota unit. Exactly one succeeds. | PASS |
| T-CON-08 | A one-time credential can be redeemed only once. | PASS |
| T-CON-09 | PostgreSQL notification becomes observable after commit and is withheld on rollback. | PASS |
| T-CON-10 | Independently stored logical ledger records confirmed revision and detects an unresolved intent. | PASS |

The test code demonstrates the locking and persistence mechanisms using direct SQL transactions. These are targeted feasibility checks for the specified service algorithms. The product-specific authorization paths, all interleavings, multi-instance behavior and recovery guarantees require their own implementation and tests.

### Security primitives, image processing and object storage

All **5** checks in [`scripts/verify-native.mjs`](scripts/verify-native.mjs) passed in Linux Docker.

| ID | Scenario | Result |
| --- | --- | --- |
| T-NATIVE-01 | Argon2id PHC-format hash, correct-password acceptance and wrong-password rejection. | PASS |
| T-NATIVE-02 | TOTP verification returns the accepted time step; passing that time step as already consumed rejects replay. | PASS |
| T-NATIVE-03 | AES-256-GCM encrypt/decrypt with additional authenticated data; decrypting with the wrong key fails. | PASS |
| T-NATIVE-04 | Sharp encodes a valid sample to WebP with expected dimensions and rejects malformed or excessive-pixel input. | PASS |
| T-NATIVE-05 | Private S3-compatible bucket object upload, correct size/checksum on retrieval and denied anonymous object access. | PASS |

## 4. Compatibility findings incorporated into the design

| Finding | Implementation implication |
| --- | --- |
| The earlier original-build environment failure did not recur with a fresh locked install and isolated source copy. | Preserve this reproducible baseline and use its behavior to guide regression tests. |
| Using the Argon2 native library's ambient `const enum` directly failed with TypeScript isolated-module compilation. | Use a named constant for the documented Argon2id algorithm value, verifying the PHC format and correct/incorrect password behavior. The corrected proof passed. |
| Prisma 7 generation/configuration differs from the original Prisma 5 API. | Use the generated ESM client, `prisma.config.ts` and PostgreSQL adapter. Validate generation, migration CLI and runtime against the pinned stack. |
| Database invariants need SQL beyond what Prisma's schema DSL expresses. | Manage the supplied CHECK constraints, triggers and partial/expression indexes in reviewed migration SQL and compare deployed invariants. |
| PostgreSQL use of a newly added enum value requires the enum addition to be committed before applying a partial index that references it. | Keep the main V2 and dependent V2 constraint/index migration separate. |
| Native modules work in the tested Debian Bookworm slim Node image with the required system dependencies. | Test the final non-root, production image on the chosen CPU architecture, including Argon2id, Sharp, database TLS and image processing. |
| Transactional row locks, guarded quota updates and commit-only signals work on the chosen PostgreSQL version. | Preserve lock order, recheck permissions and use durable notification rows as the source of truth in production workflows. |
| S3-compatible private object operations work with the tested local storage service and SDK. | Verify the production provider's credentials, private delivery, deletion/versioning, retry and cost behavior before exposing the service. |

## 5. Pending project and release verification

The detailed design incorporates these results as input to implementation. The completed proofs cover current behavior, technical compatibility, reference database migrations and representative mechanisms.

The following remain in the professional roadmap: the complete upgraded web application and service layer, actual legacy-data import and media-conversion rehearsal, comprehensive PostgreSQL/API/service/concurrency and responsive accessibility tests, dependency and ASVS verification, benchmark comparisons under the defined workload, separate durable production ledger/recovery tests, provider configuration, operational and cost controls, backup/restore/rollback drills, human usability sessions and independent verification of both release candidates. Full release readiness can be assessed after those implementation and verification milestones.

## 6. Revision 2 addendum

**Date:** 21 December 2026. **Scope:** the schemas, harness and reference code changed by [design revision 2](../DECISIONS.md).

Sections 1–5 above record revision 1 and remain valid for what they tested. Revision 2 was checked in a different, more restricted environment: a Linux x86_64 container (2 vCPU) without Docker, where the Prisma engine host (`binaries.prisma.sh`) was not reachable. The checks were therefore run directly against a local PostgreSQL server, as described below, and the Docker Compose flow of the README remains to be run on a machine with Docker.

| Environment | Version or configuration |
| --- | --- |
| Runtime | Node 22.23.5 (the image pins Node 24.24.0), the locked harness dependencies from `package-lock.json` |
| Database | PostgreSQL 16.15, UTF-8 with C.UTF-8 collation and ctype |
| Prisma | CLI and client 7.10.1. `validate` and `generate` ran with `PRISMA_SCHEMA_ENGINE_BINARY=/bin/false`; SQL was generated by `@prisma/schema-engine-wasm` 8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8, the WebAssembly build of the engine commit Prisma 7.10.1 pins, and applied with `psql -1` |

### Results

| Check | Result |
| --- | --- |
| Schema validation and client generation | `v1.prisma` and `v2.prisma` valid; both clients generated; `tsc --noEmit` strict passes; `next build` passes with the V1 client. |
| V1 migration | Generated SQL plus `v1.constraints.sql` applied in one transaction on an empty database: 29 tables, 6 triggers, 9 partial indexes, 47 CHECK constraints. |
| `verify-database.mjs` | `Design database checks passed: 19` with the final files, twice in a row on a fresh database. Intermediate versions of the same checks also passed five repeated runs on one database, which exercises the timing-dependent checks. |
| `verify-native.mjs` | Argon2id, TOTP current-step verification with previous-step and same-step replay rejection, AES-256-GCM and Sharp checks passed. The S3 check was not run (no S3 service). |
| V2 migration | Applying the V2 SQL and its constraints in one transaction failed with `unsafe use of new value "IN_REVIEW" of enum type "ReportState"`, as expected; the two-transaction apply succeeded. The V2 checks of `verify-v2.mjs` (user count preserved, edit defaults, full-text query, unread index, bookmark uniqueness, identity-free notification dedupe keys, no ActivityEvent key) passed; its `migrate deploy` steps were replaced by the psql apply. V2 client generated; `tsc` passes. |
| Statistics cost (D-12) | The single statistics statement on the standard dataset (1,000 users, 20,000 posts, 100,000 comments, 200,000 likes, 20,000 follows), 25 runs after 3 warm-ups: p50 762.6 ms, p95 803.1 ms, maximum 821.2 ms. |
| API contract | `openapi.yaml`: 82 operations on 64 paths (69 V1, 13 V2); Redocly CLI 2.97.0 `lint` with `design/api/redocly.yaml`: valid, no warnings. |
| Formats | `validate-examples.mjs` with Ajv 8 (JSON Schema 2020-12): the example export manifest and five data files, two chained journal segments produced by the reference code, and three negative cases (member text in a journal payload, a wrong block scope, an unknown export file) behave as expected. |

The 19 database checks:

1. Credential format and self-follow constraints.
2. Duplicate like constraint.
3. Block and follow serialized at READ COMMITTED in both commit orders (D-01).
4. Negative control: the same protocol at REPEATABLE READ lets a follow survive a committed block in both orders.
5. Two members' likes on one author's post proceed concurrently; a suspension of the author waits for both and binds a later like.
6. A lock timeout (`55P03`) is retried to success; a constraint error is not retried.
7. Session revocation wins over a stale sensitive operation.
8. A rotated session with an earlier authentication time and an application-timed session are accepted; inconsistent timestamps are rejected (D-06).
9. Attachment guard; avatar replacement and removal release the old asset (D-13).
10. Post deletion releases its image; a purge that skips the avatar step is rejected; the ordered purge releases every asset; no orphan remains.
11. An account restriction prevents staged attachment finalization.
12. Ten competing connections admit exactly one final quota unit.
13. One-time token redemption; a `RECOVER_FACTOR` token requires `notBefore`, waits for it and is cancelled by a full sign-in (D-03).
14. Twelve concurrent wrong codes record exactly five failures; a sixth is refused (D-02).
15. A notification signal is delivered after commit and withheld on rollback.
16. A journal entry exists exactly when its change commits; one scope's entries follow commit order (D-10).
17. The shipper builds hash-chained segments and retries a failed upload with identical bytes; a tampered segment breaks verification.
18. Restore emulation (template copy of the database at the backup point, then later changes): reconciliation re-applies a block and removes the follows, a post deletion, a staff hide, a suspension, an account purge (with media released), a username, display-name and bio reset, and a credential reset with MFA revoked; it revokes every session, advances the journal sequence past every imported value, and a second run imports nothing.
19. The statistics statement equals the original JavaScript word metric on input with punctuation, digits, underscores, accented letters, tabs and newlines; hidden posts and suspended members' posts are excluded; the snapshot table holds one row (D-12).

### Not run in revision 2

- The Docker Compose flow of the README (image build with the engine step of D-09, `migrate deploy` twice, the S3 check, the browser check against the proof app). It needs Docker and access to the Prisma engine host.
- The baseline harness (now 20 API and 12 browser checks). It needs the Prisma 5 engine host to install the original application. The four new API checks and three new browser checks were written against the original source and syntax-checked, but not executed.
