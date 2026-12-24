# Mingrove design decisions — revision 4

**Date:** 23 December 2026 (revision 3: 22 December; revision 2: 21 December 2026)
**Applies to:** [detailed design](../MINGROVE_DETAILED_DESIGN.md), [upgrade plan](../PROFESSIONAL_UPGRADE_PLAN.md), [schemas](schema/), [API contract](api/openapi.yaml) and [validation harness](validation/README.md)
**Previous revision:** revision 1 is kept in the private development history (D-40)

This register closes every open decision from the independent design review of revision 1. Revision 3 adds the [implementation findings](#implementation-findings--revision-3) (the I entries) recorded while building V1 and V2; the revision-2 decisions are unchanged except where a finding says so. Revision 4 adds the [decisions taken after the build](#decisions-after-the-build--revision-4) and gives every entry its **Why not** (the alternatives and why they lost) and **Revisit if** (the evidence that should reopen it), as the [principles](../PRINCIPLES.md) require. Each entry states the decision, the reason, the alternatives, when to revisit it, where it is written into the design set, and the evidence that it works. "Review H2" means finding H2 of the design review (not published); milestones are written M0–M7 for V1 and V2-M1–V2-M4 for V2.

For transparency: the **Why not** and **Revisit if** fields of the revision-2 and revision-3 entries, and the **Why** of entries that had none, were written on 23 December 2026, after the decisions. Most alternatives come from the design review, which proposed them; an alternative that nobody weighed at the time is marked "considered later".

An implementer should not need to make any of these choices again unless an entry's **Revisit if** comes true or new evidence appears. Changing one is a design change: add the new decision here and say which entry it supersedes (superseded entries stay), and update the affected documents and the harness in the same commit. `npm run docs:check` fails if an entry lacks its fields or the index.

## Index

| ID | Decision | Closes |
| --- | --- | --- |
| D-01 | Every transaction runs at READ COMMITTED with one lock order and bounded retries | Review H1, M9 |
| D-02 | Five wrong codes per challenge; ten second-factor failures per account per 15 minutes | Review H2 |
| D-03 | Self-service lost-factor recovery: password, email token and a 72-hour wait | Review H3 |
| D-04 | PostgreSQL from M1; SQLite is only the private import source | Review H5 |
| D-05 | Member sessions 7 days idle / 30 days absolute; privileged 30 minutes / 8 hours | Review M13 |
| D-06 | Session timestamps from the database clock; the session CHECK no longer compares `createdAt` | Review M2 |
| D-07 | One trusted proxy hop; client IP from `X-Forwarded-For` only behind `TRUSTED_PROXY_CIDRS` | Review M10 |
| D-08 | Offline breached-password screening from a pinned public list | Review L7 |
| D-09 | Prisma engines fetched while building; migrations only through the native engine | Review M4 |
| D-10 | Privacy restore through a same-transaction journal shipped to write-once storage | Review H4 |
| D-11 | Journal scope: account, credentials, profile, blocks and content; not mutes, likes or follows | Review M8 |
| D-12 | The eight statistics keep their formulas, are community-level, and are served from a snapshot | Review M1, M7 |
| D-13 | Database triggers release detached media; account purge runs fixed ordered steps | Review M3 |
| D-14 | Export archive: ZIP with a versioned `manifest.json` | Review M6 |
| D-15 | Audited staff account search; command-line administrator bootstrap | Review M6, L6 |
| D-16 | Media cached privately for 5 minutes with ETag; two decodes per container | Review M11 |
| D-17 | Reference deployment: one Linux VM running Docker Compose | Review H7 |
| D-18 | Email change is out of scope for V1 | Review L3 |
| D-19 | Effort: V1 100 ideal days, V2 30 ideal days, for one developer | Review H6 |
| D-20 | Idempotency keys only on five create endpoints | Review H6 |
| D-21 | TOTP accepts the current 30-second step only | Review L8 |
| D-22 | Feature-control keys | Review L7 |
| D-23 | V2 server-sent events on the web containers; two-container test | Review item 21 |
| D-24 | Legacy import mapping rules | Review L4 |
| D-25 | No identity keys in V2 dedupe keys; no ActivityEvent key | Review L5 |
| D-26 | k6 load tests with a fixed request mix | Review M5 (performance) |
| D-27 | A control-border colour token at 3:1 or better | Review M5 (contrast) |
| D-28 | Quota reservations only for storage and email; no API-request quota | Review H6 |
| D-29 | Work packages re-sequenced, with CI in M0 and estimates per package | Review H5, H6 |
| D-30 | ASVS 5.2.4 and 5.2.6 labelled Level 3, beyond the Level 2 target | Review L2 |
| D-31 | V2 detail: analytics events, moderation scope, no localization in V2.0 | Review item 21 |
| D-32 | Icons, user-facing error copy and component states fixed in the design | Milestone M3 gap |
| D-33 | No hosted deployment for now; the reference deployment stays built and tested | Owner, 22 December |
| D-34 | `main` is the only branch; merge commits keep history; `main` is never rewritten | Owner, 22 December |
| D-35 | The nine operating principles and the mechanisms that apply them | Owner, 23 December; P-027 |
| D-36 | Members are emailed what staff did to their content or account, and why | P-024 |
| D-37 | Resolving or dismissing a report needs a note that says why | P-025 |
| D-38 | The README's Docker stack is tested on arm64 as well as x86-64 | P-026 |
| D-39 | Full history covers our work, never more of members' data than they choose | Principles 3 and 6 |
| D-40 | The public repository starts a fresh history; the history before it stays private | Owner, 23 December |
| D-41 | The MIT licence | Owner, 23 December |
| D-42 | The architecture figure uses the interface's colour tokens and typefaces | Owner, 24 December |
| D-43 | The public repository moves to a new `mingrove`, with the owner as the author of every commit | Owner, 24 December |

## Transactions and data integrity

### D-01 — Concurrency contract

**Decision.** Every service transaction runs at READ COMMITTED. REPEATABLE READ and SERIALIZABLE are not used in V1. Locks are taken in their own SQL statements, before any check that depends on them, in one global order:

1. Member rows by ascending ID: `FOR SHARE` for interactions (like, comment, follow, block, report), `FOR UPDATE` for lifecycle, moderation, role, credential and profile changes.
2. The member-pair advisory lock `pg_advisory_xact_lock(low_id, high_id)` for any follow, block, like or comment between two members. The two-key advisory space is reserved for pairs; named singletons (such as the journal shipper) use the one-key space.
3. Resource rows: post, then comment, then other rows in key order.

Each transaction sets `lock_timeout = 2s` and `statement_timeout = 5s`. Deadlock (`40P01`) and lock timeout (`55P03`) are retried, three attempts in total with 20–60 ms jitter; any other error goes to the HTTP error mapper. Work inside a transaction has no external side effect: email, uploads and deletions are queued as `MaintenanceJob` rows. The singleton `PrivacyClock` row is removed (D-10), so no global lock remains.

**Why.** The review's experiment showed that the documented lock-then-check algorithm lets a follow survive a committed block under REPEATABLE READ in both commit orders, because that level reads from a snapshot taken before the lock wait. READ COMMITTED re-reads after each lock. Shared member locks let any number of members like or reply to one author at the same time, while a suspension of that author still waits for in-flight interactions and binds every later one.

**Why not.** SERIALIZABLE everywhere (the review's choice for predicates no row lock covers) would retry far more transactions under contention and still needs a lock order to reason about. REPEATABLE READ reproduced the block anomaly in both commit orders (harness negative control). Version checks alone cannot express "no follow survives a block", and locks held in Node.js would not hold across containers.

**Revisit if.** A new invariant depends on a predicate that no row lock covers (use SERIALIZABLE with bounded retry for that transaction only), or lock-timeout retries appear in the logs under real load.

**Where.** MINGROVE section 6 (transaction contract); reference code [`validation/scripts/lib/tx.mjs`](validation/scripts/lib/tx.mjs).

**Evidence.** Harness checks 3–6: block and follow serialize in both orders; the REPEATABLE READ negative control reproduces the anomaly in both orders; two likes on one author proceed concurrently while a suspension waits; a lock timeout is retried to success and a constraint error is not retried.

### D-06 — Session timestamps

**Decision.** `Session.createdAt` comes from the column default (`now()`, the transaction timestamp). A new session's `authenticatedAt`, `lastSeenAt` and expiries are computed from one instant read from the database in the same transaction. A rotated session keeps the `authenticatedAt` of the authentication it continues. The `session_lifetime` CHECK no longer compares `createdAt`; it requires `authenticatedAt ≤ lastSeenAt < idleExpiresAt ≤ absoluteExpiresAt` and `revokedAt ≥ authenticatedAt`.

**Why.** The old CHECK rejected a session whose application-supplied time was a few milliseconds behind the database clock, and every rotated session.

**Why not.** Taking every timestamp from the Node.js clock: two clocks disagree by milliseconds (review experiment E3). Relaxing the CHECK with a tolerance: it would also hide real ordering errors.

**Revisit if.** Sessions move out of PostgreSQL (for example to a cache), so they no longer share a transaction clock.

**Where.** [`schema/v1.constraints.sql`](schema/v1.constraints.sql); MINGROVE sections 3 and 6.1. **Evidence.** Harness check 8.

### D-13 — Media release and account purge

**Decision.** Triggers mark an `ATTACHED` asset `DELETE_PENDING` in the same transaction when its parent stops referencing it: post deletion (direct or cascaded), avatar replacement or removal, and V2 post-image replacement. Account purge runs these steps in one transaction, holding the member row `FOR UPDATE`:

1. Delete the member's posts (the trigger releases their images).
2. Set `avatarAssetId` to NULL (the trigger releases the avatar).
3. Mark the member's `UPLOADING` and `STAGED` assets `DELETE_PENDING`.
4. Delete the `User` row (cascades remove comments, likes, follows, blocks, mutes, sessions, tokens and MFA records).
5. Append the `ACCOUNT_STATE {purged: true}` journal entry and complete the `AccountDeletion` row.

The database rejects a purge that skips step 2 (`media_requires_live_owner`). The hourly retention sweep also runs a reconciliation query for `ATTACHED` assets with no parent; any result is released and raised as an alert.

**Why.** The review (M3) deleted a post whose image was attached and left an attached asset with no parent, which the cleanup never looked at. A trigger releases media in every code path, including ones written later.

**Why not.** Releasing media in each service: every new delete path must remember it, and the review's experiment showed one already did not. A periodic orphan scan alone: a deleted post's image stays readable until the scan. Cascading deletes to the asset row: it would remove the row but not the stored object, which only the worker can delete.

**Revisit if.** Media moves to a store with its own lifecycle rules (expiry by tag), or a new kind of parent references media.

**Where.** [`schema/v1.constraints.sql`](schema/v1.constraints.sql); MINGROVE sections 6.3 and 6.6; reference `purgeAccount` in [`privacy-journal.mjs`](validation/scripts/lib/privacy-journal.mjs). **Evidence.** Harness checks 9–10.

### D-20 — Idempotency keys

**Decision.** An `Idempotency-Key` header (UUID) is required on exactly five endpoints, which create a new row on every call: `POST /api/posts`, `POST /api/comments`, `POST /api/uploads`, `POST /api/admin/invites` and `POST /api/admin/moderation/actions`. Receipts (`MutationReceipt`) last 24 hours. Every other mutation is idempotent by construction:

| Kind | Mechanism |
| --- | --- |
| Reports, exports, deletion requests | Partial unique indexes allow one open item; a repeat returns the existing item with 200. |
| Likes, follows, blocks, mutes, bookmarks | Desired-state writes (`ON CONFLICT DO NOTHING`, conditional delete). |
| Profile, report review, account status, feature controls, V2 post edit | `expectedUpdatedAt` or `expectedVersion`; a replay after success returns `STALE_VERSION`, and the client reloads. |
| Deletes | A second delete returns 404, which the client treats as done. |
| Deactivate, reactivate, cancel deletion, logout, session revocation | Repeating the call leaves the same state and returns the same body. |

**Why.** Receipts on most mutations were heavy for a 100-member demo (review H6) and added a table write to every request.

**Why not.** Receipts on every mutation, as revision 1 had: a table write on every request, heavy for a 100-member demo (review H6). No keys at all: a retried create would duplicate a post or comment.

**Revisit if.** A client that retries automatically is added (a mobile app, an offline queue), or a duplicate made by a retry is reported.

**Where.** [`api/openapi.yaml`](api/openapi.yaml) (`x-idempotency` on every operation); MINGROVE section 5.

### D-28 — Quotas

**Decision.** Reservation and settlement (`QuotaReservation`) are used only where the cost is known after external work: stored bytes for uploads and exports, and email deliveries. Account and invite caps are plain counters checked in the creating transaction. There is no monthly API-request quota: the reference host (D-17) is flat-rate, so requests have no marginal cost. Abuse is handled by rate limits, and egress is monitored with alerts at 50, 80 and 100% of the monthly allowance.

**Why.** Reservation is only needed where the cost is known after external work finishes (stored bytes, sent emails); a counter is enough where the cost is known up front (review H6).

**Why not.** Reservation and settlement for every resource (review H6: heavy). A request quota: requests cost nothing extra on a flat-rate host, and rate limits already handle abuse.

**Revisit if.** Mingrove is hosted where requests or egress are billed per use (serverless, metered bandwidth).

**Where.** MINGROVE section 6.7; PLAN section 12.

## Authentication and sessions

### D-02 — Second-factor throttling

**Decision.**

| Control | Limit | On reaching it |
| --- | --- | --- |
| Wrong TOTP or recovery codes per challenge | 5 (`AuthChallenge.failedAttempts`, CHECK `BETWEEN 0 AND 5`) | The challenge is consumed; the member must enter the password again. |
| Second-factor failures per account, all challenges | 10 per 15 minutes (rate-limit scope `auth.factor.account`) | Factor attempts return `RATE_LIMITED` with `Retry-After` until the window ends; the member is emailed once per window. |
| Failed passwords per account | 5 per 15 minutes (`auth.password.account`, as in the plan) | Sign-in returns `RATE_LIMITED` until the window ends. |
| Failed passwords per client IP | 30 per 15 minutes (`auth.password.ip`) | Same. |

The per-challenge counter is incremented by a conditional update (`WHERE "failedAttempts" < 5`), so concurrent guesses cannot exceed it. The complete rate-limit table, with every scope key, is in MINGROVE section 6.7.

**Why.** A password holder could otherwise request new challenges and guess six-digit codes indefinitely (ASVS V6.1.1, V6.3.1).

**Why not.** Locking the account until staff unlock it: anyone who knows a password could lock its owner out. A CAPTCHA after failures: a third-party service and an accessibility barrier. Exponential backoff per challenge only: a new challenge would reset it.

**Revisit if.** Members report being locked out by the per-account limit, or ASVS changes its brute-force guidance.

**Where.** [`schema/v1.constraints.sql`](schema/v1.constraints.sql); MINGROVE sections 4 and 6.1; PLAN section 6.6. **Evidence.** Harness check 14: twelve concurrent wrong codes record exactly five failures.

### D-03 — Lost-factor recovery

**Decision.** A member who has lost both the authenticator and the recovery codes recovers access without staff involvement:

1. After a correct password, the second-factor page offers "I can't use my authenticator or recovery codes". `POST /api/auth/mfa/lost` (LOGIN_MFA challenge) creates one `RECOVER_FACTOR` token with `notBefore` = now + 72 hours and `expiresAt` = now + 10 days, and emails the member at once: a recovery has started, the link works after the date shown, and signing in normally cancels it.
2. Any full sign-in (password and a valid second factor) and any password change or reset invalidates the outstanding token.
3. After `notBefore`, the emailed link opens `/auth/recover-factor`, which posts the token and the current password to `POST /api/auth/recover-factor`. In one transaction the service consumes the token, revokes the MFA enrollment and recovery codes, increments `authVersion`, revokes every session and appends `CREDENTIALS_CHANGED {reason: "FACTOR_RECOVERED"}`.
4. The next sign-in routes to MFA enrollment (`ENROLL_MFA`), as for a new account.

**Why.** Enrollment proves control of the email address and knowledge of the password; recovery proves both again, and the waiting period gives the real owner time to cancel (ASVS V6.4.4, Level 2). Password reset continues to preserve MFA (ASVS V6.4.3).

**Why not.** Recovery approved by staff (the review's other default): staff would judge identity with no evidence beyond the email address, and become a social-engineering target. No recovery at all: a lost phone would lock a member out for good. An email link alone: whoever holds the mailbox takes the account, and ASVS 6.4.4 asks for enrollment-level proof.

**Revisit if.** Members can enroll a second factor (a passkey or a second authenticator), which makes the waiting period unnecessary, or the usability session shows 72 hours is too long.

**Where.** [`schema/v1.prisma`](schema/v1.prisma) (`RECOVER_FACTOR`, `AccountToken.notBefore`), [`schema/v1.constraints.sql`](schema/v1.constraints.sql); MINGROVE section 4; [`api/openapi.yaml`](api/openapi.yaml). **Evidence.** Harness check 13.

### D-05 — Session lifetimes

**Decision.** Member sessions: 7 days idle, 30 days absolute. Privileged sessions (moderator, administrator): 30 minutes idle, 8 hours absolute. Sensitive operations need authentication within the last 5 minutes. Caps stay at five member sessions and two privileged sessions per account.

**Why (risk analysis for ASVS V7.3.1 and V7.3.2).** Mingrove holds low-value social data for an invited audience. Every sign-in needs a password and a TOTP code, so a daily absolute limit would mean daily code entry for little gain. Sessions are server-side and revocable, members can see and revoke them, password change and factor recovery revoke them all, and sensitive actions require recent authentication. Privileged sessions carry moderation and administration powers and keep short limits.

**Why not.** Revision 1's one hour idle and 24 hours absolute: a code entry every day for low-value social data (review M13). Sessions that never expire: a stolen session would work indefinitely.

**Revisit if.** Mingrove holds more sensitive data, members ask for shorter sessions, or a session is stolen. Note (23 December 2026): the risk analysis above assumes an invited audience, but registration is open unless `DEMO_INVITES_REQUIRED` is set; the data is still low-value, so the limits stand, and a hosted deployment with open registration should check them again.

**Where.** MINGROVE section 4 (cookie table); PLAN section 6.2.

### D-07 — Client IP

**Decision.** The reference deployment has one proxy, Caddy, which overwrites `X-Forwarded-For` with the client address. The application uses the last `X-Forwarded-For` entry only when the TCP peer address is inside `TRUSTED_PROXY_CIDRS`; otherwise it uses the socket address. Startup fails if `TRUSTED_PROXY_CIDRS` is empty in a hosted environment. Tests send spoofed headers both directly and through the proxy.

**Why.** IP-based rate limits only work if the client address cannot be forged and every client is not the proxy (review M10).

**Why not.** Trusting the first `X-Forwarded-For` entry: the client sets it. A provider header such as `CF-Connecting-IP`: ties the app to one provider. A hop count without the address check: spoofable when the app is reached directly.

**Revisit if.** A second proxy hop is added in front of Caddy (a CDN), or the host sets its own client-address header.

**Where.** MINGROVE sections 4 and 9 (environment); PLAN section 6.6.

### D-08 — Breached-password screening

**Decision.** The password policy stays at 15–128 code points. Registration, password change and password reset reject:

- any password in a list built at a pinned commit of SecLists (MIT licence) from `Passwords/xato-net-10-million-passwords.txt`, keeping entries of 15 to 128 code points, stored as `data/breached-passwords.txt.gz` with its SHA-256 checked in CI; the first 3,000 policy-matching entries also satisfy ASVS V6.2.4;
- passwords equal to, or containing, the username, display name, email local part or "mingrove" (case-insensitive).

The check runs in memory; sign-up makes no third-party call.

**Why.** ASVS 6.2.4 asks for screening against breached passwords, and the review (L7) asked where the list comes from. An offline list keeps sign-up free of third-party calls.

**Why not.** A k-anonymity lookup service such as Have I Been Pwned: larger coverage, but every sign-up calls a third party, which must fail open or closed when it is down. Length rules alone: ASVS 6.2.4 asks for screening.

**Revisit if.** The pinned list ages (refresh it from a new SecLists commit with a new digest), or a hosted deployment can depend on an outside service.

**Where.** MINGROVE section 4 (credentials); PLAN section 6.1.

### D-21 — TOTP window

**Decision.** Only the current 30-second step is accepted, so a code is valid for at most 30 seconds (ASVS V6.5.5). The accepted step is stored in `lastAcceptedStep`, and a code for the same or an earlier step is refused. The enrollment page tells members to keep automatic time on their device.

**Why.** ASVS 6.5.5 limits a TOTP code's life to 30 seconds; the previous design accepted the previous step too (review L8).

**Why not.** Accepting the previous step as well: fewer failures from clock drift, but a code would live 60 seconds. Recording a deviation instead: it rules out a Level 2 claim.

**Revisit if.** Members fail sign-in because of clock drift (then a clearer message first, and passkeys later).

**Evidence.** `verify-native.mjs`: the current code passes, a previous-step code and a same-step replay fail.

## Data model, storage and privacy

### D-04 — Database provider

**Decision.** PostgreSQL 17 is the only database from M1 onwards: in Docker Compose for development and CI, and on the host for the demo. The full V1 reference schema is applied as the first migration in M1; tables are filled as their work packages arrive. The original SQLite database is never modified and is read only by the private import script, through Node's built-in `node:sqlite` with `readOnly: true`. No Prisma 7 SQLite adapter or smoke test is needed.

**Why.** The design depends on PostgreSQL behaviour (row locks, isolation, triggers, CHECK constraints), and the review (H5) found M1 planned on SQLite with no check. Building on one engine and running on another hides exactly the bugs that matter.

**Why not.** SQLite for M1, then PostgreSQL: two engines and rework, and D-01's locking cannot be tested on SQLite. A Prisma SQLite adapter for the import: one more dependency and smoke test, where Node's built-in `node:sqlite` reads the file read-only.

**Revisit if.** Never for the main database while D-01 holds. The import path goes when the original database is retired.

**Where.** MINGROVE section 8; PLAN sections 5 and 7.5.

### D-10 — Privacy-aware restore

**Decision.** The separate ledger database, `PrivacyClock` and `PrivacyOperation` are removed (the old SQL is kept in [`superseded/`](superseded/README.md)). Instead:

- **Journal.** A service that makes a privacy-relevant change appends a `PrivacyJournal` row in the same transaction, after the scope's lock is held. The row holds a scope key, a kind and a final-state payload of states and stable keys only, never member text. A row exists exactly when the change committed, and `seq` order within one scope is commit order.
- **Shipping.** The worker allocates unshipped rows (up to 1,000) to a `JournalSegment` in one transaction, then uploads the segment as NDJSON to a separate bucket with object lock (compliance mode, 40-day retention) and versioning. The worker's credentials for that bucket allow `PutObject` and `GetObject` only. Each segment carries the SHA-256 of the previous segment; `prevSha256` is unique, so the chain cannot fork. A failed upload is retried with byte-identical content. The shipper runs every 15 seconds; the alert threshold is 5 minutes of lag.
- **Restore.** After a point-in-time restore, with web and worker stopped, the operator runs `npm run privacy:reconcile`. It verifies the stored chain, imports segments newer than the restored head, replays the latest entry of each affected scope, revokes every session, account token and challenge, and moves the journal sequences past every imported value. Media references are then checked against the bucket. The service reopens only after the owner (or the administrator acting for the owner) signs off the restore checklist, which is recorded as an audit entry.
- **Failure.** If chain verification fails, reconciliation stops. The owner can approve reopening in read-only mode with all sessions revoked, after which members are asked to repeat any privacy action taken after the last verified segment.
- **Window.** Privacy changes committed in the last 60 seconds before an unrecoverable loss of the primary database can be lost together with the data they changed. The WAL archive timeout (D-17) and the shipping interval bound this window. It is published in the privacy notice.

**Why.** The two-phase ledger put a second database and a global lock in the path of every delete, block and mute, and any gap blocked service indefinitely (review H4). The journal needs no extra database, no cross-store protocol and no pending states.

**Why not.** Revision 1's independent ledger database: a second database and a global lock in every delete, block and mute, and any gap blocked service (review H4). No privacy replay: a restore would bring back deleted posts and lifted blocks. Event sourcing all data: a much larger change, where only privacy-relevant state needs replaying.

**Revisit if.** The restore drill (needed only if Mingrove is hosted) shows reconciliation too slow or too complex, or the host offers no write-once storage (I-14).

**Where.** [`schema/v1.prisma`](schema/v1.prisma), [`schema/v1.constraints.sql`](schema/v1.constraints.sql); MINGROVE section 6.5; PLAN sections 9.1 and 12; [`api/journal-segment.schema.json`](api/journal-segment.schema.json); reference code [`validation/scripts/lib/privacy-journal.mjs`](validation/scripts/lib/privacy-journal.mjs).

**Evidence.** Harness checks 16–18: atomicity and per-scope order; chained segments, a byte-identical retry after a failed upload and detection of a tampered segment; and a restore emulation that re-applies a block (removing follows), a post deletion, a staff hide, a suspension, an account purge, a profile reset and a credential reset, revokes sessions, advances the sequence and is idempotent.

### D-11 — Journal scope

**Decision.**

| Kind | Scope key | Written by | Payload | Replay |
| --- | --- | --- | --- | --- |
| `ACCOUNT_STATE` | `account:<identityKey>` | Deactivate, reactivate, deletion request and cancel, purge, suspend, unsuspend, role change | `{lifecycle, moderation, role, graceEndsAt?, purged?, by, actionId?}` | Restrictions always apply; a reactivation or cancellation applies only if the restored row is still restricted; `purged` runs the D-13 purge. |
| `CREDENTIALS_CHANGED` | `credentials:<identityKey>` | Password change or reset, MFA re-enrollment, recovery-code regeneration, factor recovery | `{reason, by}` | Unusable password hash, MFA enrollment and codes revoked, `authVersion` + 1: the member resets the password and enrolls again. |
| `PROFILE_CHANGED` | `profile:<identityKey>` | Username, display name, bio or avatar change | `{fields: [...], by}` (names only) | Listed fields reset: username to `restored_<id>` (a reserved prefix), display name to the username, bio to empty, avatar removed. |
| `BLOCK_STATE` | `block:<blockerKey>:<blockedKey>` | Block, unblock | `{blocked, by}` | Block inserted and both follows removed, or block removed. |
| `CONTENT_STATE` | `post:<resourceKey>` or `comment:<resourceKey>` | Delete, staff hide, staff restore; V2 edit | `{state: DELETED / HIDDEN / VISIBLE / EDITED, version?, by, actionId?}` | Row deleted or its moderation set; a V2 `EDITED` entry newer than the restored version hides the post until the author edits it again. |

Not journaled: mutes, likes, follows, bookmarks and notification preferences. They change presentation or are low-risk, and a restore that returns one of them does not expose anything the member removed. `by` is `member`, `staff` or `system`; `actionId` links a staff change to its audit row.

**Why.** A restore must not bring back what a member removed or restricted. Revision 1 missed profile text edits and journaled mutes, which only change presentation (review M8).

**Why not.** Journaling everything: a bigger journal and a longer restore, for changes whose return exposes nothing. Journaling deletions only: blocks, profile edits and staff restrictions could come back.

**Revisit if.** A feature lets members remove or restrict something whose return after a restore would expose them.

**Where.** MINGROVE section 6.5.

### D-12 — Community statistics

**Decision.** The eight original metrics keep their formulas, tokenizer, stop-word list and tie-break. They are computed over one population: eligible members (ACTIVE, CLEAR, verified email) and their visible content. Averages divide by eligible members. The word metric has no minimum frequency and is the same for every viewer. One SQL statement computes all eight; the worker stores the result in the single-row `StatisticsSnapshot` every `STATS_REFRESH_SECONDS` (60), and `GET /api/stats` reads that row and returns `computedAt`. Tests set the interval to 0, which computes on every read. The database must use a UTF-8 ctype (C.UTF-8 or en_US.UTF-8) so that `lower()` matches JavaScript for the characters that matter. Known difference: U+0130 (İ) lower-cases to two characters in JavaScript and one in PostgreSQL.

**Why.** On the standard dataset the single statement takes p50 763 ms and p95 803 ms on two vCPUs, above the 750 ms budget for a request, so it runs off the request path. Viewer-specific word counts had made the page uncacheable and changed the metric's meaning (review M1, M7). Community-level counts reveal no attribution: a word count says nothing about who wrote it.

**Why not.** Viewer-specific word counts with a recorded cost budget (the review's other option): the page cannot be cached and the metric's meaning changes. Computing per request: p95 803 ms, above the 750 ms budget. Dropping the word metric: the original project's eight statistics are a requirement to preserve.

**Revisit if.** The community grows until a 60-second-old snapshot misleads, or the statement outgrows the worker's budget.

**Where.** [`schema/v1.prisma`](schema/v1.prisma) (`StatisticsSnapshot`, job kind `REFRESH_STATISTICS`); MINGROVE section 6.9; PLAN sections 5 and 9.6; reference [`validation/scripts/lib/statistics.mjs`](validation/scripts/lib/statistics.mjs). **Evidence.** Harness check 19 compares the SQL with the original JavaScript word metric on tricky input and shows hidden and suspended content excluded.

### D-14 — Export archive

**Decision.** `mingrove-export-<date>.zip` contains `manifest.json` (schema [`api/export-manifest.schema.json`](api/export-manifest.schema.json)), `account.json`, `posts.json`, `comments.json`, `likes.json`, `relationships.json` (follows, followers, blocks, mutes), and `media/` with the member's own avatar and post images in WebP. V2 adds `bookmarks.json` and `notification-preferences.json`. Other members appear only as `{id, username}`. The manifest lists every file with its byte size, SHA-256 and record count. Limit: 100 MiB per archive; an account above it gets `EXPORT_TOO_LARGE` and an administrator can raise its limit once.

**Why.** Members' right to their data needs an archive that a person and a program can both read, and the review (M6) found the export format unspecified.

**Why not.** JSON without media: incomplete. Per-item downloads: no single archive to keep. Considered later: ActivityStreams 2.0, which other social software can import, but a larger mapping than this project needs.

**Revisit if.** Members want to move their data to another network (then ActivityStreams), or ordinary accounts approach the 100 MiB limit.

### D-15 — Staff account search and administrator bootstrap

**Decision.**

- **Search.** `GET /api/admin/users?q=` lets moderators and administrators find accounts by handle or display-name prefix (2–80 characters, cursor pages of up to 50). Results use the staff account status shape and never include email. Every search writes an `ACCOUNT_LOOKUP` audit row with the actor and the result count, but not the query text. Rate limit: 60 searches per staff member per hour.
- **Bootstrap.** `npm run admin:provision -- --email <address>` runs on the host with the migration database credentials. It promotes an existing account that is ACTIVE, verified and MFA-enrolled to ADMIN, refuses if any administrator already exists, revokes that account's sessions so the new role applies at the next sign-in, and writes an `ADMIN_BOOTSTRAP` audit row. It never creates an account or handles a password: the operator first registers through the normal invite flow. Authentication is possession of host access and the migration credentials.

**Why.** Staff could only find an account by its ID, and the administrator bootstrap had no stated authentication (review M6, L6).

**Why not.** Search by email: shows members' addresses to moderators. A seeded administrator password or an open admin sign-up: a standing credential. A first-run web setup page: a race on a freshly started instance.

**Revisit if.** Staff need to search other fields, or more than one administrator must be created without host access.

**Where.** MINGROVE sections 5 and 6.4; PLAN section 9.3; [`api/openapi.yaml`](api/openapi.yaml) (`searchAccounts`).

### D-16 — Media delivery and decoding

**Decision.** `GET /api/media/{id}` sends `Cache-Control: private, max-age=300, must-revalidate` and a strong ETag (the variant checksum), and answers `If-None-Match` with 304 after the authorization check. A block, deletion or hide takes effect on the next request; a copy already in a browser's cache may show for up to five minutes, which is stated in the privacy notice. Each web container decodes at most two images at a time (a semaphore), with `sharp.concurrency(1)`, `sharp.cache(false)` and the 20-megapixel input limit. Containers get at least 1 GiB of memory. M2 measures peak memory with a 20-megapixel test image and adjusts these numbers.

**Why.** Every image passes through an authorized route, and with `no-store` browsers fetched it again on every view; four 20-megapixel decodes had no memory budget (review M11).

**Why not.** Public or signed bucket URLs: faster and cheaper, but a block or deletion would not take effect until the URL expires, and visibility could not be checked per request. `no-store`: every view downloads the image again against a metered egress plan. More concurrent decodes: no measured memory budget.

**Revisit if.** Mingrove is hosted behind a CDN, or peak decode memory is measured again and differs.

### D-17 — Reference deployment

**Status.** Reference only since 22 December 2026: Mingrove has no hosted deployment (D-33).

**Decision.** One Linux VM (2 vCPU, 4 GiB RAM, 40 GiB disk) runs Docker Compose:

| Service | Role |
| --- | --- |
| `caddy` | TLS, HSTS, the only trusted proxy, streaming for SSE |
| `web` | Next.js production server (V2 test: two replicas) |
| `worker` | Same image, `npm run worker`: jobs, journal shipping every 15 s, statistics every 60 s, hourly retention |
| `postgres` | PostgreSQL 17 with WAL-G: `archive_timeout = 60`, daily base backup, 35-day retention |

Object storage is a managed S3-compatible service with two buckets: `media` (private, versioned) and `journal` (object lock, separate key). Email uses a transactional SMTP provider. The vendor is chosen at M6 from this capability list: VM with Docker, S3-compatible storage with object lock, SMTP with a sending domain, and a monthly cost inside the approved worksheet. Recovery targets stay RPO 1 hour and RTO 2 hours; the design delivers a recovery point of about one minute.

**Why.** The review (H7) found hosting undecided although SSE, scheduled work, point-in-time recovery and proxy trust depend on it. One VM with Docker Compose meets all four with the fewest moving parts.

**Why not.** A platform as a service: simpler to run, but free tiers sleep, cap background workers and expire databases, and long-lived SSE and a worker usually cost extra. Kubernetes: far beyond a 100-member community. Serverless functions: no long-lived connections for SSE and no worker loop.

**Revisit if.** Revisit together with D-33 if Mingrove is ever hosted.

**Where.** MINGROVE section 9; PLAN section 12.

### D-18 — Email change

**Decision.** Not offered in V1. A member who needs another address exports the data, deletes the account and registers again. Support copy says so. A verified two-address flow can be added later without schema changes beyond a new token purpose.

**Why.** Email is the sign-in identifier and the recovery channel, so a safe change needs both addresses verified; the review (L3) asked for either that or a stated exclusion.

**Why not.** An unverified change: a takeover path (change the email, then reset the password). A verified two-address flow now: more work than V1 needs.

**Revisit if.** Members ask for it, or members stay long enough for addresses to change.

### D-23 — V2 notification streams

**Decision.** Server-sent events are served by the `web` containers behind Caddy, with response buffering turned off for `/api/notifications/stream`. Each container holds one PostgreSQL `LISTEN` connection and forwards a content-free `inbox.changed` event to its own connected recipients after a notification commits. Limits are counted in memory per container: three streams per member and 150 in total, with 429 beyond that. Heartbeats go out every 15 seconds, and each heartbeat and signal rechecks the session. The V2 multi-instance test runs two `web` replicas behind Caddy and measures delivery p95 against the 2-second target.

**Why.** Live notifications need a push channel, and the review (item 21) asked where SSE runs and how it reaches members connected to other containers.

**Why not.** WebSockets: two-way and more machinery, where the app only signals one way. Polling: slow or wasteful at a 2-second target. A hosted push service: a third party and a cost. Content in the stream: it would bypass the visibility checks, so the stream says only "inbox changed" and the client fetches.

**Revisit if.** Two-way real-time features appear (chat), or one container holds more than about 150 streams.

**Where.** MINGROVE section 6.8; PLAN section 9.5; [`api/openapi.yaml`](api/openapi.yaml) (`notificationStream`).

### D-24 — Legacy import mapping

**Decision.**

| Field | Rule |
| --- | --- |
| `username` | Lower-cased original if it then matches `^[a-z0-9_]{3,30}$` and is unique; otherwise `legacy_<id>`. A later ID loses a case collision. |
| `displayName` | The original username, trimmed, cut to 60 code points. |
| `email` | Trimmed and lower-cased; a collision stops the import for manual review. |
| Password | Never imported. Each rehearsal account gets a new random password hash and stays in a private fixture set. |
| Avatar and post images | Only `data:image/png`, `data:image/jpeg` or `data:image/webp` base64 values within the original limits go through the media pipeline. Any other value (for example an external URL) is dropped and listed in the report. |
| IDs and timestamps | Kept; sequences reset afterwards. |

Every changed handle, dropped image and rejected row appears in the private import report.

**Why.** The original schema has no display name and allowed handles the new rules reject, so the import needs written rules (review L4).

**Why not.** Rejecting accounts that break the new rules: their content would be lost. Keeping handles as they were: they would break the handle rules and uniqueness. Importing passwords: the original app stored them in plaintext (the prototype's as-built design, data model), so every one of them must be treated as exposed.

**Revisit if.** A real community is imported rather than a rehearsal (then members need invitations and a password reset instead of fixture accounts).

### D-25 — V2 keys without identities

**Decision.** `ActivityEvent` has no event key: events are inserted in the same transaction as their change, so they need no deduplication. `Notification.dedupeKey` names the source row only (`like:<Like.id>`, `comment:<Comment.id>`, `follow:<Follow.id>`), enforced by a CHECK.

**Why.** Identity keys inside dedupe keys could re-link de-identified events to a deleted account (review L5).

**Why not.** Hashing the identity into the key: still linkable by anyone with the hash input. Keeping event keys and scrubbing them later: a window in which they link.

**Revisit if.** An outside consumer needs to deduplicate events delivered more than once.

**Evidence.** `verify-v2.mjs`: an identity-bearing key is rejected; the event key column is absent.

## Delivery

### D-09 — Prisma engine supply

**Decision.** The image build runs `prisma --version` after `npm ci`, which downloads and checksum-verifies the schema engine into a cached layer, so a deploy never downloads an engine. CI caches `node_modules/@prisma/engines` keyed on the lockfile hash. Where the default engine host is blocked, `PRISMA_ENGINES_MIRROR` points to an internal mirror. Migrations that contain PL/pgSQL run only through `prisma migrate deploy` (native engine), never through a driver adapter, which mis-parses `$$` bodies.

**Why.** With the engine host blocked every migrate command failed (review M4); a deploy should not depend on a download.

**Why not.** Downloading the engine at deploy time: a deploy fails when the host is blocked (review M4). A driver adapter for migrations: it mis-parses `$$` bodies. Another migration tool (Flyway, dbmate): a second toolchain beside Prisma.

**Revisit if.** Prisma ships the schema engine without a download, or drops it.

### D-19 — Effort and staffing

**Decision.** Estimates are ideal working days for one developer, including tests and documentation for each package:

| Release | Work packages | Ideal days | With 20% contingency |
| --- | --- | --- | --- |
| V1.0 | WP0–WP16 | 100 | 120 |
| V2.0 | WP17–WP22 | 30 | 36 |

At about 20 focused hours a week (2.5 ideal days), V1.0 takes roughly 48 weeks; at full time, about 24 weeks. If that is too long, the largest cuts that keep the V1 security and privacy goals are: invites and feature controls replaced by environment flags (−4 days), exports without media files (−2 days), and staff account search deferred (−1 day).

**Why.** The scope was very large and had no effort or staffing basis (review H6).

**Why not.** No estimate (review H6). Cutting scope before estimating: nothing to say what to cut.

**Revisit if.** Actual effort per work package differs from the estimate by more than the contingency. For the record: V1 and V2 were built and committed on 22 December 2026 with an AI coding assistant, so these estimates, which describe one human developer, were never used as the plan.

**Where.** MINGROVE section 10 (per-package estimates); PLAN section 14.

### D-22 — Feature-control keys

**Decision.** V1: `REGISTRATION` (invite redemption), `INVITES` (issuing invites), `UPLOADS`, `EXPORTS`. V2 adds `SEARCH`, `NOTIFICATIONS_STREAM`, `ANALYTICS`. Each key also has a deployment flag `EMERGENCY_PAUSE_<KEY>`, which wins over the database. Account security, privacy requests and recovery can never be paused.

**Why.** Operators need to stop a risky feature without a deploy, and the review (L7) asked which keys exist.

**Why not.** One global maintenance switch: pauses everything for one problem. A flag per route: too many to reason about in an incident. Pausable account security, privacy requests or recovery: members must always be able to protect themselves and leave.

**Revisit if.** A feature with its own abuse or cost risk is added; it gets a key. Note (23 December 2026): "invite redemption" above assumed that every account came from an invitation. `REGISTRATION` gates `POST /api/auth/register` as a whole, so pausing it stops every new account, invited or not, and registration is open unless `DEMO_INVITES_REQUIRED` is set (P-036).

### D-26 — Load testing

**Decision.** k6 (pinned version) scripts live in `tests/performance/`. The standard run uses 25 virtual users for 10 minutes against the standard dataset on the reference VM size, with this mix: feed 40%, post detail 15%, profile 10%, people search 5%, like or unlike 10%, follow or unfollow 5%, comment 5%, post 5%, statistics 3%, media 2%. Targets are unchanged (MINGROVE section 9).

**Why.** Targets mean nothing without a fixed, repeatable request mix (review M5, performance).

**Why not.** Timing pages by hand: not repeatable. Gatling or Locust: capable tools, but k6 scripts are JavaScript like the app. As it turned out, k6 could not be installed where the tests ran, so a Node.js twin of the script with the same mix produced the results (docs/performance).

**Revisit if.** The reference VM exists (run there), or new features change the request mix.

### D-29 — Work-package order

**Decision.** CI, Compose and the test tools come first (WP1, M0). The platform core (configuration, typed API wrapper, error mapper, transaction helper, PostgreSQL schema) comes before the auth services (WP2 before WP3). The privacy journal and worker are one package in M2 (WP7), before the lifecycle, safety and moderation packages that write journal entries. The full table, with dependencies, estimates and exit criteria, is in MINGROVE section 10.

**Why.** The review (H5) found the work-package order contradicting itself.

**Why not.** The revision-1 order, with CI in M6 and the core after the services that need it: it contradicted itself and forced rework (review H5).

**Revisit if.** Work on a V3 is planned.

### D-30 — ASVS levels

**Decision.** The mappings to ASVS 5.2.4 (per-user file quota) and 5.2.6 (pixel-flood rejection) stay, labelled Level 3 and beyond the Level 2 target. The release claims Level 2 only when every applicable Level 1 and Level 2 requirement (70 + 183 = 253 in v5.0.0) is verified.

**Why.** In the pinned ASVS 5.0 catalog, 5.2.4 and 5.2.6 are Level 3 (review L2); calling them Level 2 would misstate the target.

**Why not.** Dropping the two mappings: they document real controls. Claiming Level 3: most Level 3 requirements were never assessed.

**Revisit if.** The target level changes.

### D-31 — V2 details

**Decision.**

- **Analytics events.** `ActivityEvent` kinds are fixed in [`schema/v2.prisma`](schema/v2.prisma). Trends count events by UTC day and display them in the viewer's time zone. "Active members" in a bucket are distinct eligible actors with at least one `POST_CREATED`, `COMMENT_CREATED`, `LIKE_ADDED` or `FOLLOW_ADDED` event. Events are kept 180 days; daily aggregates without member links are kept 24 months.
- **Moderation scope.** V2 adds `IN_REVIEW` with an assigned reviewer, queue filters (state, target kind, reason, age) and a report history on each account page. No appeals or automated detection.
- **Localization.** Not part of V2.0. V1 keeps every user-facing string in one module per page so a later locale can be added without restructuring.
- **Milestones.** V2-M1: WP17–WP18; V2-M2: WP19; V2-M3: WP20; V2-M4: WP21–WP22.

**Why.** V2's packages needed definitions before they started (review item 21).

**Why not.** Appeals and automated detection in V2: larger than V2's 30 days, and detection needs data Mingrove does not have. Localization in V2.0: no requirement asked for it, and strings already live in one module per page.

**Revisit if.** Members dispute moderation decisions; since D-36 they are told the reason, which makes a dispute possible (then appeals). Members who prefer another language, such as Arabic, join (then localization).

### D-32 — Interface details left open in revision 1

**Decision.** Icons come from Lucide (`lucide-react`, ISC licence), 20 px in controls and 24 px in navigation, always with a text label or `aria-label`. User-facing error messages are fixed per error code in MINGROVE section 7. Every list and form uses the state set in MINGROVE section 7 (loading, empty, error, unauthorized, unavailable).

**Why.** Without them, each page would choose its own icons, error wording and loading states (milestone M3 gap).

**Why not.** An icon font: weaker accessibility and an extra download. Error messages written page by page: inconsistent wording for the same error.

**Revisit if.** The design system changes; I-15 kept these choices.

### D-27 — Control-border colour

**Decision.** A new token, "Control border", is used for text fields, checkboxes, toggles and other control outlines: light `#74877D` (3.54:1 on the background, 3.82:1 on cards), dark `#748F82` (5.07:1 on the background, 4.38:1 on cards). "Subtle divider" keeps its colours for decorative separators only. The "Tidewater" design (I-15) keeps the token with new values: light `#7E8F85` (3.07:1 on the background, 3.41:1 on cards), dark `#6F887C` (4.71:1 and 4.26:1).

**Why.** The old border measured 1.36–1.46:1 (light) and 2.52–2.92:1 (dark), below the 3:1 required for controls by WCAG 2.2 SC 1.4.11.

**Why not.** Darkening the decorative divider everywhere: heavier lines where nothing needs them. Relying on focus rings: a control must be recognizable before it has focus.

**Revisit if.** WCAG changes its non-text contrast rule, or the palette changes again (measure both themes on the background and on cards, as here).

## Implementation findings — revision 3

Recorded on 22 December 2026 while implementing V1 and V2 on the `implementation` branch, merged into `main` the same day (pull request #1). Each finding is either a correction the design needed to work as written, or a detail the design left to the implementer.

| ID | Finding | Affects |
| --- | --- | --- |
| I-01 | Contract revision 3 (`1.0.0-design.3`) | API contract |
| I-02 | Pre-authentication origin failures answer `VALIDATION_ERROR` | Contract, D-07 |
| I-03 | `X-Requested-With: mingrove` on every client request | MINGROVE section 4 |
| I-04 | "Sign everyone out" keeps the acting administrator's session | D-15, contract |
| I-05 | 24-month analytics aggregates deferred | D-31 |
| I-06 | Recovery codes carry 120 bits | MINGROVE section 4, ASVS 6.5.2 |
| I-07 | A node-postgres migration path for engine-less machines | D-09 |
| I-08 | Least-privilege database roles | D-17, PLAN section 12 |
| I-09 | Pages answer GET and HEAD only | MINGROVE section 4 |
| I-10 | Logout sends `Clear-Site-Data: "cache"` | ASVS 14.3.1 |
| I-11 | Readiness also checks that the build's migrations are applied | PLAN section 12 |
| I-12 | Three ASVS requirements need owner decisions | ASVS matrix |
| I-13 | The migration image carries OpenSSL for the schema engine | D-09, PLAN section 12 |
| I-14 | `JOURNAL_OBJECT_LOCK`: write-once retention, required when hosted | D-10 |
| I-15 | The "Tidewater" visual design | D-27, D-32, MINGROVE section 7 |

### I-01 — Contract revision 3

**Finding.** The revision-2 contract could not validate real responses. (1) Schemas composed with `allOf` over closed objects (`additionalProperties: false`) reject every instance, because each branch forbids the other branch's properties; `PostImage`, `MemberProfile`, `OwnProfile`, `OwnAccount` and `StagedAssetDto` are now flattened. (2) `VALIDATION_ERROR` was missing from many operations although every operation validates input; it is now declared on every operation except the infrastructure probes, and `413 PAYLOAD_TOO_LARGE` and `415 UNSUPPORTED_MEDIA` on every operation with a body. (3) The documented "repeat returns the open item" answers had no status: `requestDeletion`, `requestExport` and `createReport` declare `200` beside their `202`/`201`. (4) Search results used `oneOf` over two list shapes, which an empty page matches twice; it is `anyOf`.

**Why not.** Open objects (`additionalProperties: true`): composed instances would pass, but so would leaked fields, and the closed contract is what catches personal data in responses (threat T10). Considered later: `unevaluatedProperties: false` (JSON Schema 2019-09 and later) keeps `allOf` closed; flattening was chosen because every tool in the chain handles it.

**Revisit if.** Every validator and generator in use supports `unevaluatedProperties`, and the duplication in flattened schemas starts to drift.

**Where.** `design/api/build_openapi.py`, `design/api/openapi.yaml`, `lib/api/contract.generated.ts`. **Evidence.** Every integration-test response is validated against the contract (`tests/setup/contract.ts`).

### I-02 — Pre-authentication origin failures

**Finding.** The contract listed no error for a pre-authentication POST with a missing or foreign `Origin`. Such requests answer `400 VALIDATION_ERROR` with `fields.request`, which every operation already declares, rather than a new code.

**Why not.** A new error code: every client and the contract would need it, for a request a browser never sends in normal use.

**Revisit if.** A client needs to tell an origin failure apart from a field error.

**Evidence.** `tests/integration/auth.test.ts` ("needs the trusted origin and the application header on pre-authentication posts").

### I-03 — Application header

**Finding.** Pre-authentication POSTs also require `X-Requested-With: mingrove`, which a cross-site form cannot send. The browser client sends it on every request, so the check never depends on the page.

**Why not.** SameSite cookies alone: a pre-authentication request has no session cookie to protect it. A pre-authentication CSRF token: one more round trip on every sign-in.

**Revisit if.** A non-browser client (a mobile app) is added; it must send the header too.

### I-04 — Revoking every session

**Finding.** `POST /api/admin/sessions/revoke` with `all: true` revokes every session except the acting administrator's, who would otherwise be signed out in the middle of an incident. The administrator signs out separately if needed.

**Why not.** Revoking the acting administrator too: signed out in the middle of an incident. An option to include oneself: one more choice under stress.

**Revisit if.** An incident shows the administrator's own session was compromised (the runbook has them sign out separately).

### I-05 — Analytics aggregates

**Finding.** D-31 keeps daily aggregates without member links for 24 months. The analytics ranges are 7, 30 and 90 days, inside the 180-day event retention, so V2.0 reads events directly and stores no aggregate table. Longer ranges would need the aggregate table first; it is deferred until a range beyond 180 days is required.

**Why not.** Building the 24-month aggregate table now: nothing reads it while no range exceeds 180 days.

**Revisit if.** A range beyond 180 days is required.

### I-06 — Recovery code length

**Finding.** OWASP ASVS 5.0 (6.5.2) allows storing a lookup secret as a plain hash only if it has at least 112 bits of entropy. Codes are 24 characters from a 32-symbol alphabet (120 bits), shown as six groups of four, and stored as SHA-256 digests.

**Why not.** Shorter codes stored with a slow hash, which ASVS also allows: verifying ten candidate codes with Argon2 is slow at sign-in. Longer codes: more to type for no requirement.

**Revisit if.** ASVS changes its entropy bound for lookup secrets.

**Evidence.** `tests/unit/mfa-and-passwords.test.ts`.

### I-07 — Migration paths

**Finding.** D-09 stands for CI and releases: migrations run through `prisma migrate deploy`. Machines that cannot download the schema engine use `scripts/dev/apply-migrations.mjs`, which runs each `migration.sql` through node-postgres (the simple query protocol, so `$$` bodies are intact; it is not a Prisma driver adapter) and records `_prisma_migrations` exactly as the CLI does. CI applies the migrations both ways to empty databases and compares `pg_dump --schema-only` output; any difference fails the build.

**Why not.** Requiring the engine everywhere: some machines cannot download it. The driver adapter: it mis-parses `$$` bodies (D-09).

**Revisit if.** Prisma ships the engine without a download; then the SQL path and its CI comparison can go.

### I-08 — Database roles

**Finding.** The hosted database has two login roles (`deploy/postgres/roles.sql`): `mingrove_migrate` owns the schema and is used only by the release job; `mingrove_app`, used by the web and worker containers, has data privileges and no DDL. CI creates the roles, migrates as the owner, seeds as the application role and checks that DDL is refused.

**Why not.** One superuser role: any SQL injection could change the schema. Separate roles for web and worker: more credentials for little gain at this size.

**Revisit if.** The worker needs privileges the web app must not have; then split the application role.

### I-09 — Page methods

**Finding.** Next.js rendered pages for any method (a `PUT /login` returned the page, `TRACE` failed with 500). The page proxy now answers `405` with `Allow: GET, HEAD` for every other method; Caddy refuses `TRACE` before it reaches the application.

**Why not.** Leaving methods to Caddy alone: the app would still misbehave when reached directly, as it is locally.

**Revisit if.** Pages start accepting form posts.

### I-10 — Signing out

**Finding.** Logout and "sign out everywhere" send `Clear-Site-Data: "cache"`, and the client clears its query cache only after navigating away, so no member request is sent without a session.

**Why not.** `Clear-Site-Data: "*"`: would also clear preferences kept in the browser, such as the theme; the cache is what can hold member data. Clearing the query cache before navigating: requests still in flight would go out without a session.

**Revisit if.** Member data is ever kept in browser storage; then clear `"storage"` too.

### I-11 — Readiness

**Finding.** `/api/health/ready` also fails while any migration shipped with the running build is missing from `_prisma_migrations`, so a new image never serves traffic on an old schema.

**Why not.** Checking only that the database answers: a new image could serve traffic on an old schema.

**Revisit if.** Migrations become expand-and-contract with old and new code running together; then readiness must accept the previous schema too.

### I-12 — Owner decisions from the ASVS review

**Finding.** The Level 1 and 2 review (`docs/security/asvs-matrix.csv`) found three requirements the reference deployment does not meet: 5.4.3 (antivirus scanning of uploads; images are fully re-encoded instead), and 12.3.1 and 12.3.3 (no TLS on the internal hops of the single-VM deployment). Each needs an owner decision: implement, or record a risk acceptance, which by PLAN section 6.0 rules out a Level 2 claim. They are listed in `docs/security/threat-model.md` section 4.

**Why not.** Scanning uploads with antivirus now: one more service for re-encoded images, with nothing hosted. TLS between containers on one host: certificates to run on a private network.

**Revisit if.** A hosted deployment is planned (D-33): each of the three needs its decision first (problem P-029).

### I-13 — Migration image

**Finding.** The slim Node.js base image has no system OpenSSL. Prisma then cannot detect a libssl version, falls back to the schema engine built for OpenSSL 1.1, and that engine cannot load on Debian bookworm, so `prisma migrate deploy` in the migration image would have failed, both in the local `docker compose up` and in a release job. Found in the first CI build log. The `migrate` target installs `openssl` and `ca-certificates`, fails the build unless an OpenSSL 3 engine is the one selected (x86-64 or arm64), and carries only the CLI, schema and migrations. CI now starts all three images as production runs them (`scripts/ci/image-smoke.sh`): the database image initialises with the roles of I-08, the migration image applies every migration as `mingrove_migrate` and a second run is a no-op, the web container reports ready as `mingrove_app`, and the worker heartbeats.

**Why not.** The full Node.js image instead of slim: larger and more to patch. Pinning Prisma's binary targets: still needs a matching OpenSSL in the image.

**Revisit if.** The base image changes (distroless, or musl-based); the build-time check fails if the engine does.

### I-14 — Object lock on the journal bucket

**Finding.** D-10 ships each journal segment to a bucket with object lock in compliance mode, and the shipper always asked for 40-day retention on the upload. A bucket without object lock refuses such a request (SeaweedFS answers `InvalidRequest`), so on the local Docker stack the worker could never ship the journal; the local-stack test in CI found it. `JOURNAL_OBJECT_LOCK` (on by default) now decides whether the upload asks for retention. `compose.yaml` and `.env.example` turn it off for the local SeaweedFS bucket, the production compose sets it on, and the configuration refuses to start a hosted environment whose S3 journal has it off. Tests: `tests/unit/config.test.ts` and "object-lock retention" in `tests/integration/journal.test.ts`.

**Why not.** Never asking for retention: a hosted journal would lose its write-once protection. MinIO with object lock locally: another image and setup for a property the local stack does not need.

**Revisit if.** The local S3 server supports object lock, or someone proposes a hosted bucket without it (the configuration refuses).

### I-15 — The "Tidewater" visual design

**Change.** The interface now follows the owner-approved design canvas "Mingrove product design" (11 boards: home, profile, thread, sign-in, two-step setup, security, moderation, three mobile screens and the design language). The tokens live in `styles/globals.css` for light and dark; every text colour pair measures 4.5:1 or better, and the control border (D-27) measures 3.07:1 on the background and 3.41:1 on cards in light, 4.71:1 and 4.26:1 in dark. (Until 23 December this sentence said "3.4:1 in light and 4.3:1 in dark", mixing the two surfaces; problem P-023.) Headings use Bricolage Grotesque with its optical-size axis and text uses Instrument Sans, both self-hosted, so the CSP keeps `font-src 'self'`. Page structure, landmarks and accessible names are unchanged, so the end-to-end and axe checks apply as written. Two board details are left out because the API doesn't provide them: staff role badges beside names (public member data carries no role) and a weekly list of most used words (the statistics give one all-time word, D-12); the rail shows what `/api/stats` returns.

**Why not.** Keeping the revision-1 palette: the owner chose Tidewater on the design canvas. A ready-made component kit: it would replace hand-written CSS with its own markup and a large dependency for a small app.

**Revisit if.** The owner changes the design, or a token change fails a contrast measurement (axe in every view and the retired-colour check guard this).

## Decisions after the build — revision 4

Taken from 22 to 24 December 2026, after V1 and V2 were merged. D-33 and D-34 were recorded elsewhere when they were made (the status page, the README, the workflow) and are entered here on 23 December with their alternatives.

### D-33 — No hosted deployment for now

**Decision.** Mingrove runs locally under Docker Compose, as the README describes, and is not hosted. The reference deployment (D-17), its images and its runbooks stay in the repository, marked "reference only"; CI still builds the images and starts them as production would. Nothing is provisioned or published. Owner decision, 22 December 2026 ("no hosting is needed", later "no need for hosting for the moment").

**Why.** Nobody but the owner needs to use the app now. Hosting would add cost, an account to secure, operations (backups, restore drills, patching) and duties toward members' data, with no user who needs it.

**Why not.** Researched on 22 December: free plans that sleep after inactivity, expire their databases or leave out background workers; an always-free VM tier that needs a payment card and reclaims idle machines; small monthly credits on other platforms; and student credits (GitHub Student Developer Pack). Each could host a demo, and each adds an account, a budget and an operator. For showing the app to someone for an hour, a temporary tunnel to the local stack needs no hosting.

**Revisit if.** Someone other than the owner needs to use Mingrove, or a public demo is wanted for the owner's portfolio (Mingrove became a personal project on 23 December 2026; a recorded walkthrough, or a temporary tunnel to the local stack, may be enough). Before going live: decide the three ASVS rows of I-12 (P-029), run the restore and failure drills, and choose a host from D-17's capability list.

**Where.** [Status page](../docs/progress/STATUS.md), MINGROVE section 9, [deploy runbook](../docs/operations/deploy.md), threat model, ASVS summary.

### D-34 — One branch, and history kept

**Decision.** `main` is the only long-lived branch and always holds the latest work. Branches are merged with merge commits (pull request #1 kept all 24 commits of the build), `main` is never force-pushed or rewritten, and merged branches are deleted. Owner decision, 22 December 2026: "I want just the main to have the latest thing and that's it."

**Why.** One branch is all one maintainer needs. Merge commits keep every commit message on `main`, and those messages are where most root causes were first written down (P-027).

**Why not.** Squash merges: a tidier log, but each fix and its reason would disappear from `main`. Rebase merges: they change commit identities, which the problem log cites. A develop-and-release branch model (GitFlow): overhead for one maintainer with no releases to maintain.

**Revisit if.** Several people work in parallel, or a release needs maintenance while `main` moves on.

**Where.** CI runs on pushes to `main` and on pull requests; `npm run docs:check` fails if a workflow runs on pushes to any other branch. The owner deleted the merged `implementation` branch on 23 December 2026, so `main` is the only branch.

### D-35 — The operating principles and their mechanisms

**Decision.** The nine principles in [PRINCIPLES.md](../PRINCIPLES.md) apply to every part of Mingrove through these mechanisms: the [problem log](../docs/problems/LOG.md), where a problem closes only with a guard and repeats are counted; **Why not** and **Revisit if** on every decision; [CHANGELOG.md](../CHANGELOG.md) in the Keep a Changelog format; measures counted from the repository, with budgets that fail CI and a history recorded at milestones ([docs/metrics](../docs/metrics/scorecard.md)); document checks in CI (`scripts/ci/docs-check.mjs`); a pull-request template that walks the loop; and a dated [principles review](../docs/review/principles-review-2026-12-23.md). Owner direction, 23 December 2026.

**Why.** P-027: lessons lived in commit messages and one was learned twice (P-011), decisions did not say which alternatives lost, there was no changelog, and measures had no history.

**Why not.** An issue tracker as the record of problems: it lives outside the repository and its history, so GitHub issues are kept for reporting (a problem form) and each problem is copied into the log. A full postmortem document per problem: too heavy for most; each log entry is a short blameless postmortem. One file per decision, as MADR usually lays them out: about fifty files to keep in step, where one file with an index stays searchable; the fields follow MADR. Dashboards of DORA measures: Mingrove has no deployments to measure, and the measures are meant for reflection. Writing the principles down without mechanisms: principles nobody is reminded of are not followed.

**Revisit if.** Keeping the record costs more than it returns (entries go stale or get skipped), or several people join, when one file per decision and an issue workflow may fit better.

### D-36 — Members are told when staff act on their content or account

**Decision.** Hiding or restoring a member's post or reply, and suspending or reinstating the account, queue a `MODERATION_NOTICE` email in the same transaction as the action. At send time the worker reads the audit row and states the action, its time, the member's own text (at most 120 code points) and the reason staff recorded. The notice names neither the moderator nor any reporter, and the staff forms say that the member will read the reason. Repeating the current state, and role changes, send nothing. MINGROVE section 6.4.

**Why.** P-024 and principle 6: staff already had to give a reason for every action, but only staff could read it, so a hidden post simply vanished for its author. Telling the affected member what happened and why is the "Notice" of the Santa Clara Principles. Read at send time, the notice is never sent for content the member has since deleted, and it reaches a suspended member who can no longer use the app.

**Why not.** An in-app notification: notification rows need a member as their actor and are filtered out once their post is hidden, so an actorless notice would change the data model, the contract and the stream, which is more than the need. A label on the hidden post for its author: every feed and profile query filters hidden content, and showing it to its author alone touches all of them. Naming the moderator: it exposes staff to pressure, and the Santa Clara Principles do not ask for it. Telling the reporter the outcome too: useful, but outside P-024; left for later.

**Revisit if.** Members dispute decisions (then appeals, which D-31 left out), notices bounce or go unread (then an in-app notice), or reporters ask what happened to their reports.

**Where.** `lib/server/moderation/notices.ts`, `lib/server/mail/templates.ts`, `lib/server/worker/email.ts`; threat model T18. **Evidence.** `tests/integration/moderation.test.ts` ("moderation notices (D-36)"); `tests/unit/email-and-routing.test.ts`.

### D-37 — Every report decision carries a reason

**Decision.** Resolving or dismissing a report requires a `resolutionNote` of 1 to 300 characters, in the API and in the contract (revision `1.0.0-design.4`); taking a report into review does not. The note is kept with the report and in the audit log.

**Why.** P-025: MINGROVE section 6.4 already said the queue records the reason, every other staff decision required one, and principle 4 asks for it.

**Why not.** A note for dismissals only: resolutions usually follow a hide or a suspension that has its own reason, but not always, and a rule with exceptions is harder to follow. A fixed list of reasons: cleaner counts, but it loses the specific why; it can be added beside the note later.

**Revisit if.** Staff find the extra note slows the queue (then prefill it from the linked action's reason), or reporting needs categories (add fixed reasons beside the note).

**Where.** `pages/api/admin/reports/[id].ts`, `design/api/build_openapi.py` (`reviewReport`). **Evidence.** `tests/integration/moderation.test.ts` ("needs a note to resolve or dismiss"); `tests/e2e/staff.spec.ts`.

### D-38 — The README's Docker stack is tested on arm64

**Decision.** A CI job runs `scripts/ci/local-stack.sh` on GitHub's `ubuntu-24.04-arm` runner: the same linux/arm64 containers that Docker Desktop runs on an Apple-silicon Mac.

**Why.** P-026: without hosting (D-33), the README stack on the owner's computer is Mingrove's main platform, and CI proved it only on x86-64. The P-014 fix and every native module (sharp, Argon2, the Prisma engine, Next.js SWC) had never run on arm64.

**Why not.** Emulating arm64 with QEMU on an x86-64 runner: several times slower, and emulation can hide or invent native-module problems. A macOS runner: GitHub's macOS runners do not provide Docker, and a Mac runs these containers as linux/arm64 anyway. Trusting the code reading behind P-014: that is how it went unproven.

**Revisit if.** GitHub's arm64 runners stop being available to private repositories, or the owner's computer changes architecture.

**Where.** `.github/workflows/ci.yml` (job `arm64`).

### D-39 — History covers our work, never more of members' data than they choose

**Decision.** "Full history" (principle 3) covers the work on Mingrove: code, decisions, problems, changes, measures, and the audit log of staff actions. It never overrides members' privacy: deleting an account purges the member's content and personal data (D-13); the privacy journal holds states and keys, never member text (D-10); audit records are pseudonymised after deletion and kept 365 days; notifications and activity events are kept 180 days (threat model section 2).

**Why.** Principles 3 and 6 meet members' privacy here. The privacy design (D-10, D-11, D-13) is a requirement, and members' trust depends on deletion being real.

**Why not.** Keeping everything for good: it contradicts the privacy design and the storage-limitation principle of data-protection law. Keeping members' content in exports or backups beyond their retention: a restore replays deletions (D-10) so that a deleted post stays deleted.

**Revisit if.** A legal obligation requires keeping staff actions longer, or members ask to keep their own history after deleting their account (the answer is an export, not longer retention).

### D-40 — The public repository starts a fresh history; the history before it stays private

**Decision.** Mingrove is published as a personal project in a new public repository, `mingrove`, whose history starts on 23 December 2026 with the current project. The development history before it, from the original prototype through V1, V2 and the principles work, stays complete in the private repository `mingrove-history`, which is frozen. Commit hashes, CI runs and links in the records written before that day refer to the private history. The prototype's code, notes, screenshots and as-built design, the archived design revision 1 and the scripts that characterised the prototype are not in the public repository. D-34 holds for both repositories: `main` is the only branch and is never rewritten.

**Why.** The owner publishes Mingrove as a personal project and keeps the material from its origin private.

**Why not.** Making the existing repository public: its history shows that material. Rewriting the existing history to remove it: it would replace the real record with an edited one, and D-34 forbids rewriting `main`. Squashing the existing repository into one commit: the record would be lost unless kept elsewhere, which is what this decision does, without rewriting anything.

**Revisit if.** The owner decides to publish the earlier history, or a question can only be answered from it (it stays available privately).

**Where.** README, status page, changelog, `PRINCIPLES.md`, the detailed design's references, the security policy and the problem-log introduction. `scripts/ci/docs-check.mjs` fails if a term from the private origin appears in the repository (the terms are stored as hashes, so the check does not publish them).

### D-41 — The MIT licence

**Decision.** Mingrove's own code and documents are released under the MIT licence (`LICENSE`). Third-party material keeps its licence (README, credits).

**Why.** The owner's choice for a portfolio project: anyone may read and reuse the code with credit.

**Why not.** No licence (all rights reserved): people could read the code but not reuse any of it. Apache 2.0: its patent grant adds little to a project with no patents and is longer to read. A copyleft licence such as the GPL: it would bind anyone who reuses a part to release their own code.

**Revisit if.** Other people contribute code, or a dependency's licence conflicts with MIT.

### D-42 — The architecture figure uses the interface's colour tokens and typefaces

**Decision.** The architecture figure is drawn in the interface's visual language. Its colours are the light theme's tokens, read from `styles/globals.css` each time the figure is generated (`source/tokens.py`); fills and borders that have no token are mixed from tokens, and `views.py` picks no colour by hand. Its text is set in the interface's typefaces, Instrument Sans for text and Bricolage Grotesque for names and headings, built from the font files the app ships (`source/fonts.py`). Its parts are drawn like the interface's components: white cards with hairline borders and soft shadows on the paper background, round tone badges, pill-shaped chips, letter-spaced capital labels for sections, and PostgreSQL as the dark panel. Owner decision, 24 December 2026: the figure should look like the product's interface.

**Why.** The figure is the first picture in the README, above screenshots of the interface, and in its own slate palette and Inter it looked like a different product. Reading the tokens, rather than copying their values, keeps the figure in step with the interface when the tokens change: tokens in one place (PRINCIPLES.md).

**Why not.** Keeping the figure's own palette: it was chosen for printed reports, which Mingrove no longer needs. Copying the token values into the figure: the two would drift apart without anyone noticing. Matching the colours but keeping Inter: the typefaces are half of the interface's look.

**Revisit if.** The figure has to print in greyscale (the tones would then need distinct lightness or patterns), or slides need a dark version (it would read the dark theme's tokens the same way).

**Where.** `design/architecture/source/tokens.py`, `fonts.py` and `views.py`; the [figure's README](architecture/README.md). `npm run docs:check` fails if `views.py` contains a raw colour.

### D-43 — The public repository moves to a new `mingrove`, with the owner as the author of every commit

**Decision.** On 24 December 2026 the public repository moved to a new repository named `mingrove`. It holds the same commits, with the same files, messages and dates, and each one is authored and committed by the owner, Yahia Zagad; before, Claude was the author and the owner a co-author. The repository's commit identity is now the owner's name with GitHub's no-reply address, so no personal address is published (P-038). The README's credits say how the project was made: the idea and the direction are the owner's, and Claude Code, the owner's development tool, wrote most of the code and the tests. The previous public repository stays private and unchanged as `mingrove-old`, and D-34 holds in each repository. Owner decision, 24 December 2026.

**Why.** Mingrove is the owner's personal project (D-40), and the owner wants its history under their own name, with one plain statement in the README of how it was built.

**Why not.** Keeping Claude as the author of each commit with the owner as co-author: the owner chose one author per commit and the statement in the README instead. Changing the authors in the existing repository: D-34 forbids rewriting `main`, and a new repository leaves the old record whole, as D-40 did.

**Revisit if.** Someone else contributes: each commit then names its real author.

**Where.** README (licence and credits), [CHANGELOG.md](../CHANGELOG.md), [PRINCIPLES.md](../PRINCIPLES.md) (git and releases).

## Superseded revision-1 material

| Revision 1 | Replaced by |
| --- | --- |
| Independent ledger database, `privacy-ledger.sql`, `LEDGER_DATABASE_URL`, `PrivacyClock`, `PrivacyOperation`, `COMPLETE_LEDGER` job, `OPERATION_PENDING` for privacy operations | D-10, D-11 |
| `ActivityEvent.eventKey`; notification keys containing identity keys | D-25 |
| One-hour idle / 24-hour member sessions | D-05 |
| TOTP past-step tolerance | D-21 |
| Viewer-specific word metric with minimum frequency 3 | D-12 |
| Request keys on most mutations | D-20 |
| SQLite as the M1 database | D-04 |
