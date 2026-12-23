# Testing Mingrove

Every suite runs in CI on each push and pull request (`.github/workflows/ci.yml`). Locally you need Node.js 24 LTS and, for the database suites, PostgreSQL 16 or 17 with a role that can create databases.

## Suites

| Suite | Command | What it covers |
| --- | --- | --- |
| Lint and types | `npm run lint`, `npm run typecheck` | ESLint with the Next.js rules, the browser-to-server import boundary and no inline styles; TypeScript strict |
| Contract | `npm run contract -- --check` | The generated operation table matches `design/api/openapi.yaml` |
| Unit | `npm run test:unit` | Validation, text rules, cursors, cryptography, client IP, TOTP and recovery codes, password screening, journal segments against their schema, contract wiring, email links, routing, logging, cookies and source scans (`tests/unit/`) |
| Integration | `TEST_DATABASE_ADMIN_URL=postgresql://user:pass@localhost:5432/postgres npm run test:integration` | The API end to end against PostgreSQL: authentication, sessions, social features, media, lifecycle and exports, privacy journal and restore, moderation and administration, V2 features, legacy import, retention, transactions (`tests/integration/`). Every response is validated against the OpenAPI contract. Each file gets its own clone of a migrated template database. |
| End-to-end | `npm run build`, then `TEST_DATABASE_ADMIN_URL=... npm run test:e2e` | Playwright against the production build and a fresh seeded database: sign-in and authenticator enrollment, code reuse, posting and replies, profiles and blocking, deactivation, staff review, invitations and audit, live notifications, mobile layout, security headers, an axe accessibility check on every page, every page layout again in dark desktop, tablet and phone views (`tests/e2e/views.spec.ts`), and every page reachable by following links from the home page (`tests/e2e/reachability.spec.ts`). `tests/e2e/walkthrough.spec.ts` records the README's walkthrough instead of testing; it runs only through `npm run walkthrough`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an installed Chrome. |
| Security matrix | `npm run asvs:matrix -- --check` | Every OWASP ASVS 5.0 Level 1 and 2 requirement is assessed and every cited test and file exists |
| Documents | `npm run docs:check` | Facts written in several places agree with the code: decision ID ranges and references, workflow branches, the architecture figure's counts and intervals, no retired colours, every relative link resolves; the decision record, problem log and changelog keep their required fields (CI `verify` job) |
| Measures | `npm run metrics -- --check` after `npm run build` | Test counts, ASVS counts, open problems, runtime dependencies and first-load JavaScript per page against [docs/metrics/budgets.json](docs/metrics/budgets.json), and every recorded load-test p95 against its target (CI `e2e` job; the table goes to the run summary) |
| Performance | `k6 run tests/performance/mix.js` or `node tests/performance/run.mjs` | The D-26 load mix against the benchmark dataset; see [docs/performance/README.md](docs/performance/README.md) |
| Migrations and roles | CI `integration` job | The Prisma CLI and the SQL path build the same schema on an empty database; migrations apply as `mingrove_migrate`, and `mingrove_app` can seed but not change the schema |
| Local Docker stack | CI `image` job (x86-64) and `arm64` job (the architecture of an Apple-silicon Mac); `scripts/ci/local-stack.sh` on a clean checkout with Docker | Runs the README's "With Docker" commands exactly as written, then signs in a seeded member, requests a password reset, follows the link from the email in Mailpit, checks that the worker shipped the privacy journal to SeaweedFS and that the app's S3 adapter writes, reads and deletes a media object there, and that nothing logged an error |
| Release images | CI `image` job; `scripts/ci/image-smoke.sh <runtime> <migrate> <postgres>` with Docker | Builds the runtime, migration and database images, then runs them as production does (read-only root, tmpfs, no capabilities, non-root): the database initialises with its roles, migrations apply and a rerun is a no-op, the web container is ready and serves a page with its security headers, the worker heartbeats. Also a CycloneDX SBOM of the dependencies and the image, `npm audit` and Trivy (critical findings block), and a gitleaks scan of the whole history (`.gitleaksignore` lists the reviewed false positives) |

`npm run check` runs lint, types, the contract check, the unit tests and the document check in one go.

## Writing tests that stay true

- **Every fixed problem gets a guard.** A test or check that fails if the mistake returns, named in the problem's entry in [docs/problems/LOG.md](docs/problems/LOG.md) (PRINCIPLES.md).
- **End-to-end tests must survive their own retry.** CI retries a failed test once, against the same seeded accounts. Start from whatever state a failed attempt left: sign in with `signIn`, which follows what the server asks for (enrollment or a code), and accept either state of anything the test changes, as the lifecycle tests do. The mistake came back three times (P-007, P-011, P-033) while this was only a written rule; `auth.spec.ts` now tests the retry path itself. The enrollment test in `auth.spec.ts` is the only deliberate exception.
- **Reproduce a race before fixing it.** Make it deterministic first (route interception, as in the deactivation test of P-010), confirm the test fails on the old code, then fix.

## Test data

- Unit and integration tests use fixed test keys (`tests/setup/env.ts`) and a five-entry breached-password fixture; they never touch a development database.
- The end-to-end suite creates `mingrove_e2e`, applies the migrations and loads the synthetic seed (`prisma/seed/synthetic.ts`). Members enroll their authenticator during the run; secrets stay in the run's temporary folder.
- The benchmark dataset only loads into a database whose name contains `bench`.

## Human checks before a release

Automated tests do not replace these (PLAN sections 11 and 14):

- A usability session with three to five people on the main journeys, recorded with findings and fixes.
- The independent security review of the ASVS matrix, threat model and release evidence.

There is no hosted deployment (docs/progress/STATUS.md). If one is ever made, add the restore drill on an isolated host (docs/operations/restore.md), the failure-injection drills (PLAN section 12) and load and TLS checks on the reference VM.
