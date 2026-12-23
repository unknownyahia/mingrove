# Mingrove design feasibility checks

These experiments accompany the [target design](../../MINGROVE_DETAILED_DESIGN.md), the [decision register](../DECISIONS.md) and the [recorded results](RESULTS.md). They reproduce the original application with a fresh synthetic SQLite database and exercise the proposed framework, native libraries, database schema and selected transaction mechanisms in a disposable Linux environment.

The proof app has a single test page and API route. Its intentionally limited API, fixture user creation, local storage configuration and proof credentials are confined to this harness. Implement Mingrove's real routes and services according to the detailed design.

## Prerequisites

- A shell with Node.js and npm, OpenSSL, curl and the usual filesystem utilities. The original build was verified with Node 22.14.0 and npm 10.9.2. The target Docker image supplies its own pinned Node 24 runtime.
- Docker Engine/Desktop and Docker Compose for the target check, with access to fetch the locked packages and pinned base images.
- Google Chrome installed locally for the browser checks. The commands install the verified `playwright-core` version in a temporary directory. When using another compatible Chrome executable, set `CHROME_EXECUTABLE` to its absolute path.
- Start each command block from the project root. Both blocks create disposable directories, use synthetic data and clean up their own resources on exit.

## 1. Baseline checks of the original prototype

Before the rebuild, two scripts characterised the original prototype's production build with synthetic records; their results are in [RESULTS.md](RESULTS.md). They ran against the prototype's source, which the rebuild replaced; the scripts and that source are kept in the private development history (D-40).

## 2. Target stack compatibility, migrations and transaction checks

The Dockerfile installs the exact lockfile, generates V1/V2 migration SQL from the reference Prisma schemas, appends the V1 reference SQL constraints, checks TypeScript and builds a small production Next.js Pages Router app. Compose initializes new private PostgreSQL and S3-compatible services. The database checks create and drop a temporary `proof_restore` database in the same PostgreSQL instance to emulate a point-in-time restore for the privacy journal (D-10), and use a temporary directory as the write-once journal store.

The build context is restricted to `design/`. The proof has no access to the original source database or credentials. Only the test web process publishes a port, bound to loopback, with an automatically selected host port. Temporary credentials are generated for this unique Compose project and discarded at its end.

```sh
(
  set -eu
  umask 077
  project_root="$PWD"
  scratch="$(mktemp -d "${TMPDIR:-/tmp}/mingrove-stack.XXXXXX")"
  compose_project="mingrove-proof-$(openssl rand -hex 6)"
  proof_env="$scratch/proof.env"
  printf 'PROOF_DB_PASSWORD=%s\nPROOF_S3_PASSWORD=%s\n' \
    "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" > "$proof_env"

  dc() {
    docker compose --env-file "$proof_env" -p "$compose_project" \
      -f "$project_root/design/validation/compose.yaml" "$@"
  }
  cleanup() {
    dc down --volumes --remove-orphans
    rm -rf "$scratch"
  }
  trap cleanup EXIT

  npm install --prefix "$scratch/browser" --no-save --no-package-lock \
    --audit=false --fund=false playwright-core@1.66.1

  dc up -d --wait postgres s3
  dc build proof
  dc run --rm --no-deps proof npm run migrate:v1
  dc run --rm --no-deps proof npm run migrate:v1
  dc run --rm --no-deps proof npm run verify:database
  dc run --rm --no-deps proof npm run verify:native

  dc up -d --no-build proof
  proof_bind="$(dc port proof 3000)"
  # The browser requires a responsive production server.
  attempts=0
  until curl --silent --fail --output /dev/null "http://$proof_bind/"; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge 60 ]; then
      dc logs proof
      exit 1
    fi
    sleep 1
  done
  PROOF_URL="http://$proof_bind/" NODE_PATH="$scratch/browser/node_modules" \
    node "$project_root/design/validation/browser-check.cjs"

  # Check the additive V2 migration after all V1 tests finish.
  dc stop proof
  dc run --rm --no-deps proof npm run verify:v2
)
```

Expected results include a successful production build, two successful V1 migration deployments (the second has no pending migration), `Design database checks passed: 19`, five native/storage checks, the browser proof, and successful V2 additive migration followed by a no-op repeat deployment and V2 client generation. The V2 script verifies the user count, post edit defaults and representative retained data, a full-text search result, the unread index and bookmark uniqueness.

The V1 fixtures, object bucket and journal store are created inside the disposable project. V2 extends that database in the final step, so run the complete block afresh for another V1-to-V2 rehearsal. Compose removes its own volumes and containers at exit. Image layers may remain cached for a faster subsequent build.

## 3. Reference artifacts and implementation handoff

| File | Design purpose |
| --- | --- |
| [`../schema/v1.prisma`](../schema/v1.prisma) | V1 target Prisma 7 schema. |
| [`../schema/v1.constraints.sql`](../schema/v1.constraints.sql) | Additional V1 database invariants, partial indexes and attachment guards. |
| [`../schema/v2.prisma`](../schema/v2.prisma) | Additive V2 target schema. |
| [`../schema/v2.constraints.sql`](../schema/v2.constraints.sql) | V2 constraints and indexes committed after the main V2 schema migration. |
| [`../DECISIONS.md`](../DECISIONS.md) | Decision register D-01 to D-32 for revision 2. |
| [`../api/openapi.yaml`](../api/openapi.yaml), [`../api/build_openapi.py`](../api/build_openapi.py) | Generated HTTP contract and its generator; lint with `npx @redocly/cli lint --config design/api/redocly.yaml design/api/openapi.yaml`. |
| [`../api/export-manifest.schema.json`](../api/export-manifest.schema.json), [`../api/journal-segment.schema.json`](../api/journal-segment.schema.json), [`../api/validate-examples.mjs`](../api/validate-examples.mjs) | Export and journal formats with examples; run `npm install --no-save --prefix design/api ajv@8 ajv-formats@3 && node design/api/validate-examples.mjs`. |
| [`scripts/prepare-migrations.mjs`](scripts/prepare-migrations.mjs) | Generate fresh V1 SQL and V2 incremental SQL using the locked Prisma CLI. |
| [`scripts/verify-database.mjs`](scripts/verify-database.mjs) | 19 checks on PostgreSQL: constraints, the D-01 concurrency rules and their REPEATABLE READ negative control, session timestamps, media triggers and purge, tokens and lost-factor recovery, second-factor limits, the privacy journal with a restore emulation, and statistics equivalence. |
| [`scripts/lib/tx.mjs`](scripts/lib/tx.mjs) | Reference transaction helper and lock functions (D-01). |
| [`scripts/lib/privacy-journal.mjs`](scripts/lib/privacy-journal.mjs) | Reference journal append, segment shipping, chain verification, restore reconciliation and ordered purge (D-10, D-11, D-13). |
| [`scripts/lib/statistics.mjs`](scripts/lib/statistics.mjs) | Reference statistics statement, snapshot refresh and the original JavaScript word metric (D-12). |
| [`scripts/verify-native.mjs`](scripts/verify-native.mjs) | Exercise Argon2id, TOTP (current step only, D-21), encryption, Sharp and private object storage. |
| [`scripts/verify-v2.mjs`](scripts/verify-v2.mjs) | Apply and check the additive V2 migrations. |
| [`browser-check.cjs`](browser-check.cjs) | Exercise the built proof application in Chrome. |

Adopt the reviewed reference schema and SQL in the actual Prisma migration history by milestone. Retain the custom SQL alongside generated migrations. The proof migration timestamps and sample rows are disposable design artifacts. Implement the detailed service/transaction rules, authorization, UI, production infrastructure, legacy import, operational recovery and full acceptance tests as specified in the roadmap and detailed design.
