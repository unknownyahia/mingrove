# Implementation status

Branch `main`, 23 December 2026 (V1.0 and V2.0 merged from pull request #1 on 22 December; `main` is the only branch, D-34). The design set is the specification: [MINGROVE_DETAILED_DESIGN.md](../../MINGROVE_DETAILED_DESIGN.md), [design/DECISIONS.md](../../design/DECISIONS.md) (every decision and implementation finding, each with why, why not and when to revisit), [design/api/openapi.yaml](../../design/api/openapi.yaml) and [design/schema/](../../design/schema/). Work packages follow D-29.

**How we work.** [PRINCIPLES.md](../../PRINCIPLES.md) (the owner's nine principles and where each lives), the [problem log](../problems/LOG.md) (every problem with its root cause and guard), the [changelog](../../CHANGELOG.md), the [scorecard](../metrics/scorecard.md) (measures and their history) and the [principles review](../review/principles-review-2026-12-23.md) of 23 December 2026.

**Purpose.** A personal project for the owner's portfolio. It began as a small Next.js and SQLite prototype; the public repository starts a fresh history on 23 December 2026, and the development history before it, with the prototype, is kept privately (D-40).

**Scope: no hosted deployment** (owner decision, 22 December 2026). Mingrove runs locally, with Docker Compose or on the host ([README](../../README.md#getting-started)); CI runs the README's Docker commands on every push and then signs in, resets a password by email and checks journal shipping on the running stack (`scripts/ci/local-stack.sh`). The production compose, Caddy, the PostgreSQL + WAL-G image and the operations runbooks stay in the repository as the reference design for a future deployment. CI still builds those images and starts them as production would (`scripts/ci/image-smoke.sh`), but nothing is provisioned.

## Work packages

| Package | Status | Evidence |
| --- | --- | --- |
| WP0 Baseline evidence | Done | Original `dev.db` hashed (`c61490b6…0bc0d03`) and left untouched; [threat model](../security/threat-model.md); [ASVS 5.0.0 matrix](../security/asvs-matrix.csv) of all 253 Level 1–2 requirements, generated and checked by `scripts/build-asvs-matrix.mjs` |
| WP1 Tooling and CI | Done | Node.js 24 LTS, strict TypeScript, ESLint with the browser/server boundary, Vitest, Playwright with axe; `compose.yaml` (PostgreSQL 17, SeaweedFS, Mailpit); `Dockerfile`; [CI workflow](../../.github/workflows/ci.yml), including document checks, measure budgets and the README stack on x86-64 and arm64 (D-35, D-38) |
| WP2 Platform core | Done | Validated configuration, redacting JSON logger, typed API wrapper with the contract error envelope, transaction helper (D-01), migrations |
| WP3 Authentication | Done | Argon2id and screening (D-08), sessions and challenges (D-05, D-06), TOTP (D-21), recovery codes (I-06), D-02 limits, lost-factor recovery (D-03), fresh authentication, password change and reset |
| WP4 Protected API | Done | All 82 contract operations, each response validated against the contract in the integration suite |
| WP5 Lists and queries | Done | Signed cursors, feeds, profiles, replies, people search, suggestions, followers and following |
| WP6 Media | Done | Upload pipeline, S3 adapter, staged and attached lifecycle, authorized delivery with ETag (D-16), cleanup |
| WP7 Privacy journal and worker | Done | Same-transaction journal, shipper with hash chain, verify, reconcile and restore scripts (D-10, D-11); worker with jobs and periodic tasks |
| WP8 Legacy import | Done | `scripts/migrate-legacy.ts` (D-24); rehearsed on a copy of the original database with matching counts |
| WP9 Design system and pages | Done | Every route of the section 7 table in the "Tidewater" design (I-15), light and dark themes, responsive shell; axe checks on every page in the e2e suite, and on every page layout in dark desktop, tablet and phone views |
| WP10 Account lifecycle | Done | Deactivation, deletion with grace and ordered purge (D-13), ZIP exports (D-14), retention sweep |
| WP11 Safety | Done | Blocks and mutes applied in every list, count and direct read; safety page |
| WP12 Moderation and administration | Done | Reports, queue, hide and restore, suspension and roles, audit, invitations, feature controls (D-22), account search (D-15), `admin:provision`; members are emailed what staff did and why (D-36); every report decision carries a reason (D-37) |
| WP13 Statistics | Done | Snapshot statistics (D-12) with the original formulas |
| WP14 Performance | Done locally | [Results](../performance/README.md): every p95 target met at 25 and 50 users, 0% errors; [query report](../performance/query-report.md). A run on the reference VM applies only to a deployment |
| WP15 Deployment and operations | Reference only (no hosting) | [Production compose](../../deploy/compose.production.yaml), Caddyfile, PostgreSQL with WAL-G, least-privilege roles (I-08), [runbooks](../operations/); the three images are built and smoke-tested in CI. Provisioning and drills apply only to a deployment |
| WP16 V1 release | Ready for review | README, TESTING, SECURITY, docs; the local Docker path tested in CI; human checks below |
| WP17 V2 foundation and editing | Done | V2 migrations, post editing with `expectedVersion`, bookmarks, activity events |
| WP18 V2 discovery | Done | Latest and image filters, people and post search |
| WP19 V2 notifications | Done | Notifications, preferences, inbox page, SSE with LISTEN and caps (D-23); measured p95 delivery 3.5 ms |
| WP20 V2 analytics and moderation | Done | Personal and staff trends (D-31, I-05), `IN_REVIEW`, queue filters |
| WP21 V2 performance and operations | Done locally | V2 endpoints are in the load mix and query report; the two-replica notification drill applies only to a multi-replica deployment |
| WP22 V2 release | Ready for review | As WP16 |

## Measures

Test counts, ASVS counts, open problems, page weight and load-test results are in the [scorecard](../metrics/scorecard.md), recorded at each milestone; CI prints the current values in every run's summary and fails when a [budget](../metrics/budgets.json) breaks. They are not copied here, because copies drift (problem P-023). The suites pass on Node.js 24.24.0 and 22.23.5.

## Steps that need a person

With no hosted deployment, these no longer apply: hosting and its budget, publishing images to a registry, the 17 Pending ASVS rows (all about the hosted environment: TLS, HSTS, secrets store, log shipping, egress), the restore and failure-injection drills, the two-replica drill, the load test on a reference VM and the restore sign-off. They come back only if the app is ever deployed for other people; [docs/operations/](../operations/) describes them.

What still needs a person:

1. **Usability session** with three to five people on the main journeys, with findings and fixes (PLAN section 11): the first evidence from people other than the owner, worth having before Mingrove is shown as a portfolio project.
2. **Independent review** of the release (ASVS matrix, threat model, evidence) and its sign-off; ASVS Level 2 is not claimed before it.

The three ASVS rows marked Fail (5.4.3 antivirus scanning of uploads; 12.3.1 and 12.3.3 TLS on internal hops, I-12) matter only for a deployment that takes files and traffic from other people; record a decision if that ever happens (P-029).

## Known limitations and open problems

Everything we know is missing or unproven, in one place. Open problems are in the [problem log](../problems/LOG.md) with their status.

1. **No hosted deployment** (D-33). The reference deployment's images are built and started in CI, but it has never served real traffic: the restore and failure drills, the two-replica notification drill, a load test on the reference VM and the 17 Pending ASVS rows apply only once it exists.
2. **ASVS Level 2 is not claimed.** Three requirements fail by design of the reference deployment and wait for an owner decision (P-029), and the independent review has not happened.
3. **The reference deployment's database image is x86-64 only.** Its WAL-G download is the x86-64 build, so a hosted arm64 server would need another asset. The README's Docker stack itself is proven on arm64 by CI since 23 December (P-026).
4. **No appeals.** Members are told what staff did and why (D-36) but cannot contest it (D-31). Reporters are not told what happened to their reports.
5. **No outside evidence yet.** There are no members, the usability session has not been run, and nobody independent has reviewed the code since the design review of 21 December. The pull request template's "strongest case against" is a weak substitute.
6. **Load tests ran in a development container** with a Node.js twin of the k6 script and Node.js 22, not on the reference VM (see [performance](../performance/README.md)).
7. **Some guards are process steps** that rely on a person: interface text that matches the data (P-020) and the architecture figure's layout review (P-022). The retry rule for end-to-end tests was one too, until its third failure (P-033). Sentences about who may create an account (P-036) and about hosting (P-039) have automated checks, but whether any other sentence matches the data is still a review question (P-037).
8. **Not offered:** changing one's email address (D-18) and languages other than English (D-31).
9. **The upgrade plan's checklists were not ticked** as the work finished; this page, the changelog and the problem log are the record.
