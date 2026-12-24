# Mingrove

Mingrove is a small social network: members post short updates with images, reply, like, follow, save posts and get notifications, with strong account security (mandatory authenticator app), member safety tools (block, mute, report) and privacy controls (data export, deactivation, deletion). It began as a small Next.js and SQLite prototype and was rebuilt to the specification in [MINGROVE_DETAILED_DESIGN.md](MINGROVE_DETAILED_DESIGN.md), [PROFESSIONAL_UPGRADE_PLAN.md](PROFESSIONAL_UPGRADE_PLAN.md) and [design/DECISIONS.md](design/DECISIONS.md).

![A captioned walkthrough with made-up demo data: signing in with a password and an authenticator code; the feeds; a post with a photo and its description; a notification arriving live; a conversation; likes and saved posts; following, muting, blocking and reporting; search; one's own activity trends and the community statistics; security and privacy settings; moderating a report with a reason; the audit log, accounts and feature controls; the dark theme; and the same app on a phone](docs/screenshots/walkthrough.gif)

![Architecture](design/architecture/png/Mingrove_architecture_expanded_slide_600dpi.png)

## Features

**V1.0**

- Accounts: open registration, or invitation-only when the operator sets `DEMO_INVITES_REQUIRED`; email verification, Argon2id passwords screened against breached and personal words, TOTP authenticator with one-time recovery codes, lost-authenticator recovery with a 72-hour wait, password reset, session list and revocation, fresh authentication for sensitive actions.
- Social: following feed, profiles with avatars, posts with one image and alternative text, replies, likes, follows, people search and suggestions, community statistics.
- Safety: block (hides both ways and removes follows), mute, report with an optional block.
- Privacy: ZIP data export, deactivation and reactivation, deletion with a 14-day grace period, a privacy journal that keeps deletions and blocks in force after a backup restore.
- Staff: report queue and review, with a recorded reason for every decision; hide and restore content, suspend and lift suspensions, and the member is told by email each time; roles, invitations, feature controls with emergency pauses, session revocation, audit log.

**V2.0**: latest feed and image-only filter, post editing, saved posts, notifications with live updates (server-sent events) and preferences, post and people search, personal and community activity trends, report review assignment.

## Screens

| | |
| --- | --- |
| ![Home feed](docs/screenshots/02-home-feed.png) | ![Post and replies](docs/screenshots/03-post-and-replies.png) |
| ![Security settings](docs/screenshots/06-security-settings.png) | ![Feature controls](docs/screenshots/09-feature-controls.png) |
| ![Dark theme](docs/screenshots/12-home-dark.png) | ![Activity trends](docs/screenshots/10-activity-trends.png) |

The screens show synthetic development data. More in [docs/screenshots/](docs/screenshots/), including the mobile layout.

## Engineering

- **Security.** A mandatory authenticator app, Argon2id passwords, fresh authentication for sensitive actions, rate limits and an audit log, mapped requirement by requirement to [OWASP ASVS 5.0](docs/security/asvs-summary.md), with a [threat model](docs/security/threat-model.md).
- **Tests.** Unit tests; API integration tests against PostgreSQL that validate every response against the [OpenAPI contract](design/api/openapi.yaml); Playwright end-to-end tests with axe accessibility checks at phone, tablet and desktop widths.
- **CI.** Every push to `main` and every pull request runs the suites, builds and scans the container images, and runs the Docker quick start below on x86-64 and arm64.
- **Performance.** A k6 load test with a p95 target for each operation ([results](docs/performance/README.md)); page bundle sizes have budgets that CI enforces.

## Technology

Next.js 16 (Pages Router) and React 19 in TypeScript; PostgreSQL 17 through Prisma 7 with the pg driver adapter; S3-compatible object storage (SeaweedFS locally); SMTP email (Mailpit locally); a worker process for jobs and periodic tasks; Zod validation against an OpenAPI 3.1 contract; Vitest and Playwright with axe for tests; Docker Compose for the local stack, and Caddy in the reference deployment.

## Getting started

Requirements: Node.js 24 LTS (`.nvmrc`), and either Docker or a local PostgreSQL 16+.

### With Docker

```sh
cp .env.example .env
node scripts/dev/generate-keys.mjs >> .env   # fills the empty key lines (later lines win)
docker compose up --build -d                 # the first build takes a few minutes
docker compose run --rm web node_modules/.bin/tsx prisma/seed/synthetic.ts
```

Open <http://localhost:3000>, sign in as `yahia@mingrove.test` (administrator) or any member listed by the seed, with the development password `mingrove grove walk at dawn`. The first sign-in asks you to set up an authenticator app. Every email the app sends (verification, password reset, authenticator recovery, export links, moderation notices) appears in Mailpit at <http://localhost:8025>. Follow the logs with `docker compose logs -f web worker`; stop with `docker compose down` (add `-v` to delete the data too). CI runs these exact commands on x86-64 and arm64 (`scripts/ci/local-stack.sh`).

### On the host

```sh
npm ci
npx prisma generate
cp .env.example .env && node scripts/dev/generate-keys.mjs >> .env
docker compose up -d postgres seaweedfs buckets mailpit   # or point .env at your own services
npm run db:migrate          # or npm run db:migrate:sql where the Prisma engine can't be downloaded
npm run db:seed
npm run dev                 # web on http://localhost:3000
npm run worker              # jobs, email, journal shipping, retention (second terminal)
```

To create the first administrator on an empty database: register, verify the email and set up an authenticator, then run `npm run admin:provision -- --email you@example.org`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run worker` | Background worker |
| `npm run check` | Lint, types, contract check, unit tests and the document check |
| `npm run docs:check` | Facts copied between documents agree with the code; decision record, problem log and changelog keep their fields |
| `npm run metrics` | Measures counted from the repository (`-- --check` enforces [the budgets](docs/metrics/budgets.json) in CI; `-- --record` adds a milestone to the history) |
| `npm run lint`, `npm run typecheck` | ESLint (with the browser/server boundary rule), TypeScript strict |
| `npm run test:unit` | Unit tests |
| `npm run test:integration` | API integration tests against PostgreSQL; set `TEST_DATABASE_ADMIN_URL` |
| `npm run test:e2e` | Playwright end-to-end and accessibility tests against a production build; set `TEST_DATABASE_ADMIN_URL`, run `npm run build` first |
| `npm run test:performance` | k6 load test (D-26); `node tests/performance/run.mjs` is the same mix without k6 |
| `npm run contract` | Regenerate the typed contract from `design/api/openapi.yaml` (`-- --check` in CI) |
| `npm run asvs:matrix` | Regenerate the OWASP ASVS matrix (`-- --check` in CI) |
| `npm run db:migrate`, `db:migrate:sql` | Apply migrations with the Prisma CLI or with node-postgres (I-07) |
| `npm run db:seed`, `db:seed:benchmark` | Synthetic development data; the 1,000-member benchmark dataset |
| `npm run walkthrough` | Record the walkthrough above from the synthetic data, after `npm run build` (needs ffmpeg and the end-to-end database settings) |
| `npm run import:legacy` | Import the data of the original SQLite prototype (D-24) |
| `npm run privacy:reconcile`, `media:reconcile` | Restore runbook steps |
| `npm run sbom` | CycloneDX SBOM of the production dependencies |

## Repository layout

| Path | Contents |
| --- | --- |
| `pages/`, `components/`, `styles/`, `lib/client/` | Web interface |
| `pages/api/` | One route file per contract operation |
| `lib/server/` | Services, policies, authentication, storage, mail, worker |
| `lib/api/contract.generated.ts` | Operation table generated from the OpenAPI contract |
| `prisma/` | Schema, migrations, seeds, legacy import |
| `design/` | Decisions register, OpenAPI contract, schemas, architecture figure |
| `docs/problems/`, `docs/metrics/`, `docs/review/` | Problem log, measures with budgets and history, principles reviews |
| `docs/security/` | Threat model, data inventory, ASVS 5.0 matrix |
| `docs/operations/` | Deploy, keys, logging, restore and incident runbooks |
| `docs/performance/` | Load test results and query report |
| `deploy/` | Reference production compose, Caddyfile, PostgreSQL with WAL-G |
| `scripts/`, `.github/` | Document and stack checks, measures, development helpers; the CI workflow and the pull-request and problem templates |
| `tests/` | Unit, integration, end-to-end and performance tests |

## How we work

[PRINCIPLES.md](PRINCIPLES.md) sets out the owner's nine principles and where each one lives. In short: every problem goes into the [problem log](docs/problems/LOG.md) with its root cause and closes only with a guard against its return; every decision in [design/DECISIONS.md](design/DECISIONS.md) records why, why not and when to revisit; [CHANGELOG.md](CHANGELOG.md) keeps the history; the [scorecard](docs/metrics/scorecard.md) measures the project, and CI enforces its budgets; the [status page](docs/progress/STATUS.md) lists everything known to be missing or unproven. Pull requests follow [the template](.github/pull_request_template.md).

## Documentation

- [TESTING.md](TESTING.md): test strategy and how to run every suite
- [SECURITY.md](SECURITY.md): reporting, verification evidence, dependency time frames
- [docs/security/threat-model.md](docs/security/threat-model.md) and [docs/security/asvs-summary.md](docs/security/asvs-summary.md)
- [docs/operations/deploy.md](docs/operations/deploy.md), [restore.md](docs/operations/restore.md), [keys.md](docs/operations/keys.md), [logging.md](docs/operations/logging.md), [incident.md](docs/operations/incident.md): the reference design for a hosted deployment (none is planned; the app runs locally)
- [docs/performance/README.md](docs/performance/README.md): benchmark results
- [docs/progress/STATUS.md](docs/progress/STATUS.md): work-package status, known limitations and the steps that need a person
- [docs/review/](docs/review/principles-review-2026-12-23.md): dated reviews of the project against its principles

## Licence and credits

A personal project by Yahia Zagad, released under the [MIT licence](LICENSE). The idea and the direction are mine. Claude Code was my development tool, and it wrote most of the code and the tests. Fonts: Bricolage Grotesque and Instrument Sans (SIL Open Font License, via Fontsource). Icons: Lucide (ISC). The breached-password list is derived from SecLists (MIT). The OWASP ASVS catalog in `docs/security/asvs-5.0.0/` is CC BY-SA 4.0.
