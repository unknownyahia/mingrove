# Backups and privacy-aware restore

> **Reference only.** There is no hosted deployment and no backups are taken (D-33); this runbook describes the reference deployment in `deploy/`.

Recovery point objective: about one minute of committed work (WAL archived every 60 seconds). Recovery time objective: two hours. Backups are kept 35 days; privacy journal segments 40 days (D-10, D-17). This runbook implements MINGROVE section 6.5. Run a drill on an isolated host before each V1.0 and V2.0 release and record the backup age, restore duration and outcome.

## What is backed up

- PostgreSQL: continuous WAL archiving and a daily base backup by WAL-G, encrypted with libsodium, in the backup bucket.
- Media: the media bucket keeps noncurrent object versions for 35 days.
- Privacy journal: every privacy-relevant change (account state, credential changes, profile field changes, blocks, content state) is a journal row written in the same transaction, shipped every 15 seconds to the write-once journal bucket as hash-chained segments.

A backup can predate deletions, blocks, suspensions and password resets. The journal replay below re-applies them before anyone sees the restored data.

## Restore

1. **Close the doors.** `touch deploy/maintenance/enabled` (Caddy serves the maintenance page with 503). Stop the web and worker containers: `docker compose -f compose.production.yaml stop web worker`.
2. **Restore the database** into a fresh volume, up to just before the incident. Rename the old volume first so nothing overwrites it (`docker volume create mingrove_postgres-data-restore` and point the `postgres` service at it), then:
   ```sh
   docker compose -f compose.production.yaml run --rm --entrypoint restore-pitr.sh postgres "2026-12-22 10:00:00+00"
   docker compose -f compose.production.yaml up -d postgres
   ```
   PostgreSQL replays the archived WAL to the target time and promotes. Wait until `SELECT pg_is_in_recovery()` returns false.
3. **Verify the journal chain.** `docker compose -f compose.production.yaml run --rm web node_modules/.bin/tsx scripts/privacy-reconcile.ts --verify`. It checks every segment's SHA-256, the links between segments and each object key's digest. **If verification fails, stop here**: the instance stays behind the maintenance page. The owner may approve reopening read-only with every session revoked, and members are asked to repeat any privacy action taken after the last verified segment.
4. **Replay privacy changes.** `... scripts/privacy-reconcile.ts --apply` re-applies every journal entry later than the restored state: deletions and purges, suspensions, deactivations, blocks, hidden or deleted content and credential changes. It revokes every recovered session, challenge and token. It is idempotent; run it again if interrupted.
5. **Reconcile media.** `... scripts/media-reconcile.ts --dry-run` lists images whose objects are missing and objects the restored database does not know. Restore any missing object that should come back from the bucket's noncurrent versions first, then run it without `--dry-run`: it detaches images whose objects are still missing and deletes the unknown objects.
6. **Check.** Start the web container only (Caddy still shows maintenance), run the smoke suite against it from the host, and confirm: deleted test accounts stay deleted, blocks and suspensions made after the backup are in force, recovered sessions are refused, readiness is green.
7. **Sign off and reopen.** The owner records the decision: `... scripts/privacy-reconcile.ts --sign-off "<owner name>" --note "<counts and checks>"` (written to the audit log). Then start the worker, remove `deploy/maintenance/enabled` and watch the alerts for an hour.

Members are told that changes made in the last minute before an unrecoverable loss of the primary database can be lost; the privacy notice says the same.

## Logical backup

In addition to WAL-G, take a weekly encrypted `pg_dump` to a separate location for a second recovery path:

```sh
docker compose -f compose.production.yaml exec -T postgres pg_dump -U postgres -Fc mingrove | age -r <operator public key> > mingrove-$(date -u +%F).dump.age
```

Store it with the same 35-day retention and the same access restrictions as the WAL-G backups.
