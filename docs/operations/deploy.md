# Deploying Mingrove

> **Reference only.** There is no hosted deployment (owner decision, 22 December 2026); Mingrove runs locally as the README describes. This runbook, `deploy/` and the other runbooks are the design for a future deployment. CI builds and smoke-tests its images on every push.

The reference deployment (PLAN section 12, D-17) is one Linux VM (2 vCPU, 4 GiB RAM, 40 GiB disk) running Docker Compose: Caddy, the web and worker containers from one image, and PostgreSQL 17 with WAL-G. Object storage (three buckets) and email are managed services. Choosing the provider, region and budget is the owner's decision and is recorded with the cost worksheet before anything is provisioned.

## Communication map (ASVS 13.1.1)

| From | To | Protocol | Credential |
| --- | --- | --- | --- |
| Browsers | Caddy :443 | HTTPS (TLS 1.2/1.3), HTTP :80 only redirects pages | — |
| Caddy | web :3000 | HTTP on the internal `edge` network | — |
| web, worker | PostgreSQL :5432 | PostgreSQL protocol on the internal `backend` network | `mingrove_app` (no DDL) |
| migrate job | PostgreSQL :5432 | PostgreSQL protocol | `mingrove_migrate` (schema owner) |
| web, worker | Media bucket | S3 over HTTPS | media access key |
| worker | Privacy journal bucket | S3 over HTTPS | write-only key; bucket with object lock |
| worker | Mail provider | SMTP with STARTTLS | SMTP credentials |
| PostgreSQL, backup service | Backup bucket | S3 over HTTPS (WAL-G), encrypted with libsodium | backup access key |
| Operators | VM | SSH with keys | personal keys |

Allow only these destinations in the VM's egress firewall (ASVS 13.2.4, 13.2.5). The internal hops have no TLS; see the open decision in the threat model.

## Prepare the host (once)

1. Create the VM, a DNS record for the domain, and the three buckets: media (versioning on, 35-day noncurrent expiry), journal (object lock in compliance mode, 40-day retention, write-only key for the application), backups (35-day lifecycle).
2. Install Docker Engine and the Compose plugin. Open ports 80 and 443 only.
3. Put the environment file at `/etc/mingrove/env` (mode 600, owned by root) with every variable that `deploy/compose.production.yaml` requires. Generate application keys with `npm run env:keys` on a trusted machine. Use long random passwords for `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` and `MIGRATE_DB_PASSWORD`, and a 32-byte hex `WALG_LIBSODIUM_KEY`.
4. Copy the `deploy/` folder to the host.

## Release

Every release uses the images built, smoke-tested and scanned by CI for the release commit, referenced by digest. CI builds the runtime, migration and database images on every push but does not publish them yet: publishing to the chosen registry needs the registry and its credentials (docs/progress/STATUS.md, "Steps that need a person").

```sh
export MINGROVE_IMAGE=registry.example/mingrove@sha256:<runtime digest>
export MINGROVE_MIGRATE_IMAGE=registry.example/mingrove-migrate@sha256:<migrate digest>
cd /opt/mingrove/deploy
docker compose -f compose.production.yaml --env-file /etc/mingrove/env up -d postgres
docker compose -f compose.production.yaml --env-file /etc/mingrove/env --profile release run --rm migrate
docker compose -f compose.production.yaml --env-file /etc/mingrove/env up -d
```

The web container reports ready only when the database answers, every migration of the image is applied and storage is reachable (`/api/health/ready`). Caddy starts after the web container is healthy.

First release only: create the first administrator from an account that has signed up and enrolled its authenticator (D-15):

```sh
docker compose -f compose.production.yaml --env-file /etc/mingrove/env run --rm web \
    node_modules/.bin/tsx scripts/provision-admin.ts --email owner@example.org
```

Then smoke-test: sign in, post, upload an image, request an export, and check `https://<domain>/api/health/ready`.

## Rollback

Migrations are additive within a release line, so the previous image runs against the new schema. Set `MINGROVE_IMAGE` back to the previous digest and run `up -d`. If a release ever needs a destructive migration, its notes say so, and rollback then means a point-in-time restore (docs/operations/restore.md).

## Emergency controls

Administrators pause registration, invitations, uploads, exports, search, live notifications or analytics from Administration → Controls (audited). Operators can force a pause that the controls page cannot undo by setting `EMERGENCY_PAUSE_<KEY>=true` in the environment file and running `up -d` (D-22). The maintenance page is switched on with `touch deploy/maintenance/enabled` and off by removing the file.
