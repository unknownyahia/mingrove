# Logging inventory

> **Reference only.** There is no hosted deployment (D-33); this inventory describes the reference deployment in `deploy/`. Locally, the same JSON lines appear in the terminal or in `docker compose logs`.

ASVS 16.1.1. All application components write JSON lines to standard output (info and debug) and standard error (warnings, errors and alerts). The container platform collects both streams; nothing is written to files inside the containers.

## Events

| Source | Event | Fields |
| --- | --- | --- |
| API wrapper (`lib/server/http/route.ts`) | `request`: one line per API call, including every authentication and authorization outcome | `time` (UTC), `requestId`, `op` (contract operation), `status`, `durationMs`, `actor` (`member:<id>`, `challenge:<id>` or `anonymous`), `errorCode` (for example `INVALID_CREDENTIALS`, `FORBIDDEN`, `CSRF_INVALID`, `RATE_LIMITED`) |
| API wrapper | `request failed`: unexpected errors and unavailable dependencies | `requestId`, `op`, `code`, `cause` (error name and message) |
| API wrapper | `error code outside the operation contract` | `op`, `code` |
| Readiness probe | `readiness check failed` | `requestId`, `error` |
| Worker | job runs, retries and permanent failures; periodic task summaries (journal shipping, retention counts, statistics) | `job`, `kind`, `attempt`, `errorCode`, counts |
| Worker and services | `ALERT <name>`: conditions for the monitor: `journal_shipping_lag` (over five minutes), `deletion_overdue` | `alert`, `detail` and context |
| Backup service | `base backup starting/finished`, `ALERT backup_failed`, `ALERT backup_retention_failed` | — |
| Caddy | access log (JSON) | remote address, method, URI, status, duration |
| PostgreSQL | slow statements (over 1 s), lock waits | standard PostgreSQL prefix |

Staff actions are also recorded in the `ModerationAction` audit table (365 days), which administrators read in Administration → Audit log.

## What is never logged

Passwords, TOTP and recovery codes, tokens, cookies, CSRF values, authorization headers, provisioning URIs and key material: the logger redacts these keys at any depth (`lib/server/observability/logger.ts`). Member-written text (posts, replies, bios, report explanations) is not logged. Search queries are not logged; account lookups by staff record only the result count (D-15).

## Retention and access

Application and access logs: 30 days. Security-relevant entries (alerts, authentication failures): 90 days. Only operators can read the log service; staff and members cannot. Hosted log shipping to a separate, append-only service is configured with the provider (pending, ASVS 16.4.2 and 16.4.3).

## Investigating an incident

1. Start from the `requestId` shown to the member (error notices show its first eight characters) or from the alert.
2. Find the `request` line and the matching `request failed` line, if any.
3. Check the worker log for the same time window and the readiness probe history.
4. For staff actions, compare with the audit log entries at that time.
