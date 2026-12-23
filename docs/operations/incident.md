# Incident and cost response

> **Reference only.** There is no hosted deployment (D-33); this runbook is for the reference deployment in `deploy/`. Its last step, logging the problem with its root cause and guard, applies to any problem.

## Abuse, attacks or runaway costs

1. **Contain.** Pause the affected features in Administration → Controls (registration, invitations, uploads, exports, search, live notifications, analytics). If the controls page is unavailable or must not be undone from the web, set `EMERGENCY_PAUSE_<KEY>=true` in `/etc/mingrove/env` and run `docker compose ... up -d` (D-22). For suspected account takeover, suspend the account and revoke its sessions (Administration → Accounts).
2. **Investigate.** Use the request ID and alert names (docs/operations/logging.md). Check rate-limit and quota alerts, invitation activity and the audit log.
3. **Recover.** Rotate any exposed secret (docs/operations/keys.md). Re-enable features one at a time after review; each change is audited.
4. **Record.** Write a short incident note: timeline, impact, data affected, actions, follow-ups. Personal data incidents also need the owner's decision on notifying affected members.
5. **Learn.** Add an entry to the [problem log](../problems/LOG.md): what members saw, the root cause (keep asking why until the answer is something that can be changed), the fix, and the guard that makes the same incident fail a test or raise an alert next time. Describe systems and steps, not people. The problem stays open until its guard exists; if the incident repeats an earlier entry, say so in the new entry ([PRINCIPLES.md](../../PRINCIPLES.md), "Problems: the loop").

## Budget alerts

Provider budget alerts at 50%, 80% and 100% of the approved monthly amount go to the owner and the operator. At 80%, pause invitations, registration, uploads and exports; keep sign-in, privacy actions and security email running within the reserved capacity (PLAN section 12).

## Dependency outages

| Failure | What members see | Operator action |
| --- | --- | --- |
| PostgreSQL down | Readiness fails; API answers 503 with a request ID | Restore connectivity; the worker resumes queued jobs idempotently |
| Object storage down | Uploads and exports fail with a temporary error; readiness fails | Wait or switch credentials; staged uploads expire normally |
| Mail provider down | Neutral "check your email" messages; emails stay queued with retries | Retries resume automatically; resend links if tokens expired |
| MFA key unavailable | Sign-in codes fail with a temporary error (fail closed) | Restore the keyring entry from the secret store |
| Account deletion overdue | Nothing; the purge is re-queued | `ALERT deletion_overdue`: check the worker log for the failing step and storage access |
| Journal shipping lag over five minutes | Nothing | `ALERT journal_shipping_lag`: check journal bucket credentials and object lock settings |
