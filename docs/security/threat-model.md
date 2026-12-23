# Mingrove threat model

Version for the implementation branch (V1.0 and V2.0 features). It follows PLAN section 6.0 and is revisited when a feature, the infrastructure or a release changes. The requirement-by-requirement evidence is in [`asvs-matrix.csv`](asvs-matrix.csv) (summary in [`asvs-summary.md`](asvs-summary.md)).

Scope note (22 December 2026): there is no hosted deployment; Mingrove runs locally (README). The model describes the reference deployment in `deploy/`, so the ingress, hosting and internal-network rows apply only if it is ever deployed.

## 1. System and data flow

```mermaid
flowchart LR
    B[Browser] -- "HTTPS (TLS 1.2+), cookies, CSRF header" --> C[Caddy ingress]
    C -- "HTTP on the internal network\nX-Forwarded-For overwritten" --> W[Web: Next.js pages and API]
    W -- "SQL (app role, no DDL)" --> P[(PostgreSQL 17)]
    K[Worker: jobs, journal shipping,\nretention, statistics] -- "SQL (app role)" --> P
    W -- "S3 API (TLS)" --> M[(Media and exports bucket)]
    K -- "S3 API (TLS)" --> M
    K -- "S3 API (TLS), write-only key" --> J[(Privacy journal bucket\nobject lock)]
    K -- "SMTP (TLS)" --> E[Mail provider]
    P -- "WAL-G (TLS), encrypted" --> G[(Backup bucket)]
    O[Operator] -- "SSH, compose commands" --> C
    CI[GitHub Actions] -- "image, SBOM, scans" --> R[(Image registry)]
```

| Trust boundary | What crosses it | Main controls |
| --- | --- | --- |
| Browser ↔ ingress/API | Untrusted input, session and challenge cookies, CSRF values, uploads, rate-limit identity | TLS and HSTS, `__Host-` HttpOnly cookies, CSRF header bound to the session, Origin and `X-Requested-With` on pre-authentication posts, strict schemas, rate limits, nonce CSP |
| API ↔ services and database | Verified principal, permissions, password hashes, sealed TOTP secrets, account state, relationships, reports | Server-side sessions, access rules per operation, visibility predicates in SQL, explicit DTOs, transactions with lock order (D-01), least-privilege database role |
| Application ↔ storage and mail | Object keys, scoped credentials, verification and recovery links | Private buckets, UUID keys, authorized media route, write-only journal credentials, tokens in URL fragments |
| Application ↔ notification streams and staff tools | Recipient-scoped signals, privileged roles, reports, audit records | Content-free SSE signal re-checked against the session, stream caps (D-23), fresh authentication for staff mutations, audit log with pseudonyms |
| CI/CD ↔ registries and hosting | Source, lockfile, native packages, images, deploy secrets | Pinned action SHAs, `npm ci` from the lockfile, SBOMs, image and dependency scans, secret scan, read-only workflow token |
| Operations ↔ logs, exports, backups, restores | Logs, export archives, backups that may predate deletions | Redacted JSON logs, 24-hour exports, encrypted 35-day backups, privacy journal replay before reopening (D-10) |

## 2. Data inventory and classification

Classes: **Public to members** (visible to signed-in members subject to blocks and lifecycle), **Private account data** (the member and the system only), **Restricted** (security or moderation data; staff or operators only), **Operational metadata**.

| Data | Class | Where it is stored | Who can read it | Retention and deletion |
| --- | --- | --- | --- | --- |
| Handle, display name, bio, avatar, posts, replies, likes, follows | Public to members | PostgreSQL; media bucket (WebP variants) | Members allowed by the visibility rules | While active; purged after deletion grace (D-13) |
| Email address | Private account data | PostgreSQL | The member; operators | Until deletion |
| Password hash (Argon2id) | Restricted | PostgreSQL | Nobody reads it back | Replaced on change; purged on deletion |
| TOTP secret | Restricted | PostgreSQL, AES-256-GCM sealed to enrollment and member | Server only | Revoked on re-enrollment or recovery |
| Recovery codes | Restricted | PostgreSQL, SHA-256 digests of 120-bit codes | Server only | Replaced on re-enrollment |
| Sessions, challenges, account tokens | Restricted | PostgreSQL, SHA-256 digests | Server only | Purged within 24 hours of expiry or use |
| Blocks and mutes | Private account data | PostgreSQL | The member who made them | Until removed or deletion |
| Bookmarks, notification preferences | Private account data | PostgreSQL | The member | Until removed or deletion |
| Notifications, activity events | Private account data | PostgreSQL | The recipient; aggregates for staff | 180 days |
| Data exports | Private account data | Media bucket (ZIP) | The member after fresh authentication | 24 hours; metadata 7 days |
| Reports and moderation actions | Restricted | PostgreSQL | Staff | 365 days after resolution; pseudonyms after deletion |
| Audit log | Restricted | PostgreSQL | Administrators | 365 days |
| Privacy journal | Restricted | PostgreSQL, then the write-once journal bucket | Operators during restores | 40 days |
| Rate-limit counters | Operational metadata | PostgreSQL, HMAC of the subject | Server only | Purged after the window |
| Request logs | Operational metadata | Container log stream | Operators | 30 days |
| Backups | Restricted | Backup bucket, encrypted (libsodium) | Operators for recovery | 35 days |

## 3. Threats, controls and verification

Severity uses likelihood × impact for an invited demo with low-value social data.

| # | Threat (STRIDE) | Severity | Controls | Verification | Residual risk |
| --- | --- | --- | --- | --- | --- |
| T1 | Credential stuffing or password guessing (S) | High | Argon2id, breached and context-word screening (D-08), per-account and per-IP limits, generic sign-in errors, mandatory TOTP | `auth.test.ts` limit, uniform-answer and breach tests; e2e generic message | A leaked password alone is not enough; phishing of a live TOTP code remains possible |
| T2 | TOTP replay or code guessing (S) | High | Current step only, one acceptance per step (D-21), five wrong codes per challenge and ten per account per 15 minutes (D-02), email alert | Replay and five-code tests, e2e reuse test | None beyond T1 |
| T3 | Account recovery abuse (S, E) | High | Reset keeps MFA; lost-factor recovery needs the password, an emailed link and 72 hours, and any normal sign-in cancels it (D-03) | Recovery and cancellation tests | Attacker with mailbox and password can recover after 72 hours if the owner never signs in |
| T4 | Session theft or fixation (S) | Medium | Opaque 256-bit tokens, digests at rest, `__Host-` HttpOnly SameSite cookies, rotation on sign-in and fresh authentication, idle and absolute limits (D-05), revocation lists | Session, CSRF and fresh-authentication tests; cookie unit test | Malware in the browser can still act within a live session |
| T5 | CSRF or cross-origin use (T) | Medium | CSRF header bound to the session or challenge, Origin and application header before authentication, no CORS | CSRF and origin tests; e2e checks no CORS grant | None known |
| T6 | Cross-account access or role escalation (E) | High | Access rule per operation, ownership and visibility in SQL, staff rules (moderators act on members only, last-admin lock), fresh authentication for staff mutations | Moderation, social and media tests; e2e member denied staff pages | Logic errors in new endpoints; mitigated by contract wiring test |
| T7 | Injection (SQL, script, header) (T) | High | Parameterized SQL only, React text rendering, nonce CSP without unsafe-inline, strict schemas, control-character filtering | Source scans in `hardening.test.ts`; validation tests; e2e CSP check | None known |
| T8 | Malicious uploads or decompression bombs (T, D) | Medium | Type and magic checks, byte and 20-megapixel limits, two concurrent decodes, re-encoding to WebP, private storage, authorized delivery | `media.test.ts` | No antivirus scanning (ASVS 5.4.3, owner decision); re-encoding removes original bytes |
| T9 | Harassment and unwanted contact (abuse) | Medium | Blocks hide content both ways and remove follows, mutes, reports with optional block, moderation, notifications suppressed for blocks and mutes | Block, mute, report and notification tests | Determined users can create new accounts within invitation limits |
| T10 | Personal data exposure through APIs (I) | High | Explicit DTO allowlists validated against closed contract schemas, field-level rules, no email in member DTOs | Every integration response is schema-checked | None known |
| T11 | Deleted data returning after a restore (I) | Medium | Privacy journal in the same transaction, write-once segments, chain verification, replay before reopening (D-10, D-11) | `journal.test.ts` shipping, tamper and restore tests | Changes in the last minute before a total database loss (documented in the privacy notice) |
| T12 | Notification data crossing accounts (I) | Medium | Durable per-recipient rows, stream carries no content, session re-check, visibility at read time | `v2.test.ts` stream and preference tests | None known |
| T13 | Resource exhaustion or cost overrun (D) | Medium | Rate limits, quotas with reservations (D-28), invitation and account caps, stream caps (D-23), feature controls and deployment pause flags (D-22) | Rate-limit, quota, controls and stream tests | Provider billing delays; owner sets budget alerts |
| T14 | Compromised dependency or build artifact (T) | Medium | Lockfile installs, pinned action SHAs, SBOMs, npm audit and image scan, gitleaks, read-only CI token | CI workflow | Zero-day in a dependency until patched within the SECURITY.md time frames |
| T15 | Secret or key compromise (I, S) | High | One key per purpose, keyring rotation for MFA secrets, secrets only from the environment, key procedures | `docs/operations/keys.md`; config validation | Depends on the provider's secret store (pending) |
| T16 | Log tampering or log-based leaks (R, I) | Low | JSON lines with UTC times, credential redaction, audit table for staff actions | `logger.test.ts`; audit tests | Log shipping to a separate store is pending (ASVS 16.4.3) |
| T17 | Internal network sniffing on the host (I) | Low | Single VM, internal Docker networks, no public database port | Compose review | No TLS on internal hops (ASVS 12.3.1/12.3.3, owner decision) |
| T18 | Moderation notice exposing a reporter or moderator (I) | Low | The notice (D-36) quotes only the member's own text and the reason staff typed; it never includes the actor, the report or its explanation; staff forms say the member reads the reason and ask staff not to name reporters | `moderation.test.ts` notice tests check that no staff or reporter name or report text appears | Staff could still type a reporter's name into the reason; the form warns against it |

## 4. Open decisions for the owner

1. Antivirus scanning of uploads (ASVS 5.4.3) or a recorded risk acceptance.
2. TLS on the internal hops (Caddy to web, application to PostgreSQL) or a recorded risk acceptance for the single-host design (ASVS 12.3.1, 12.3.3).
3. Hosting provider, secret store and log service (ASVS 13.3.1, 16.4.2, 16.4.3), with the cost worksheet in PLAN section 12.

With no hosted deployment, none of these needs a decision now; each applies again if the app is deployed for other people.

## 5. Cryptographic inventory

| Use | Algorithm and parameters | Key or secret | Code |
| --- | --- | --- | --- |
| Password storage | Argon2id, m=19 MiB, t=2, p=1, rehash when parameters rise | Per-hash salt | `lib/server/auth/password.ts` |
| TOTP secrets at rest | AES-256-GCM, 96-bit nonce, AAD binds enrollment and member | `MFA_KEYRING` (versioned) | `lib/server/auth/mfa.ts`, `lib/server/crypto.ts` |
| CSRF values | HMAC-SHA256 over a prefixed session or challenge token | `CSRF_HMAC_KEY` | `lib/server/auth/csrf.ts` |
| List cursors | HMAC-SHA256, 128-bit tag | `CURSOR_HMAC_KEY` | `lib/server/cursor.ts` |
| Rate-limit subjects | HMAC-SHA256 | `RATE_HMAC_KEY` | `lib/server/rateLimit.ts` |
| Invitation emails | HMAC-SHA256 digest of the intended address | `INVITE_HMAC_KEY` | `lib/server/moderation/admin.ts` |
| Audit pseudonyms | HMAC-SHA256 | `AUDIT_HMAC_KEY` | `lib/server/moderation/audit.ts` |
| Tokens (sessions, challenges, email links, invitations) | 256 random bits, stored as SHA-256 | — | `lib/server/crypto.ts` |
| Recovery codes | 120 random bits, stored as SHA-256 | — | `lib/server/auth/mfa.ts` |
| Journal integrity | SHA-256 chain over NDJSON segments | — | `lib/server/privacy/journal.ts` |
| Backups | libsodium secretbox (WAL-G) | `WALG_LIBSODIUM_KEY` | `deploy/compose.production.yaml` |
| Transport | TLS 1.2/1.3 (Caddy defaults); TLS to S3 and SMTP | ACME certificates | `deploy/Caddyfile` |
