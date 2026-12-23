# Mingrove — Detailed Architecture and Implementation Design

**Design revision:** 2, 21 December 2026 ([decision register](design/DECISIONS.md); revision 1 and the prototype's as-built design are kept in the private development history, D-40)  
**Status:** Implementation specification with validated reference schemas, API contract and executable reference code  
**API contract:** [design/api/openapi.yaml](design/api/openapi.yaml)  
**Baseline:** the original Next.js and SQLite prototype (its as-built design is kept privately, D-40)  
**Scope and gates:** [Final professional upgrade roadmap](PROFESSIONAL_UPGRADE_PLAN.md)

This is the low-level design for implementing Mingrove. The roadmap defines the required outcome, release scope and milestones. This document defines the concrete data structures, module ownership, API contracts, authorization and transaction rules, component behavior, migration procedure and testable implementation details. All production application work is pending.

Revision 2 settles every decision that revision 1 left open. The choices are numbered D-01 to D-32 in the [decision register](design/DECISIONS.md) and cited here where they apply. Three kinds of reference material back this document: the schemas in `design/schema/`, the [OpenAPI contract](design/api/openapi.yaml) with its JSON schemas, and executable reference code in `design/validation/scripts/lib/` (transaction helper, privacy journal, statistics) that the harness tests against PostgreSQL. Where this document and the OpenAPI file differ on a field, the OpenAPI file is authoritative.

## Design navigation

- [Scope and decisions](#1-scope-and-design-decisions)
- [Runtime architecture and module boundaries](#2-runtime-architecture-and-module-boundaries)
- [Reference data model](#3-reference-data-model)
- [Protocol, sessions and security](#4-http-protocol-authentication-and-authorization)
- [API contract](#5-rest-api-contract)
- [Domain workflows](#6-domain-workflows-and-transaction-design)
- [Interface specification](#7-interface-and-client-design)
- [Database migration](#8-database-migration-and-incremental-rollout)
- [Performance and operations](#9-performance-and-operational-design)
- [Implementation work packages and verification](#10-implementation-sequence-and-verification)
- [Design validation evidence](#11-feasibility-and-open-implementation-checks)

## 1. Scope and design decisions

### Release boundaries

| V1.0 secure professional platform | V2.0 advanced community platform |
| --- | --- |
| Verified accounts, Argon2id, MFA, server sessions, recovery, safe member API. | Preserve and extend the same identity, permissions and recovery mechanisms. |
| Following feed, text/image posts, replies, likes, follows, discovery, profile and sharing. | Editing, Latest/media filters, unified post/people search and bookmarks. |
| Eight database-derived community metrics. | Event-derived activity, growth, engagement and personal/staff analytics. |
| Blocking, muting, reports, basic moderation, account export/deactivation/deletion, retention. | Real-time durable notifications/preferences and expanded moderation workflows. |
| PostgreSQL, private object storage, strict TypeScript, responsive original UI, cursor pagination, CI, controlled HTTPS demo. | Multi-instance verification and measured optimization. English/Arabic localization is deferred beyond V2.0 (D-31). |
| Security, privacy, cost, recoverability, independent review and human usability gates. | Repeat applicable V1.0 gates and independently verify the expanded scope. |

The original source remains the implementation base. Keep the Pages Router, existing social route paths, integer IDs and repository pattern. New route handlers, service modules, database tables and interface components are introduced in tested vertical slices. Use the roadmap's fixed V1.0 boundary when scheduling work.

### Concrete choices

| Concern | Design choice and reason |
| --- | --- |
| Web/runtime | Next.js 16 Pages Router, compatible React 19, Node.js 24 LTS and strict TypeScript. The current design probe exercised Next 16.5.3, React 19.3.1, Node 24.24.0 and TypeScript 5.9.3. Confirm the newest patched compatible versions at implementation time. |
| Database | PostgreSQL 17, Prisma 7 with the generated ESM TypeScript client and `@prisma/adapter-pg`. Private import preserves original integer IDs. |
| Authentication | Focused service using maintained Argon2id, TOTP, cookie and platform crypto primitives, opaque server-verified session cookies and a separate restricted authentication challenge. Server-side checks on every protected operation. |
| Media | Validated raster processing with Sharp, S3-compatible private storage and application-authorized delivery. Staged/attached asset lifecycle with recovery. |
| Data ownership | A member's identity derives exclusively from session/challenge verification. Numeric route IDs identify targets. Stable immutable UUID keys identify resources in recovery/audit references. |
| Authorization | Shared policy and query predicates, database constraints, transaction-level rechecks for protected mutations, staff capabilities, account/moderation state and member safety rules. |
| Event delivery | Durable Notification rows with PostgreSQL transaction-committed signals and SSE for V2.0. |
| Background work | One bounded durable PostgreSQL job table and a long-running worker process built from the same image (D-17). It runs queued jobs (email, exports, deletion, media cleanup) and periodic tasks (journal shipping, statistics, retention). |
| Concurrency | READ COMMITTED for every transaction, one global lock order, bounded retries (D-01). |
| Recovery | Point-in-time recovery of PostgreSQL (WAL-G) plus a privacy journal written in the same transaction as each privacy-relevant change and shipped to write-once object storage; a restore replays it (D-10). |
| Deployment | One Linux VM running Docker Compose: Caddy, web, worker and PostgreSQL; managed S3-compatible storage and SMTP (D-17). |
| Frontend | Original Mingrove design system, CSS tokens/component styles, TanStack Query for server state, a verified session provider, semantic and keyboard-accessible controls. |
| Scope of public access | Guest authentication/invitation pages and minimal health responses. Member content, images and interactions require an eligible authenticated member. |

Next.js 16 supports server-side API routes and streaming in the existing router. Prisma 7 requires the updated generated-client configuration and driver adapter. Keep the supported stable release line used in the roadmap and pin the selected exact versions and image digests after compatibility verification. [Next.js Pages API routes](https://nextjs.org/docs/pages/building-your-application/routing/api-routes), [Next.js support policy](https://nextjs.org/support-policy), [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Prisma maintained releases](https://www.prisma.io/docs/versioning-and-support).

## 2. Runtime architecture and module boundaries

```mermaid
flowchart TD
  Browser["Browser · React pages and query state"] --> HTTPS["HTTPS ingress · limits and trusted origin"]
  HTTPS --> Page["Pages Router SSR and API handlers"]
  Page --> HTTP["Typed request/response adapter"]
  HTTP --> Identity["Session / restricted challenge / CSRF"]
  HTTP --> Service["Application services · permissions and transactions"]
  Identity --> Service
  Service --> Repos["Repositories · Prisma selections and SQL"]
  Repos --> DB[("PostgreSQL · application data and privacy journal")]
  Service --> Assets["Image processing and storage adapter"]
  Assets --> Bucket[("Private media bucket")]
  Worker["Worker process · same image"] --> Service
  Worker --> Mail["Transactional SMTP adapter"]
  Worker --> Journal[("Write-once journal bucket")]
  DB --> Listener["LISTEN connection · V2.0"]
  Listener --> Stream["Recipient-scoped SSE API"]
  Stream --> HTTPS
  Page --> Logs["Structured logs, metrics, error monitor"]
```

The expanded figure in `design/architecture/` shows these modules as built, and section 9 gives the running topology.

### Planned repository layout

The following is the implementation target. The buildable proof under `design/validation/` is separate from these application paths.

```text
proxy.ts                          Per-request document security headers
pages/
  _app.tsx, _document.tsx, index.tsx, login.tsx, register.tsx, users.tsx, stats.tsx
  profile/[id].tsx, profile/index.tsx, post/[id].tsx
  verify-email.tsx, forgot-password.tsx, reset-password.tsx
  auth/challenge.tsx, auth/mfa.tsx
  account/settings.tsx, account/security.tsx, account/privacy.tsx
  account/safety.tsx, account/status.tsx
  admin/index.tsx, admin/reports/[id].tsx
  admin/users/[id].tsx, admin/audit.tsx
  notifications.tsx, bookmarks.tsx, search.tsx (V2.0)
  analytics/me.tsx, admin/analytics.tsx (V2.0)
  404.tsx, 500.tsx
  api/                          Typed route files, see Section 5
components/
  ui/                            Button, Input, Dialog, Menu, Toast, EmptyState
  layout/                        AppShell, PrimaryNav, AccountMenu, PageHeader
  auth/                          AuthForm, MfaChallenge, VerificationStatus
  feed/                          FeedList, Composer, PostCard, PostActions
  comments/                      CommentList, ReplyForm
  profile/                       ProfileHeader, ProfileForm, FollowButton
  discovery/                     SearchField, MemberRow, MemberSuggestions
  account/                       SessionList, PrivacySettings, SafetyLists
  moderation/                    ReportDialog, ReportQueue, ActionDialog
  analytics/                     MetricCard, TrendChart, AccessibleDataTable
  notifications/, bookmarks/    Added in V2.0
lib/
  api/                           HTTP wrapper, error codes, schemas, response writer
  contracts/                     Shared client-safe DTOs and schema primitives
  client/                        SessionProvider, apiClient, queryKeys, useQueries
  server/
    config/                      Validated environment and feature flags
    auth/                        Passwords, sessions, challenge, MFA, CSRF
    policy/                      Principal/capabilities, resource visibility
    services/                    Domain modules described below
    db/                          Transaction helper and lock functions (D-01)
    integrations/                SMTP, S3, image processor
    observability/               Request context, logging, metrics
  repositories/                  Focused server-side data access
  prisma.ts                      Server-only Prisma singleton / transaction types
prisma/
  schema.prisma                   Active release schema
  migrations/                    PostgreSQL versioned SQL + custom checks
  legacy/sqlite/                  Original SQLite migration history, kept for reference (D-04)
  seed/                           Explicit synthetic and benchmark fixtures
  generated/                      Or configured generated client output (ignored)
scripts/
  migrate-legacy.ts               Private rehearsal importer (D-24)
  worker.ts                       Worker loop: jobs, journal shipping, statistics, retention
  privacy-reconcile.ts            Restore-time journal verification and replay (D-10)
  provision-admin.ts              First-administrator bootstrap (D-15)
  build-password-screen.ts        Builds data/breached-passwords.txt.gz (D-08)
data/
  breached-passwords.txt.gz       Offline password screening list, SHA-256 checked in CI
tests/
  unit/, integration/, e2e/
  performance/                    k6 scenarios (D-26)
styles/
docs/
```

Use Next.js server modules only on the server. Shared DTO/schema modules have no imports of Prisma, secrets, storage/email implementations or server crypto code. A client import of an API or repository server module is an architectural violation. React pages render and coordinate requests, while domain rules have a single implementation in services.

### Service and repository contract

Each public service method receives a verified actor when required and a validated command/query. It returns a domain result or throws a typed application error. An HTTP route may call a service and serialize its result. Only services choose transaction boundaries and invoke repository mutations.

```ts
type AccountId = number
type ResourceId = number
type UUID = string
type Instant = string

type MemberActor = {
  kind: "member"
  userId: AccountId
  identityKey: UUID
  sessionId: UUID
  authVersion: number
  role: "MEMBER" | "MODERATOR" | "ADMIN"
  authenticatedAt: Instant
}

type RestrictedActor = {
  kind: "restricted"
  userId: AccountId
  identityKey: UUID
  challengeId: UUID
  purpose: "EMAIL_PENDING" | "ENROLL_MFA" | "LOGIN_MFA" | "REAUTH" |
           "PRIVACY_ACCESS" | "REACTIVATE" | "CANCEL_DELETION"
  factorVerified: boolean
}

type ListPage<T> = { items: T[]; nextCursor: string | null }
type DomainErrorCode = "VALIDATION_ERROR" | "AUTH_REQUIRED" | "SESSION_EXPIRED" |
  "ACCOUNT_RESTRICTED" | "MFA_REQUIRED" | "REAUTH_REQUIRED" | "CSRF_INVALID" |
  "FORBIDDEN" | "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "CONFLICT" | "STALE_VERSION" |
  "IDEMPOTENCY_CONFLICT" | "OPERATION_PENDING" | "RATE_LIMITED" |
  "QUOTA_EXCEEDED" | "FEATURE_PAUSED" | "UNSUPPORTED_MEDIA" |
  "PAYLOAD_TOO_LARGE" | "INVITE_INVALID" | "INVALID_CREDENTIALS" |
  "TOKEN_INVALID" | "EXPORT_TOO_LARGE" | "SERVICE_UNAVAILABLE" | "INTERNAL_ERROR"
```

These are design types. Runtime schemas validate untrusted input; TypeScript types describe the already validated data. Repositories receive the Prisma client or the caller's transaction client, use explicit selections, and return normalized rows or typed projections.

| Service | Primary operations | Data access |
| --- | --- | --- |
| AuthService | register, login, verifyEmail, resendVerification, beginMfaEnrollment, confirmMfaEnrollment, completeChallenge, recoverMfa, startFactorRecovery, completeFactorRecovery, beginReauth, forgotPassword, resetPassword, changePassword, list/revoke sessions | User, Session, AccountToken, AuthChallenge, MfaEnrollment, RecoveryCode, DemoInvite, RateLimit, MaintenanceJob, PrivacyJournal |
| MemberService | listPeople, listSuggestions, getProfile, updateProfile, listFollowers/following | User, Follow, Block, Mute, MediaAsset, Post counts, PrivacyJournal |
| PostService | listFeed, getPost, createPost, deletePost, V2 editPost | Post, Like, Comment counts, Follow, Block, MediaAsset, MutationReceipt, PrivacyJournal |
| CommentService | listComments, createComment, deleteComment | Post, Comment, member/policy repositories, MutationReceipt |
| SocialService | setLike, setFollow, list/setBlock, list/setMute, V2 setBookmark/listBookmarks | Relationship repositories, policy, PrivacyJournal (blocks), V2 Notification/ActivityEvent |
| MediaService | upload, getAuthorizedVariant, attach/detach, reconcileAsset | MediaAsset/MediaVariant, object store, quota service, image processor |
| AccountService | deactivate, reactivate, request/cancel deletion, list/request/get/download export, purge (ordered steps, D-13) | User, credentials/sessions, AccountDeletion, AccountExport, MaintenanceJob, media relations, PrivacyJournal |
| ModerationService | report, review, hide/restore content, suspend/reactivate, change role, searchAccounts, audit, list/issue/revoke invites, read/change emergency controls, session revocation | Report, ModerationAction, User/Post/Comment, Session, DemoInvite, FeatureControl, PrivacyJournal |
| StatsService | refreshSnapshot (worker), communitySummary, V2 personal/operational trends | StatisticsSnapshot, one aggregate query (D-12), V2 ActivityEvent |
| NotificationService (V2) | create/coalesce event, inbox, count, mark read, preferences, stream invalidation | Notification, NotificationPreference, PostgreSQL listener |
| QuotaService | admitRequest, reserve, settle, release, reconcile | RateLimit, OperationalQuota, QuotaReservation/Item |
| PrivacyJournalService | append (inside the caller's transaction), shipSegment (worker), verifyChain and reconcile (restore) | PrivacyJournal, JournalSegment, journal bucket |
| MaintenanceService | claim bounded jobs, lease/renew, execute, retry, periodic tasks, expire data | MaintenanceJob and appropriate domain repositories |

Avoid circular feature dependencies by having the service that owns the successful transaction invoke a narrowly scoped in-transaction notification/event repository in V2.0 and a typed job/reconciliation primitive where required. One shared permission and visibility implementation serves all read/write paths.

## 3. Reference data model

This design provides concrete PostgreSQL/Prisma schema references for both releases:

- [V1.0 Prisma schema](design/schema/v1.prisma) and [V1.0 SQL constraints](design/schema/v1.constraints.sql).
- [V2.0 additive Prisma schema](design/schema/v2.prisma) and [V2.0 SQL constraints](design/schema/v2.constraints.sql).
- [Export archive schema](design/api/export-manifest.schema.json) and [privacy journal segment schema](design/api/journal-segment.schema.json).

The Prisma files define the exact types, relations, nullability, uniqueness, and indexes. The supplemental SQL adds database checks, conditional indexes and attachment invariants not represented directly by the core Prisma models. These are design references. During implementation, convert them into reviewed incrementally applied migrations.

### Identity and timestamp conventions

- Existing `User`, `Post`, `Comment`, `Like`, and `Follow` IDs stay as autoincrementing positive PostgreSQL Int keys. Preserve their IDs in the private rehearsal importer.
- User has an immutable UUID `identityKey`. Posts and comments have immutable UUID `resourceKey` values. Use these stable identifiers in privacy journal scope keys so restoring an earlier integer sequence cannot associate a journal entry with a different future account or resource.
- New lifecycle/security/media records use random UUID primary keys. Use UUIDs as non-secret identifiers, never as permission checks.
- Use UTC `timestamptz(3)` for timestamps, ISO-8601 strings at the HTTP boundary and explicit display timezones. Session times come from the database clock (D-06): `createdAt` from the column default, and `authenticatedAt`, `lastSeenAt` and both expiries from one instant read in the same transaction (`SELECT now()`). A rotated session keeps the `authenticatedAt` of the authentication it continues.
- BigInt (quota counters, journal sequence numbers and analytics event IDs) stays inside server/DB logic. Convert exposed values to bounded numbers or decimal strings deliberately; JSON cannot encode BigInt directly.
- Username is canonical lowercase ASCII, 3–30 letters/digits/underscore. Email stores the chosen canonical normalized value, max 254 characters. Display name is a separate Unicode field, max 60 characters. Handles beginning with `restored_` or `legacy_` are reserved for the restore and import rules (D-11, D-24); members cannot choose them. Legacy import maps names by the rules in D-24 (display name is the original username).
- Post text, reply text and bio use the baseline bounds 280, 220 and 200 characters respectively. Agree on Unicode code-point measurement between browser schemas and PostgreSQL `char_length`. Trim display text; verify passwords exactly as received.

### Social entity relations

```mermaid
erDiagram
    User ||--o{ Post : authors
    User ||--o{ Comment : authors
    Post ||--o{ Comment : contains
    User ||--o{ Like : owns
    Post ||--o{ Like : receives
    User ||--o{ Follow : acts
    User ||--o{ Follow : receives
    User ||--o{ Block : actor
    User ||--o{ Block : target
    User ||--o{ Mute : actor
    User ||--o{ Mute : target
    User ||--o{ MediaAsset : owns
    MediaAsset ||--o{ MediaVariant : contains
    Post o|--o| MediaAsset : image
    User o|--o| MediaAsset : avatar
    User ||--o{ Bookmark : saves_V2
    Post ||--o{ Bookmark : saved_V2
```

### Account/security and operational relations

```mermaid
erDiagram
    User ||--o{ Session : has
    User ||--o{ AccountToken : requests
    User ||--o{ AuthChallenge : starts
    Session o|--o{ AuthChallenge : links
    User ||--o{ MfaEnrollment : enrolls
    MfaEnrollment ||--o{ RecoveryCode : issues
    User o|--o{ AccountExport : requests
    User o|--o{ AccountDeletion : requests
    User o|--o{ Report : submits
    Report o|--o{ ModerationAction : audited
    OperationalQuota ||--o{ QuotaReservationItem : reserves
    QuotaReservation ||--o{ QuotaReservationItem : contains
    JournalSegment ||--o{ PrivacyJournal : ships
```

### Model implementation notes

| Model group | Invariant and lifecycle |
| --- | --- |
| User | Unique canonical identity/email/handle. Lifecycle and moderation are independent enums. Only active, verified, MFA-proven, clear accounts receive member sessions. `authVersion` advances on credential/privilege/security state changes. |
| Post / Comment | Original author ownership and cascade relationships. Separate VISIBLE/HIDDEN moderation state. Post content is required even with an optional image. An attached post image requires a description. V2 adds post edit version and edited time. |
| Like / Follow / Block / Mute | Unique ordered relationship pairs. Non-self follow/block/mute constraints. Deleting a user/post cascades owned relationships. Block policy enforces bilateral exclusion and removes both directed follows. |
| Session | Unique SHA-256 digest of an opaque session token, user, captured auth version, authentication time, idle/absolute expiration and revocation. Token is never exposed as a record identifier. |
| AccountToken | Single outstanding record per user/purpose, unique digest and explicit consumed/invalidated time. Reissue invalidates older outstanding tokens in the same transaction. `RECOVER_FACTOR` tokens carry `notBefore` (72 hours after issue) and no other purpose may (D-03). |
| AuthChallenge | Restricted, short-lived token digest, purpose, optional linked session, auth version, failed attempts (0–5, D-02), factor verification and consumption time. A challenge has no social permissions. |
| MfaEnrollment / RecoveryCode | At most one active and one pending enrollment per user. AES-GCM-encrypted TOTP secret and key version, last accepted TOTP counter, one-time hashed high-entropy recovery codes. |
| DemoInvite | High-entropy unique token digest, optional keyed intended-email digest, expiry, issuer/consumer, single consumption or revocation. |
| RateLimit | Compound key of scope, keyed subject hash and window start. Atomic attempts/counter update, bounded expiry. |
| MediaAsset / MediaVariant | One member owner, intended purpose, state, per-variant object key/dimensions/size/checksum/confirmation. Unique avatar and post references; SQL trigger verifies asset owner and purpose when attaching and guards linked assets against unsafe state changes. |
| AccountExport / AccountDeletion | Stable owner identity key, explicit job/lifecycle states, availability or grace deadline, processing/completion evidence. Nullable owner FK retains cleanup state after parent deletion under the defined retention rules. |
| MaintenanceJob | Durable deduplicated bounded job, lease token/expiry, retry count and sanitized error code. Job payload is validated by kind and never contains raw passwords, recovery or session tokens. |
| OperationalQuota / QuotaReservation / item | Unique scope/metric/window counter, atomic used/reserved units, unique operation reservation and per-bucket settlement. No oversubscription through concurrent requests. |
| FeatureControl | Audited server-side key, enabled flag and version. Deployment-level restrictive controls take precedence. |
| Report | Single polymorphic target kind and stable UUID, validated by the service. Reporter/reviewer relations nullable for account deletion. Partial unique open report per reporter/target. Report reasons and explanations bounded. |
| ModerationAction | Restricted append-only action/audit record, pseudonymous reference and optional report link, bounded reason/details, retention expiry. Store minimal facts and remove expired records through authorized retention processing. |
| MutationReceipt | Unique user/route/request key, digest of validated canonical input, committed result reference/status and expiry. Reconstruct responses with current permissions. |
| PrivacyJournal / JournalSegment | Append-only final-state entries written in the transaction of the change, with scope key, kind and a payload of states and stable keys only. Segments group shipped entries, carry the SHA-256 of their body and of the previous segment, and record the confirmed upload (D-10). |
| StatisticsSnapshot | One row holding the eight community statistics and `computedAt`, refreshed by the worker (D-12). |
| Bookmark (V2) | Unique user/post pair and saved timestamp. Private to the member, hidden when the underlying resource becomes unavailable. |
| Notification / NotificationPreference (V2) | Dedupe key naming the source row only (`like:<id>`, `comment:<id>`, `follow:<id>`, D-25), scoped recipient/actor/target, optional post-comment FK, occurrence/read/withdrawn/suppressed states. Preferences default to enabled optional events. |
| ActivityEvent (V2) | Type, UTC time, minimal actor/recipient relation and stable subject reference, inserted in the transaction of the change, so no event key is needed (D-25). Delete/deidentify identifiers under retention policy. |

### PostgreSQL constraints and indexes

The reference baseline uses uniqueness and foreign keys to preserve the original relational rules, with additional CHECK constraints for canonical handles, Argon2id encoded-hash format, text and image descriptions, self-follow/block/mute prevention, credential token size, state transitions, image dimensions, quotas and time bounds. Partial unique indexes prevent multiple active MFA enrollments, outstanding token rows of one purpose, duplicate open reports, simultaneous export/deletion requests, a second journal chain and a second segment awaiting upload. Triggers guard media attachment and release detached media (D-13). The V2 migration adds notification targeting checks, a partial unread index and the GIN expression index used by visible-post text search.

The important query access paths are feed author/creation/ID, visible timeline ordering, comments by post/creation/ID, reverse like/follow/block relationships, member-specific cursor lists, session digest/expiry, export/job schedules, retention deadlines, audit target/date, and notification recipient/time (V2). Index candidates are represented in the schema and checked against actual query plans during M5.

### Referential deletion policy

| Record removed | Database behavior and service obligations |
| --- | --- |
| Post | Cascade comments, likes and later bookmarks/notifications tied to it. A trigger marks its image `DELETE_PENDING` in the same transaction (D-13); the service queues the cleanup job and appends the `CONTENT_STATE` journal entry and, in V2, the activity event. |
| Comment | Cascade dependent V2 notifications. Preserve minimal independently authorized report/audit context under retention. Append the `CONTENT_STATE` journal entry. |
| Member | Cascade posts/comments/likes/follows/blocks/mutes/sessions/tokens/MFA/recovery/receipts and later bookmarks/preferences/notifications. Purge runs the ordered steps of section 6.6 (D-13); the database rejects a purge that leaves an avatar attached. Staff evidence, completed deletion state and operational cleanup references survive through nullable FK or independent pseudonymous key only for their retention window. |
| Media | Detach before deletion. Store cleanup state and object keys until object removal is confirmed. Delete eligible metadata/variants after the defined retention process. |
| Report/audit | Use case-specific retention and restricted access. Target resolution uses the typed stable key, which may become unavailable after deletion. |
| Activity | Null or remove identifying associations according to privacy deletion rules and retain only permitted nonidentifying aggregates/event history within the roadmap's retention policy. |

## 4. HTTP protocol, authentication and authorization

### Interface protocol

- JSON requests use `application/json`. Authenticated mutations require the issued session/challenge CSRF header and same-origin checks. Upload uses bounded multipart parsing only on its upload route.
- Ingress enforces global connection/request limits and body bounds before allocating expensive work. API wrappers validate supported method, trusted configured origin and content type, resolve the allowed principal, validate strict path/query/body schema, call the service and produce the typed response.
- Treat query parameters containing multiple/array values as invalid unless the contract specifically defines an array. Validate a numeric ID as a base-10 positive integer ≤ 2,147,483,647, UUIDs in the expected format, string/control character limits, enum values and cursor. Reject unexpected actor fields in mutations.
- Target resource lookup and visibility occur through the policy-aware service, including authorization recheck in sensitive transactions.
- Success and error responses use `Cache-Control: private, no-store` for auth/personalized/sensitive results. Use request IDs generated at ingress or server and echoed in headers/body. Media, health and SSE use their defined content types. Operational errors are sanitized and logged with request ID.

```ts
type Success<T> = { data: T; meta: { requestId: string; nextCursor?: string | null } }
type Failure = { error: { code: DomainErrorCode; message: string; fields?: Record<string, string> };
  meta: { requestId: string } }
```

Use 200 for successful reads or updates, 201 for immediate resource creation, and 202 for accepted asynchronous/auth email/lifecycle requests. Other codes are defined below. The change from existing top-level keys to the typed envelope ships together with the updated client helper. During the controlled migration any old route alias delegates to the same secure service and new actor policy.

### Credentials, normalization and cryptographic material

| Item | Concrete design |
| --- | --- |
| Password policy | 15–128 Unicode code points and an explicit 1,024-byte input maximum. No composition rules. Reject passwords found in the offline breached-password list (D-08: SecLists `xato-net-10-million-passwords.txt` at a pinned commit, entries of 15–128 code points, `data/breached-passwords.txt.gz` with its SHA-256 checked in CI) and passwords equal to or containing the username, display name, email local part or "mingrove", compared case-insensitively. No third-party call. Preserve whitespace and entered case. |
| Argon2id | Use `@node-rs/argon2` with explicit Argon2id algorithm (library value 2), at least 19,456 KiB memory, time cost 2 and parallelism 1. Measure a stronger practical configuration, for example 64 MiB/time cost 3, under the target hashing concurrency budget. Store the full PHC string with individual generated salt. On verified login optionally rehash stale parameters using the current policy. |
| Native library compatibility | The proof identified an ambient TypeScript const-enum incompatibility with `isolatedModules`. The explicit documented algorithm value 2 is compatible and is verified by checking the resulting Argon2id hash prefix and positive/negative password verification. Give that value a named constant in the implementation. |
| Opaque tokens | Generate 32 random bytes via Node crypto, encode base64url. Store SHA-256 digest for high-entropy session, challenge, invite, verification and reset credentials. Persist no raw tokens. |
| CSRF | Derive a token using HMAC-SHA-256 with a dedicated key over a purpose-prefixed session/challenge token. Return it in the verified `/api/auth/me` response, hold it in client memory and send in `X-CSRF-Token`. Compare exact fixed-length bytes in constant time. |
| TOTP | Use maintained `otplib` v13, 30-second time step, six-digit codes and the standard algorithm. Accept the current time step only (`epochTolerance: [0, 0]`, D-21), so a code lives at most 30 seconds (ASVS V6.5.5). Encrypt per-user secret with authenticated encryption, persist the last successful time step and enforce atomic replay prevention. |
| MFA encryption | AES-256-GCM through Node crypto, unique random 12-byte nonce, 16-byte authentication tag, key version and AAD binding to enrollment/user identity and purpose. Use independent, managed purpose-specific keys. Key failure denies affected operation. |
| Recovery codes | Generate eight independent high-entropy one-time codes, present once on confirmed enrollment/re-enrollment, and retain digests only. Consumption is atomic and tied to the active enrollment. |
| Secrets | Dedicated keys for MFA encryption/keyring, CSRF, cursor signing, privacy-safe audit references/invite binding and rate-limit identity hashes. Secret values supplied at runtime from a secret manager or local untracked test configuration. |

The Argon2id minimum and session handling follow the referenced security guidance. The chosen parameters, password screening, expiry policy and security checks become independently verified ASVS evidence. [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [otplib v13 documentation](https://otplib.yeojz.dev/guide/getting-started.html).

### Cookie and principal configuration

| Credential | HTTPS name | Attributes and default lifetime |
| --- | --- | --- |
| Member session | `__Host-mg-session` | HttpOnly, Secure, SameSite=Lax, Path=/, host-only. Browser expiry at absolute deadline. Server member expiry 7 days idle and 30 days absolute; privileged (moderator, administrator) 30 minutes idle and 8 hours absolute; sensitive operations need authentication within 5 minutes (D-05, with the risk analysis for ASVS V7.3.1 and V7.3.2). |
| Pre-auth/restricted challenge | `__Host-mg-challenge` | HttpOnly, Secure, SameSite=Lax, Path=/, host-only. Default five-minute sign-in/MFA challenge, ten-minute enrollment or verified restricted privacy context. |

Use explicit localhost-only development cookie names and allow non-Secure cookies only in that configuration. Never repeat tokens in JSON responses or use browser storage for credentials. For pre-session registration/login/verification/recovery POSTs, require valid configured Origin or permitted same-origin referrer and an application-specific request header with the expected JSON type. For requests carrying a valid session/challenge, require the session/challenge-bound CSRF token as appropriate. Accept only safe local return URLs.

### Browser security, transport and response headers

Use Next's `proxy.ts` to create a fresh random nonce for interactive HTML document requests. Overwrite any incoming nonce/header used by the internal rendering path and propagate the trusted nonce to Next's server-rendered document and CSP response. Use `getServerSideProps` for member, auth and other interactive pages, and wire nonce handling through `pages/_document.tsx` for framework scripts and the small pre-paint theme initializer. Static framework error fallback pages should render a useful heading and ordinary links without requiring script execution. Verify the actual 404/500 behavior and user-facing navigation. Keep credentialed API routes protected by their own service/route guards irrespective of the proxy matcher.

| Header or boundary | Production design |
| --- | --- |
| Content-Security-Policy (HTML) | Use a strict nonce policy. Default to same-origin resources, allow approved scripts by per-request nonce and `strict-dynamic`, permit bundled styles/fonts and same-origin media, `blob:` for local image previews and `data:` only where needed for generated MFA QR images. Keep script `unsafe-inline` and `unsafe-eval` disabled. Deny plugin/object content, external framing, unexpected form submissions, and external network connections. Use CSS classes or authorized nonce-bearing styles for dynamic UI. |
| `X-Frame-Options` | `DENY`, consistent with CSP `frame-ancestors 'none'`. |
| `X-Content-Type-Options` | `nosniff`, including error responses and media. Set explicit JSON, raster, SSE or ZIP content type. |
| `Referrer-Policy` | `no-referrer`, especially verification, reset, MFA, invite and privacy pages. |
| `Permissions-Policy` | Disable unused geolocation, camera and microphone permissions. Retain required same-origin sharing behavior and verify it in browsers. |
| `Strict-Transport-Security` | Emit from trusted HTTPS ingress, with a validated max-age of one year once the chosen host is confirmed HTTPS-only. Include subdomains only when their HTTPS operation is assured. |
| `Cross-Origin-Resource-Policy` | `same-origin` on member media and private API responses. No credentialed cross-origin API access. |
| Cache policy | Private/no-store for all account-related HTML, Next data requests, auth responses, member DTOs, errors with sensitive context, media, exports and SSE. Immutable fingerprinted public static JS/CSS/font files use normal public build-asset caching. |

Render user content as escaped text. If links are introduced, allow only the approved protocols and use appropriate external-link attributes. Bind every untrusted data value in SQL and reject arbitrary redirects. Configure the application origin explicitly. Client IP (D-07): the application reads the last `X-Forwarded-For` entry only when the TCP peer address (`req.socket.remoteAddress`) is inside `TRUSTED_PROXY_CIDRS`; otherwise it uses the peer address. Caddy, the only proxy in the reference deployment, overwrites `X-Forwarded-For`. Startup fails in a hosted environment if `TRUSTED_PROXY_CIDRS` is empty. In the built production app, exercise allowed page scripts, route transitions, media previews, TOTP QR, verification/reset, share and error routes, then assert that injected inline scripts, foreign embedding and cross-origin protected mutations are blocked. Review any CSP violations before enforcing the final policy. These are implementation security tests in M1 and the release gates. [Next.js Pages Router CSP guide](https://nextjs.org/docs/pages/guides/content-security-policy), [OWASP HTTP security headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).

### Account lifecycle state machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_EMAIL: register
    PENDING_EMAIL --> PENDING_MFA: verified email
    PENDING_MFA --> ACTIVE: verify initial MFA
    ACTIVE --> DEACTIVATED: verified deactivation
    DEACTIVATED --> ACTIVE: verified reactivation
    ACTIVE --> DELETION_PENDING: request deletion
    DEACTIVATED --> DELETION_PENDING: request deletion
    DELETION_PENDING --> ACTIVE: cancel if prior state active
    DELETION_PENDING --> DEACTIVATED: cancel if prior state deactivated
    DELETION_PENDING --> [*]: purge after grace
```

`moderation=CLEAR/SUSPENDED` remains an independent property. A suspended but otherwise active account may use a restricted verified privacy context for its own data rights. Reactivation of a voluntary lifecycle state cannot clear a staff suspension. Purge and expiry workers handle abandoned unverified accounts using the documented retention policy.

### Authentication state transitions

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Auth API / AuthService
  participant D as PostgreSQL
  B->>A: POST login(email,password)
  A->>D: Lookup canonical email and rate limits
  A->>A: Verify Argon2id (or dummy hash)
  A->>D: Create short-lived challenge, scoped to account state
  A-->>B: Challenge cookie + next action
  B->>A: POST MFA challenge(code) + CSRF
  A->>D: Lock account, challenge, enrollment
  A->>A: Verify code and matched time step
  A->>D: Consume challenge and update last accepted step
  A->>D: Create session and enforce session cap if eligible
  A-->>B: Secure session cookie + verified member state
  B->>A: GET auth/me
  A->>D: Check session digest, current account state/version
  A-->>B: Own-account DTO and CSRF value
```

| Flow | Required service behavior |
| --- | --- |
| Register | Normalize and validate profile/password, check the invite digest/expiry/intended email when required, reserve account/email capacity, create pending user and consume invitation in one transaction, enqueue verification delivery. Return generic email-based registration result. A publicly known taken handle may be reported separately. |
| Verify email | Link points to a trusted app URL with the token in the URL fragment. Landing page reads and clears the fragment and requests explicit POST confirmation. Lock token/user, check digest, purpose, unused/valid expiry and issued auth version. Consume it and move pending account to MFA enrollment state. |
| Login | Canonicalize email, enforce IP/account limits before expensive hashing, verify using real or dummy hash to reduce enumeration. Valid password issues only the appropriate restricted challenge. Unverified account is directed to verification, new enrollment to setup, active verified account to second-factor challenge, and deactivated/deletion-pending/suspended account to applicable restricted recovery/privacy action. |
| MFA enroll/confirm | After eligible pre-auth or fresh full authentication, generate a pending secret, encrypt it, return authorized provisioning URI/QR data and confirm a valid fresh TOTP before replacing active enrollment. Create eight recovery codes, display once, update auth version and revoke/rotate earlier sessions. A re-enrollment appends `CREDENTIALS_CHANGED {reason: MFA_REENROLLED}`. Initial eligible confirmation issues full session. |
| MFA challenge | Admit the request through the account's second-factor limit (`auth.factor.account`, 10 failures per 15 minutes, D-02). Lock user and challenge and active enrollment. Verify code using the current time step only and require it to exceed stored last accepted step. A wrong code increments `failedAttempts` with a conditional update (`< 5`); the fifth failure consumes the challenge, so the member must enter the password again. On success update the counter, consume the challenge and invalidate any outstanding `RECOVER_FACTOR` token atomically. A success for ordinary login creates a new opaque member session. Lifecycle recovery creates a distinct, short-lived challenge record with newly generated token digest, verified factor time, auth version and permitted lifecycle purpose. Rotate the restricted cookie to that new record. |
| Recovery code | Use password-established challenge, look up digest tied to active enrollment, consume exactly once under transaction and finish the same factor-verification transition. Wrong recovery codes count toward the same per-challenge and per-account limits as TOTP codes. |
| Lost factor (D-03) | From a LOGIN_MFA challenge, `POST /api/auth/mfa/lost` creates one `RECOVER_FACTOR` token (`notBefore` now + 72 h, `expiresAt` now + 10 days) and emails the member at once with the date and a note that signing in normally cancels the request. Any full sign-in, password change or reset invalidates the token. After `notBefore`, `/auth/recover-factor` posts the token and the current password to `POST /api/auth/recover-factor`, which in one transaction consumes the token, revokes the enrollment and recovery codes, increments `authVersion`, revokes all sessions and appends `CREDENTIALS_CHANGED {reason: FACTOR_RECOVERED}`. The next sign-in routes to `ENROLL_MFA`. Identity proofing equals enrollment: password and control of the email address (ASVS V6.4.4). |
| Reauthentication | From a current session, verify password, create linked REAUTH challenge, confirm the existing second factor, revoke previous session and rotate a new session with current authentication time. Sensitive writes require authentication within the previous five minutes. |
| Forgot/reset password | Neutral response, bounded queued mail, purpose-bound token. On reset lock user/token, consume once, store new hash, advance auth version, revoke sessions/challenges, invalidate a pending `RECOVER_FACTOR` token and append `CREDENTIALS_CHANGED {reason: PASSWORD_RESET}`. Preserve active MFA (ASVS V6.4.3); subsequent login still requires factor verification. |
| Change password | Require fresh authenticated session, current/new password and new-password policy. Change hash, increment auth version, revoke earlier sessions and append `CREDENTIALS_CHANGED {reason: PASSWORD_CHANGED}` in the transaction. Return a fresh eligible session for the successfully reauthenticated member. |
| Session read | Hash cookie and find valid unrevoked session. Verify user active/clear/verified state, auth version, expiry and required factor. Refresh idle timestamp using a bounded update policy (at most once per five minutes and within absolute expiry). |
| Session caps | Within the locked account login transaction, allow at most five member or two privileged sessions. Revoke oldest excess active session(s) before creating the new one. |
| Logout and session management | Revoke current session server-side then clear cookie. List own sessions using record UUID, times and privacy-conscious device label. Require fresh authentication for revoking other sessions/all sessions; admin revocation is scoped/audited. |

### Authorization policy and query predicates

Define a verified member as an active, clear, email-verified account with a valid session issued after required MFA. Each auth operation has an explicit allowed challenge purpose. A verified restricted privacy context permits only its intended own-account operations, such as reactivation, cancellation of deletion, privacy export or deletion under the lifecycle policy. It does not authorize social routes.

| Capability | Member | Moderator | Administrator |
| --- | --- | --- | --- |
| Read eligible social content; create eligible interactions | Own verified identity | Same | Same |
| Edit/delete own profile/post; authorized comment deletion | Own resources; parent post owner may delete comment | Same for ordinary social paths | Same |
| Own export, session and account/privacy controls | Own identity with required fresh proof | Own only | Own only |
| Report unwanted interaction | Yes | Yes | Yes |
| Review reports, hide/restore eligible content, suspend/reactivate regular member | Denied | Audited scoped operation | Audited operation |
| Change staff roles or staff account status | Denied | Denied | Fresh authentication and protected target rules |
| Review operational audit, issue invites, change emergency controls, revoke other accounts' sessions | Denied | Only report-specific context allowed | Fresh authentication and explicit audit |

Moderators cannot act above their permitted staff scope. Administrator role changes prevent self-elevation and loss of the last active administrator, and revoke affected sessions. Staff investigation has an explicit, audited service context restricted to the report or authorized administrative operation. Ordinary social endpoints always use the member visibility rules.

#### Visibility and interaction functions

```text
accountIsVisible(target):
    target.lifecycle == ACTIVE && target.moderation == CLEAR
    && target.emailVerifiedAt exists

pairIsAllowed(viewer, target):
    viewer is eligible && accountIsVisible(target)
    && no Block(viewer,target) && no Block(target,viewer)

postIsVisible(viewer, post):
    post.moderation == VISIBLE && pairIsAllowed(viewer,post.author)

commentIsVisible(viewer, comment):
    comment.moderation == VISIBLE && postIsVisible(viewer,comment.post)
    && pairIsAllowed(viewer,comment.author)

canInteract(viewer, target):
    target exists and is visible under the corresponding predicate
```

Use the member's authorized self-view for their own eligible profile. Use these predicates in SQL/Prisma filtering **before** applying a cursor/limit; avoid filtering a page of unbounded or ineligible rows in the browser. Use the same checks for counts, direct URLs, media reads, saved items, notifications and personal analytics. Return 404 for nonexistent/invisible target resources to avoid revealing hidden identifiers. Return 403 when an existing visible resource is known but the requested operation is unauthorized.

Mute is unilateral and presentation-specific. Apply it to ordinary feed/recommendation results, inline reply previews where configured, and the muting member's optional product notifications in V2. Explicit eligible profile/post/search navigation remains available, as do normal allowed interactions. Community statistics use one population for all eight metrics, eligible members and their visible content, and are the same for every viewer (D-12).

## 5. REST API contract

### DTOs

[`design/api/openapi.yaml`](design/api/openapi.yaml) specifies every request and response field, error code per operation, access code, CSRF and idempotency rule, rate-limit scope and feature key. The TypeScript below summarizes the main shapes. Regenerate the OpenAPI file with `python3 design/api/build_openapi.py` after a contract change and lint it with `npx @redocly/cli lint --config design/api/redocly.yaml design/api/openapi.yaml`.

All timestamps are ISO strings. All ordinary user/post/comment IDs are positive Int values. Other resource IDs are UUID strings. Enum values are explicit, and field arrays/cursors are bounded by the shared validators.

```ts
type ImageRef = { id: UUID; smallUrl: string; largeUrl: string; width: number; height: number }
type MemberSummary = { id: AccountId; username: string; displayName: string; avatar: ImageRef | null }
type MemberProfile = MemberSummary & {
  bio: string; createdAt: Instant;
  counts: { posts: number; followers: number; following: number };
  relationship: { isSelf: boolean; isFollowing: boolean; isMuted: boolean; canInteract: boolean }
}
type OwnProfile = MemberProfile & { updatedAt: Instant }
type SafetyListItem = { id: AccountId; username: string | null; displayName: string | null;
  createdAt: Instant }
type PostDto = {
  id: ResourceId; author: MemberSummary; content: string;
  image: (ImageRef & { altText: string }) | null; createdAt: Instant;
  editedAt?: Instant | null; version?: number;
  counts: { likes: number; comments: number };
  viewer: { liked: boolean; saved?: boolean };
  capabilities: { canDelete: boolean; canEdit: boolean; canReply: boolean; canReport: boolean }
}
type CommentDto = {
  id: ResourceId; postId: ResourceId; author: MemberSummary;
  content: string; createdAt: Instant;
  capabilities: { canDelete: boolean; canReport: boolean }
}
type OwnPrivacyStatus = {
  lifecycle: "PENDING_EMAIL" | "PENDING_MFA" | "ACTIVE" | "DEACTIVATED" | "DELETION_PENDING";
  moderation: "CLEAR" | "SUSPENDED";
  deletionGraceEndsAt: Instant | null
}
type OwnAccount = OwnPrivacyStatus & {
  id: AccountId; username: string; displayName: string; email: string;
  role: "MEMBER" | "MODERATOR" | "ADMIN";
  emailVerified: boolean; mfaEnrolled: boolean; profile: OwnProfile; updatedAt: Instant
}
type PendingChallenge = {
  next: "VERIFY_EMAIL" | "ENROLL_MFA" | "VERIFY_FACTOR";
  csrfToken: string; expiresAt: Instant
}
type AuthView =
  | { state: "ANONYMOUS" }
  | ({ state: "CHALLENGE" } & PendingChallenge)
  | { state: "RESTRICTED"; next: "REACTIVATE" | "CANCEL_DELETION" | "PRIVACY_STATUS";
      accountStatus: OwnPrivacyStatus; csrfToken: string; expiresAt: Instant }
  | { state: "MEMBER"; account: OwnAccount; csrfToken: string;
      expiresAt: Instant; authenticatedAt: Instant; pendingReauth?: PendingChallenge }
type SessionDto = { id: UUID; deviceLabel: string | null; createdAt: Instant;
  lastSeenAt: Instant; expiresAt: Instant; isCurrent: boolean }
type StagedAssetDto = ImageRef & { purpose: "AVATAR" | "POST"; state: "STAGED"; expiresAt: Instant }
type ExportDto = { id: UUID; state: "QUEUED" | "RUNNING" | "READY" | "FAILED" | "CANCELED" | "EXPIRED";
  createdAt: Instant; expiresAt: Instant | null; byteSize: number | null;
  errorCode: "EXPORT_TOO_LARGE" | "INTERNAL_ERROR" | null }   // set when FAILED (D-14)
type DeletionDto = { state: "REQUESTED" | "PURGING" | "CANCELED" | "COMPLETED"; graceEndsAt: Instant }
type CommunityStatsDto = {
  totalUsers: number; totalPosts: number; totalComments: number; totalLikes: number; totalFollows: number;
  averagePostsPerUser: number; averageFollowersPerUser: number;
  mostFrequentWord: { word: string | null; count: number }
  computedAt: Instant   // snapshot time (D-12)
}
type NotificationDto = { id: UUID; kind: "LIKE" | "COMMENT" | "FOLLOW"; actor: MemberSummary;
  postId: ResourceId | null; commentId: ResourceId | null; occurredAt: Instant; readAt: Instant | null }
type ProductNotificationPreferences = { likes: boolean; comments: boolean; follows: boolean; pauseAll: boolean }
```

Map Prisma selections into these shapes explicitly. Nested authors, profiles, comments, notification actors, exports and staff views each use their own field allowlist. No member-facing DTO contains email for other members, password hashes, token digests, key or journal identifiers, staff notes, raw storage keys or private internal state. The own-account DTO exposes only the signed-in/restricted member's appropriate fields.

Other contract-level results:

- `ReportDto` (staff) has report UUID, target kind, available target ID/status and permitted excerpt, category, explanation, review state, timestamps, assigned reviewer display label, resolution note and report-scoped capabilities. Reporter identity is limited to the authorized moderation need; email is excluded. Reporter receipt returns only report ID and accepted state.
- `AuditDto` (admin) has event UUID, permitted actor display/reference, target type and restricted reference, action, reason, created time, and optional report ID. No arbitrary raw audit payload.
- `TrendDto` (V2) has selected range, UTC/display timezone, coverage start, ordered dated buckets, counts/formulas and comparison values. Include demo dataset label from environment configuration.
- `FeatureControlDto` has key, configured enabled state, effective enabled state, version, update time and safe availability reason.
- `InviteDto` (admin) has invite UUID, created/expiry timestamps, derived AVAILABLE/USED/EXPIRED/REVOKED state and whether it was email-bound. The original invite URL is presented only at issuance.
- The staff account status DTO includes the authorized account ID, handle/display name, role, lifecycle, moderation and `updatedAt` concurrency stamp. Scope it to the permitted administrative operation. Staff find accounts with `GET /api/admin/users?q=` (handle or display-name prefix, at least two characters); every search writes an `ACCOUNT_LOOKUP` audit row with the result count but not the query text (D-15).

The OpenAPI file defines each of these shapes field by field.

`OwnProfile.updatedAt` is an owner-only edit concurrency stamp. Ordinary profile DTOs omit it. `SafetyListItem` permits management of an existing own safety relationship, with minimal current handle/display label when available and a generic unavailable-account label otherwise. It contains no profile fields or avatar URLs. Restricted authentication responses disclose only the verified lifecycle/privacy status needed for their allowed action. Map challenge `next` values to the fixed authentication and account-status page routes. Recovery-code entry is available on the factor-verification page.

### Error behavior

| Status | Error code and use |
| --- | --- |
| 400 | VALIDATION_ERROR, TOKEN_INVALID or INVITE_INVALID for malformed or invalid eligible request/token. |
| 401 | AUTH_REQUIRED, SESSION_EXPIRED, INVALID_CREDENTIALS. Clear expired session/challenge cookies where appropriate. |
| 403 | FORBIDDEN, ACCOUNT_RESTRICTED, MFA_REQUIRED, REAUTH_REQUIRED, CSRF_INVALID. |
| 404 | NOT_FOUND for missing/invisible resources, including another member's private item or unavailable media. |
| 405 | HTTP method disallowed, provide `Allow`. |
| 409 | CONFLICT, STALE_VERSION, IDEMPOTENCY_CONFLICT, OPERATION_PENDING (an export not ready yet), EXPORT_TOO_LARGE. |
| 413 | PAYLOAD_TOO_LARGE. |
| 415 | UNSUPPORTED_MEDIA or invalid content type. |
| 429 | RATE_LIMITED or QUOTA_EXCEEDED with appropriate Retry-After information when reset time is known. |
| 503 | FEATURE_PAUSED or SERVICE_UNAVAILABLE, including a missing required authorization or quota prerequisite. |
| 500 | INTERNAL_ERROR, sanitized message and internal request-ID correlation. |

The message shown to members for each code is fixed in section 7 ("Error messages") and in the OpenAPI extension `x-user-messages`.

### Pagination and filtering

Use one central cursor contract implemented for each collection when its feature is developed. Ordinary list limit defaults to 20 and is capped at 50. Suggestions default to 3 and cap at 10. Encode and sign a versioned cursor payload containing list kind, normalized filter/sort fingerprint, viewer identity key or permitted scope, and last item's sort values (UTC creation/ID, handle/ID or deterministic search ranking/ID). Validate signature, schema and scope. The signature prevents cursor tampering; current permissions are still evaluated from the verified request.

- Chronological lists use descending `(createdAt, id)` or their domain occurrence/ID pair.
- Comments use ascending `(createdAt, id)` for thread reading. User discovery orders `(username, id)` ascending.
- Use explicit greater/less-than tuple or equivalent Prisma OR predicates with stable tie-breaker. This survives deletion of the previous cursor resource. Query limit+1, return at most limit and a continuation cursor when more eligible rows exist.
- List reads use current eligibility at each page. Client deduplication by resource ID and explicit refresh handle intervening edits/inserts/visibility changes. Document the snapshot behavior in OpenAPI and tests.

```text
GET /api/posts?scope=following&limit=20&cursor=<opaque>
200 { data: { items: [PostDto...] }, meta: { requestId, nextCursor: "<opaque>" } }
```

### Endpoint specification

Use the following access vocabulary.

| Code | Meaning |
| --- | --- |
| A | Visitor or caller holding the applicable purpose-bound token. Validate pre-auth origin/header and rate limits. |
| C | Restricted challenge of the required purpose, with challenge CSRF where applicable. |
| M | Verified member session, current lifecycle/moderation/role checks. |
| F | M with recent authentication, including MFA, within five minutes. |
| P | Fresh member or eligible restricted privacy context with verified password and required second factor. Only own-account recovery/privacy operations. |
| S | Moderator/administrator with the exact capability. Fresh proof for mutations. |
| D | Administrator with fresh proof for sensitive actions, or administrator session for authorized reads. |

Unless specified, successful JSON values are placed in `data`, and all protected POST/PUT/PATCH/DELETE requests use CSRF validation. A UUID `Idempotency-Key` header is required on exactly five endpoints that create a new row on every call: `POST /api/posts`, `POST /api/comments`, `POST /api/uploads`, `POST /api/admin/invites` and `POST /api/admin/moderation/actions` (D-20). Every other mutation is idempotent by construction: open reports, exports and deletion requests are unique per member, relationships are desired-state writes, edits carry `expectedUpdatedAt` or `expectedVersion`, and a repeated delete returns 404, which the client treats as done. The server stores only a committed receipt/status and resource reference for up to 24 hours. A retry with the same canonical payload and principal returns an authorized reconstructed result; reuse with different input returns IDEMPOTENCY_CONFLICT. Issued invitation URLs and recovery codes are one-time secrets that cannot be reconstructed from a receipt. An invite retry returns its existing ID, expiry and `inviteUrl: null`; the administrator may revoke and reissue it. A member who loses newly issued recovery codes must use the existing verified factor and fresh authentication to rotate the enrollment/codes securely.

#### V1.0 authentication and account security

| Method/path | Access | Validated input | Success payload |
| --- | --- | --- | --- |
| POST `/api/auth/register` | A | username, displayName (optional defaults to username), email, password, inviteToken when required | 202 `{accepted:true}`; verification mail queued if eligible. |
| POST `/api/auth/login` | A | email, password | 200 `AuthView` challenge/restricted state, pre-auth cookie. |
| GET `/api/auth/me` | A/C/M | No query | 200 `AuthView`, including anonymous state. For an eligible member with a valid linked REAUTH challenge, include its `pendingReauth`. Clear invalid expired cookie. |
| POST `/api/auth/verify-email` | A | token | 200 `{verified:true,next:"LOGIN"}`. |
| POST `/api/auth/resend-verification` | A | email | 202 `{accepted:true}`, generic response. |
| POST `/api/auth/forgot-password` | A | email | 202 `{accepted:true}`, generic response with bounded delivery. |
| POST `/api/auth/reset-password` | A | token, newPassword | 200 `{reset:true,next:"LOGIN"}`, revoke existing sessions/challenges. |
| POST `/api/auth/reauth` | M | currentPassword | 200 member `AuthView` with `pendingReauth`, linked REAUTH challenge cookie. |
| POST `/api/auth/mfa/enroll` | C ENROLL_MFA or F | Empty JSON | 201 `{enrollmentId,provisioningUri,expiresAt}` no-store. |
| POST `/api/auth/mfa/confirm` | C ENROLL_MFA or F | enrollmentId (UUID), code (six digits) | 200 `{auth:AuthView,recoveryCodes:string[]}`; one-time display and authorized rotated/new session. |
| POST `/api/auth/mfa/challenge` | C | code (six digits) | 200 `AuthView`, issue full session or restricted verified context. |
| POST `/api/auth/mfa/recovery` | C | recoveryCode | 200 `AuthView` following atomic code consumption. |
| POST `/api/auth/mfa/lost` | C LOGIN_MFA | Empty JSON | 202 `{accepted:true,notBefore}`; starts lost-factor recovery (D-03); a repeat returns the outstanding request. |
| POST `/api/auth/recover-factor` | A with RECOVER_FACTOR token | token, password | 200 `{recovered:true,next:"LOGIN"}` after `notBefore`; CONFLICT before it. |
| POST `/api/auth/change-password` | F | currentPassword, newPassword | 200 `AuthView` with eligible rotated session. |
| GET `/api/auth/sessions` | M | No query (bounded by cap) | 200 `{items:SessionDto[]}`. |
| DELETE `/api/auth/sessions/[id]` | F | Session UUID path, no body | 200 `{revoked:true}`; own record only. |
| POST `/api/auth/logout` | M/C or anonymous idempotent | Empty JSON | 200 `{loggedOut:true}`; revoke valid record(s), clear cookies. |
| POST `/api/auth/logout-all` | F | Empty JSON | 200 `{loggedOut:true}`; revoke all own sessions and clear cookies. |

Unauthorized challenges, replay/expiry and incorrect credentials/factors return neutral TOKEN_INVALID/INVALID_CREDENTIALS or SESSION_EXPIRED as appropriate. Reauthentication returns REAUTH_REQUIRED before sensitive side effects if freshness is missing. Session `expiresAt` communicates the earlier of idle and absolute expiry at the current evaluation. Challenge `expiresAt` is the server-side challenge expiry. For a pending reauthentication, factor endpoints use the separate challenge-bound CSRF value and cookie, with the linked member session verified in the same transaction.

#### V1.0 privacy and lifecycle

| Method/path | Access | Validated input | Success payload |
| --- | --- | --- | --- |
| POST `/api/account/deactivate` | F | confirmation literal `DEACTIVATE` | 200 `{lifecycle:"DEACTIVATED"}`; journal entry in the same transaction; revoke session(s). |
| POST `/api/account/reactivate` | C REACTIVATE with verified factor | Empty JSON | 200 `AuthView` after eligible reactivation. |
| POST `/api/account/deletion` | P | confirmation literal `DELETE` | 202 `DeletionDto` with deadline; a repeat returns the open request with 200. |
| POST `/api/account/deletion/cancel` | C CANCEL_DELETION with verified factor | Empty JSON | 200 `{lifecycle}`; restore the prior eligible state. |
| POST `/api/account/exports` | P | Empty JSON | 202 `ExportDto` queued; a repeat returns the outstanding export with 200. |
| GET `/api/account/exports` | M or applicable verified restricted owner | Cursor, limit | 200 `{items:ExportDto[]}` ordered by creation and ID, for retained own requests and recovery after reload. |
| GET `/api/account/exports/[id]` | M or applicable verified restricted owner | Export UUID path | 200 `ExportDto`. |
| GET `/api/account/exports/[id]/download` | P | Export UUID path | 200 private ZIP attachment stream, ready and unexpired owner only. |

Lifecycle conflicts and an expired cancellation grace produce CONFLICT. OPERATION_PENDING is used only for an export that is not ready. A restricted account receives its permitted lifecycle status through its verified recovery context. Downloading an expired or other member's artifact returns 404; an owned artifact still processing returns an explicit conflict.

#### V1.0 core product and media

| Method/path | Access | Validated input | Success payload |
| --- | --- | --- | --- |
| GET `/api/users` | M | q (optional, max 80 chars), mode=people/suggested, cursor, limit | `{items:MemberProfile[]}`. Use small bounded suggestions query. |
| GET `/api/users/[id]` | M | User ID path | `OwnProfile` for self, `MemberProfile` for other eligible accounts. |
| PUT `/api/users/[id]` | M, owner | expectedUpdatedAt, at least one of username, displayName, bio, avatarAssetId (UUID or explicit null) | 200 `OwnProfile`. |
| GET `/api/users/[id]/followers`, `/following` | M | Profile path ID, cursor, limit | `{items:MemberSummary[]}` with eligible relationships. |
| GET `/api/posts` | M | scope=following/profile, authorId required for profile only, cursor, limit | `{items:PostDto[]}`. V2 adds latest and media=any/only. |
| POST `/api/posts` | M | content, optional imageAssetId and imageAltText together; `Idempotency-Key` header | 201 `PostDto`. |
| GET `/api/posts/[id]` | M | Post path ID | `PostDto`; comments loaded separately. |
| DELETE `/api/posts/[id]` | M, owner | Post ID, no body | 200 `{deleted:true,id}`. |
| GET `/api/posts/[id]/comments` | M | Post ID, cursor, limit | `{items:CommentDto[]}`, ascending thread order. |
| POST `/api/comments` | M | postId, content; `Idempotency-Key` header | 201 `CommentDto`. |
| DELETE `/api/comments/[id]` | M with comment/post ownership | Comment ID, no body | 200 `{deleted:true,id}`. |
| POST / DELETE `/api/likes` | M | POST JSON postId; DELETE query postId | 200 `{liked:boolean,likeCount:number}`. |
| POST / DELETE `/api/follows` | M | POST JSON targetId; DELETE query targetId | 200 `{following:boolean}`. |
| GET `/api/blocks`, `/api/mutes` | M | Cursor, limit | Own safety list `{items:SafetyListItem[]}`. |
| POST / DELETE `/api/blocks`, `/api/mutes` | M | POST JSON targetId; DELETE query targetId | 200 `{blocked:boolean}` or `{muted:boolean}`; blocks are journaled in the same transaction. |
| POST `/api/uploads` | M | Multipart purpose=AVATAR/POST, one file; `Idempotency-Key` header | 201 `StagedAssetDto`. |
| GET `/api/media/[id]` | M, asset visibility | Asset UUID, variant=small/large, optional If-None-Match | 200 sanitized `image/webp` stream with a strong ETag, or 304 after authorization (D-16). |
| GET `/api/stats` | M | No query | `CommunityStatsDto` from the statistics snapshot (D-12). |

The old `POST /api/users` registration path may delegate to the new registration service while updating the browser together. The existing `authorId` profile filter can be mapped to `scope=profile` and `feed=1` to `scope=following` during the documented transition. The old mutation actor and viewer-ID contracts are rejected after the secure client/server change.

#### V1.0 safety and administration

| Method/path | Access | Validated input | Success payload |
| --- | --- | --- | --- |
| POST `/api/reports` | M | targetKind=USER/POST/COMMENT, targetId, reason enum, explanation ≤500, optional blockTarget | 201 `{reportId,state:"PENDING"}`; a repeat while open returns it with 200. |
| GET `/api/admin/reports` | S | state, cursor, limit | `{items:ReportDto[]}`. |
| GET `/api/admin/reports/[id]` | S | Report UUID | Authorized report context `ReportDto`. |
| PATCH `/api/admin/reports/[id]` | S, fresh | state=RESOLVED/DISMISSED (V2 includes IN_REVIEW), resolutionNote, expectedUpdatedAt | 200 `ReportDto`. |
| GET `/api/admin/users` | S | q (2–80 characters, handle or display-name prefix), cursor, limit | `{items:StaffAccountStatusDto[]}`; audited (D-15). |
| GET `/api/admin/users/[id]` | S scoped to review | User ID | Minimal permitted moderation summary and status. |
| PATCH `/api/admin/users/[id]` | S/D, fresh per action | moderation=CLEAR/SUSPENDED or role (one change), reason, expectedUpdatedAt | 200 authorized account status summary. |
| POST `/api/admin/moderation/actions` | S, fresh | targetKind=POST/COMMENT, targetId, action=HIDE/RESTORE, reason, reportId optional; `Idempotency-Key` header | 200 `{actionId,moderation}`. |
| GET `/api/admin/audit` | D | Optional type/target filter, cursor, limit | `{items:AuditDto[]}`. |
| GET `/api/admin/invites` | D | State, cursor, limit | 200 `{items:InviteDto[]}`. |
| POST `/api/admin/invites` | D, fresh | Optional intendedEmail; `Idempotency-Key` header | 201 `{inviteId,inviteUrl:string|null,expiresAt}`; URL shown once. |
| DELETE `/api/admin/invites/[id]` | D, fresh | Invite UUID | 200 `{revoked:true}`. |
| GET `/api/admin/controls` | D | No query | 200 `{items:FeatureControlDto[]}` bounded to the configured feature registry. |
| PATCH `/api/admin/controls` | D, fresh | key (D-22), enabled, expectedVersion, reason | 200 `FeatureControlDto`. |
| POST `/api/admin/sessions/revoke` | D, fresh | Exactly one of userId or all=true, reason | 200 `{revokedCount}` with audit entry. |
| GET `/api/health/live` | Infrastructure | No query | 200 minimal `{status:"live"}`. |
| GET `/api/health/ready` | Infrastructure | No query | 200 `{status:"ready"}` or sanitized 503 unready. |

#### V2.0 advanced product

| Method/path | Access | Validated input | Success payload |
| --- | --- | --- | --- |
| PATCH `/api/posts/[id]` | M, owner | expectedVersion, content, optional imageAssetId (UUID or null), imageAltText as applicable | 200 `PostDto` with incremented version and editedAt. |
| GET `/api/search` | M | q, type=people/posts, cursor, limit | `{items:MemberProfile[]}` or `{items:PostDto[]}` by type. |
| GET `/api/bookmarks` | M | Cursor, limit | `{items:PostDto[]}`. |
| POST / DELETE `/api/bookmarks` | M | POST JSON postId; DELETE query postId | 200 `{saved:boolean}`. |
| GET `/api/notifications` | M | filter=all/unread, cursor, limit | `{items:NotificationDto[],unreadCount:number}`. |
| PATCH `/api/notifications/[id]/read` | M | Notification UUID, empty JSON | 200 `{read:true,unreadCount}`. |
| POST `/api/notifications/read-all` | M | Empty JSON | 200 `{read:true,unreadCount}`. |
| GET `/api/notifications/stream` | M | Cookie-authenticated same-origin stream | SSE, event `inbox.changed` with minimal invalidation payload. |
| GET / PATCH `/api/account/notification-preferences` | M | PATCH subset of four preference booleans | 200 `ProductNotificationPreferences`. |
| GET `/api/analytics/me` | M | range=7/30/90, timezone | 200 `TrendDto` for own activity. |
| GET `/api/admin/analytics` | D | range=7/30/90, timezone | 200 authorized operational `TrendDto`. |

All list rows and counts use the applicable visibility filters. Every endpoint has HTTP tests for successful and denied requests, validation/schema errors, and the relevant state/ownership conditions. An open-resource ID is never itself authorization.

### Input boundary examples

```ts
// Example contract construction in lib/contracts/posts.ts.
const textBound = (max: number) => z.string().trim().refine(
  value => Array.from(value).length >= 1 && Array.from(value).length <= max
)
const CreatePost = z.object({
  content: textBound(280),
  imageAssetId: z.uuid().optional(),
  imageAltText: textBound(300).optional()
}).strict().refine(
  value => Boolean(value.imageAssetId) === Boolean(value.imageAltText)
)
```

Password validation is separate and does not trim. Validate date ranges, IDs, query repetition, email canonicalization, and optional-field/explicit-null semantics in dedicated shared schemas. Use the verified principal from API context in place of any client actor property.

## 6. Domain workflows and transaction design

### Transaction and concurrency contract

Every service transaction follows D-01. The reference implementation is [`design/validation/scripts/lib/tx.mjs`](design/validation/scripts/lib/tx.mjs), tested against PostgreSQL by the harness. Port it to `lib/server/db/transaction.ts` with Prisma's interactive transaction client.

1. **Isolation.** READ COMMITTED for every transaction. REPEATABLE READ and SERIALIZABLE are not used in V1: under REPEATABLE READ the lock-then-check pattern reads from a snapshot taken before the lock wait, and the harness's negative control shows a follow surviving a committed block in both commit orders.
2. **Lock order.** Take locks in their own statements, before any query that depends on them, in this order: member rows by ascending ID; then member-pair advisory locks; then resource rows (post, then comment, then other rows in key order). Never lock a member row after a resource row. After the locks, re-read every state the decision depends on.
3. **Lock modes.** Interactions take `FOR SHARE` on the members involved, so many members can like or reply to one author at once; lifecycle, moderation, role, credential and profile changes take `FOR UPDATE`, so they wait for in-flight interactions and bind every later one. Any follow, block, like or comment between two members also takes `pg_advisory_xact_lock(low_id, high_id)`; the two-key advisory space is reserved for member pairs, and named singletons such as the journal shipper use the one-key space.
4. **Timeouts and retries.** Each transaction sets `lock_timeout = 2s` and `statement_timeout = 5s` as its first statement. Deadlock (`40P01`) and lock timeout (`55P03`) are retried, three attempts in total with 20–60 ms of jitter. Any other error, and the third failure, goes to the HTTP error mapper (CONFLICT for exhausted retries). WP2 includes a test that provokes both errors through the Prisma client and checks the mapper classifies them as retryable.
5. **No external work inside.** Email, uploads to storage, object deletion and other external calls never run inside a transaction; the transaction inserts a `MaintenanceJob` row instead. A retried function therefore has no side effects to repeat.

| Operation | Locks, in order |
| --- | --- |
| Like, unlike | Actor and post author `FOR SHARE`; pair (actor, author); post `FOR SHARE` |
| Create comment | Actor and post author `FOR SHARE`; pair (actor, author); post `FOR SHARE` |
| Delete comment | Actor, post author and comment author `FOR SHARE`; post `FOR SHARE`; comment `FOR UPDATE` |
| Follow, unfollow, block, unblock | Actor and target `FOR SHARE`; pair (actor, target) |
| Report (with optional block) | Reporter and target member `FOR SHARE`; pair when blocking |
| Create post | Actor `FOR SHARE`; staged asset `FOR UPDATE` |
| Delete own post | Actor `FOR SHARE`; post `FOR UPDATE` |
| Profile update, password or MFA change, deactivation, deletion request, purge | Member `FOR UPDATE`; assets `FOR UPDATE` where attached or released |
| Suspension, role change | Target member `FOR UPDATE` (the staff actor's eligibility comes from the verified session) |
| Staff hide or restore | Post or comment `FOR UPDATE` |

```ts
// lib/server/db/transaction.ts — shape of the port (see tx.mjs for the tested logic)
export async function withTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', '2000ms', true), set_config('statement_timeout', '5000ms', true)`
        return await work(tx)
      }, { isolationLevel: "ReadCommitted", maxWait: 2000, timeout: 10000 })
    } catch (error) {
      if (!isRetryableDatabaseError(error) || attempt >= 3) throw error   // 40P01, 55P03 only
      await sleep(20 * attempt + Math.random() * 20)
    }
  }
}

// A service method: locks first, then checks, then writes.
await withTransaction(async tx => {
  const members = await locks.shareMembers(tx, [actor.userId, post.authorId])
  await locks.pair(tx, actor.userId, post.authorId)
  const target = await posts.shareVisible(tx, post.id)
  policy.requireInteraction(members, target)          // eligibility and block checks on fresh rows
  await likes.insertIfAbsent(tx, actor.userId, post.id)
})
```

A restriction that commits first (block, suspension, deletion request, session revocation) therefore prevents a contested action; an action that commits first is then undone or hidden by the restriction's own effects (a block removes both follows; a suspension hides content through the visibility predicates). Read authorization is evaluated for each request under current verified state. Media and export streams are bounded and authorized at access time.

For profile, report and administrative account updates that use `expectedUpdatedAt`, compare the exact UTC millisecond timestamp against the locked row. Advance that row's concurrency timestamp monotonically on every relevant write, even if two writes have the same clock millisecond (use the greater of the current trusted time and the previous timestamp plus one millisecond). Return the new stamp in the authorized result. This makes stale-write detection deterministic. V2 post edits use the explicit integer version instead.

The harness runs these rules against PostgreSQL: block and follow in both orders, the REPEATABLE READ negative control, concurrent likes on one author with a waiting suspension, lock-timeout retry, revocation before a sensitive write, and the final quota unit under ten competing connections.

### 6.1 Authentication persistence, email and abuse admission

Implement credentials through `PasswordService`, `SessionService`, `ChallengeService`, `MfaService` and the cohesive `AuthService` orchestration. A narrow set of crypto helpers performs generate/hash/verify/encrypt/decrypt operations with purpose-specific keys and typed inputs.

1. Resolve required environment, client origin and request schema. Derive rate-limit subject keys using a secret HMAC over the normalized account identifier or the client IP derived by the D-07 rule. Use a separate inexpensive request-admission counter before scheduling password hashing and cap concurrent Argon2id work.
2. For a failed sign-in, return the same generic credentials message and status regardless of account existence, and use a dummy precomputed Argon2id hash to approximate the password work for an absent account. Record failed/account attempts and apply the defined backoff. Never log raw credentials or the derived credential/invite tokens.
3. Use a purpose-bound opaque challenge cookie for an authenticated password step, enrollment or restricted recovery. The DB stores only digest, version, purpose, expiry, linked session where required and completion state.
4. For TOTP, verify with the maintained v13 library against the current time step only (D-21), obtain the matched time step, and atomically require/update a step greater than the stored one in the locked enrollment transaction. Count wrong codes per challenge (five at most) and per account (ten per 15 minutes) as D-02 specifies. Consume the challenge and any recovery code exactly once. Initial pending-enrollment confirmation and replacement are atomic with old-factor retirement, new recovery codes, auth version change and affected session revocation.
5. In an eligible login/reauth transaction, capture one trusted timestamp, lock the user, check all current states and active enrollment, revoke sessions as required by the cap or credential change, and persist the new digest/expiry/version. Return the cookie after successful commit. Credential changes append their `CREDENTIALS_CHANGED` journal entry in the same transaction (section 6.5).
6. Verify session expiry against both idle and absolute times. For ordinary reads update last activity at most once within the configured update interval through a conditional update that checks the session remains eligible. For sensitive writes verify again in the transaction. Fail closed on unreadable security state. Logout revokes the server record before returning cleared cookies, with a safe retry/client cache clearing path if the server is unavailable.

Email requests are persisted as deduplicated SEND_EMAIL jobs referencing an authorized user/purpose, never raw tokens. The worker checks current eligibility, reserves global email quota, serializes outstanding token creation by user/purpose, invalidates old tokens, commits a fresh digest and expiry, then performs delivery outside the transaction with a link built from APP_URL. Use a bounded retry policy and fresh one-time credentials on resend. Record sanitized delivery status and settle quota conservatively on ambiguous provider outcomes. Generic responses to registration/recovery reduce enumeration; use safe UI copy and neutral resend responses. Password reset preserves enrolled MFA and revokes all prior sessions and challenges.

### 6.2 Feed, people, profiles, posts and comments

Keep core repository methods recognizable, with richer inputs and transaction ownership in services:

```ts
// Conceptual server interfaces
listPeople(actor, { q, mode, limit, cursor }): Promise<ListPage<MemberProfile>>
getProfile(actor, userId): Promise<MemberProfile>
updateProfile(actor, userId, command): Promise<OwnProfile>   // command.expectedUpdatedAt
listPosts(actor, { scope, authorId, media, limit, cursor }): Promise<ListPage<PostDto>>
getPost(actor, postId): Promise<PostDto>
createPost(actor, command, requestKey): Promise<PostDto>
deletePost(actor, postId): Promise<{ deleted: true; id: number }>
listComments(actor, postId, { limit, cursor }): Promise<ListPage<CommentDto>>
createComment(actor, command, requestKey): Promise<CommentDto>
deleteComment(actor, commentId): Promise<{ deleted: true; id: number }>
```

#### Feed and discovery query design

The PostgreSQL query shape for Following is:

```sql
-- Conceptual SQL. Use bound parameters, actual explicit DTO projections and
-- the central visibility predicate; never interpolate request text.
SELECT p.id, p."authorId", p.content, p."createdAt"
FROM "Post" p
JOIN "User" u ON u.id = p."authorId"
WHERE p.moderation = 'VISIBLE' AND u.lifecycle = 'ACTIVE'
  AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL
  AND (p."authorId" = $1 OR EXISTS (
    SELECT 1 FROM "Follow" f WHERE f."followerId"=$1 AND f."followingId"=p."authorId"
  ))
  AND NOT EXISTS (SELECT 1 FROM "Block" b
    WHERE (b."blockerId"=$1 AND b."blockedId"=p."authorId")
       OR (b."blockedId"=$1 AND b."blockerId"=p."authorId"))
  AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId"=$1 AND m."mutedId"=p."authorId")
  AND (p."createdAt",p.id) < ($2,$3)
ORDER BY p."createdAt" DESC, p.id DESC LIMIT $4;
```

Omit the tuple predicate on the first page. Profile scope filters the target author after checking eligibility and does not hide its content merely because the viewer muted that author. V2 Latest removes the following membership clause while retaining visibility and ordinary mute policy. Its media filter restricts to posts with a validated attached asset. Apply the same parent/author eligibility to comment lists, relationship lists and profile counts.

Efficient projection uses a bounded page of post rows, minimal author summaries, aggregate counts for the returned IDs, and batched viewer relationship/like/bookmark state. Use explicit joins or Prisma counts/targeted queries as appropriate and confirm query count and SQL plans. Viewer-dependent counts exclude interactions/authors that the viewer cannot see due to block, account or moderation rules. Mute suppresses ordinary presentation, while explicitly opened eligible resources remain accessible.

V1 discovery matches canonical handle, display name and public bio using normalized bounded search and literal substring semantics. Escape wildcard characters if using LIKE, or use a parameterized `strpos(lower(field),lower($q)) > 0` expression. Search omits email. Sort canonical handle and ID. For `mode=suggested`, select eligible non-followed, non-blocked, non-muted accounts, give recent activity/registration a simple deterministic preference and return a small bounded result. New users have an understandable first-feed onboarding/discovery path.

V2 post search uses `to_tsvector('simple', content) @@ plainto_tsquery('simple', $q)` with the expression index in the reference migration. Compute a deterministic rank (rounded to an integer using a documented scale), sort rank descending then creation/ID, bind all values and apply visibility before limiting. Evaluate substring/trigram indexing for people search from observed plans and supported PostgreSQL extensions.

#### Mutation specifications

| Operation | Transactional behavior |
| --- | --- |
| Create post | Validate text/optional asset description, verify member, reserve rate limits, lock actor and staged media if included, check attachment purpose/ownership/state, mark asset attached, create Post and receipt. In V2 write one creation event. Return the saved DTO. |
| Delete post | Share-lock the actor, lock the post `FOR UPDATE`, authorize the owner, delete the Post (cascades; the trigger marks its image `DELETE_PENDING`), queue the media cleanup job and append `CONTENT_STATE {state: DELETED}`. |
| Create comment | Share-lock the actor and post author, take their pair lock, share-lock the parent post, verify actor/session and post visibility/interaction policy, create Comment and receipt. In V2 write eligible recipient notification and activity event in the same transaction. |
| Delete comment | Lock as in the transaction table. Permit comment author or post owner. Delete the comment, append `CONTENT_STATE {state: DELETED}` and return the committed result. |
| Update profile | Lock the actor `FOR UPDATE`, require own path ID, allowlist fields, check expectedUpdatedAt to detect concurrent edits. Validate normalized handle conflicts (reserved prefixes refused) and the new staged avatar. Attach the new asset; the trigger releases the prior one, and the service queues its cleanup. Append `PROFILE_CHANGED` with the names of the changed fields. Return updated profile. |
| Like/unlike | Share-lock actor and post author, take their pair lock, share-lock the post and validate eligibility. Use atomic insert-on-conflict-do-nothing or conditional delete on the unique pair. Return actual viewer state and eligible count. V2 emits an event only when a row actually changed. |
| Follow/unfollow | Share-lock the two accounts, take their pair lock, enforce current pair visibility and non-self rule on creation, insert/delete unique pair. Duplicate desired-state operations are successful and do not add duplicate events. Recalculate feed and counts through targeted invalidation. |
| Edit post (V2) | Lock actor/post, verify ownership, require expectedVersion, validate body/media change. Increment version and set editedAt only for a successful edit, retaining createdAt and social references. Return STALE_VERSION on conflicting edit. Append `CONTENT_STATE {state: EDITED, version}`; a replaced image is released by the trigger. |

Use the current post owner's permission for deleting another member's comment as the original design specifies. Staff hide/restore is audited through a different service capability. Successful relationship removal is idempotent, while unexpected database errors propagate to the HTTP error mapper instead of being swallowed.

### 6.3 Media preparation and lifecycle

```mermaid
stateDiagram-v2
    [*] --> UPLOADING: reserve and create asset
    UPLOADING --> STAGED: validated variants uploaded
    UPLOADING --> DELETE_PENDING: failure or expired reservation
    STAGED --> ATTACHED: verified owner and purpose
    STAGED --> DELETE_PENDING: staging TTL
    ATTACHED --> DELETE_PENDING: detach/replacement/delete
    DELETE_PENDING --> DELETED: object cleanup confirmed
    DELETED --> [*]: metadata retention cleanup
```

| Input/output | Initial bounds |
| --- | --- |
| Avatar upload | 2 MiB actual input bytes, one raster image, allowed JPEG/PNG/WebP. |
| Post upload | 5 MiB actual input bytes, one raster image, allowed JPEG/PNG/WebP. |
| Decode | Maximum 20 million pixels, dimensions ≤8192, single-frame raster, fail-on-warning decoder configuration. At most two decodes per web container (a semaphore), `sharp.concurrency(1)` and `sharp.cache(false)`; containers have at least 1 GiB of memory (D-16). Reject animated formats, SVG, arbitrary URLs, invalid signatures and mismatched actual formats. |
| Avatar output | Square small/large variants with a target size of 128 and 512 pixels (bounded, without unsafe upscaling). |
| Post output | Small/full WebP variants within 640/1600 pixels while preserving aspect ratio. |
| Output storage | Each variant ≤2 MiB, reserve upper-bound bytes and count for actual variant generation. Random object keys, known correct MIME, dimensions, checksum and confirmation fields. |
| Expiration | Staged expiry 24 hours. Live detached/deleted objects cleaned within the roadmap retention target. |

Implementation sequence:

1. Upload route disables Next's JSON body parser for that handler and processes multipart using a maintained bounded parser (e.g. Busboy). Reject excess form fields/files, invalid request size, excessive streamed bytes and invalid purpose before expensive decoding. Buffer only the bounded raster input or use a temporary safe file. Check user eligibility, origin and CSRF.
2. Reserve global work quota and member/global storage quotas in a transaction, create UPLOADING asset and idempotency operation with expiry, then decode outside the transaction while respecting decoder concurrency. Use actual-format detection, Sharp metadata, explicit dimensions/pixel/page checks, re-encode with metadata stripped, and calculate checksum and byte/dimension limits for each variant.
3. Persist the expected variant object keys/metadata and upload them privately under keys such as `media/{assetUuid}/small.webp`. On storage success confirm metadata and checksums, recheck current account/session eligibility and settle actual reserved units, and set STAGED.
4. On failure or revocation, keep staged storage private and enqueue idempotent removal. Do not report uploaded success if object confirmation or quota settlement failed. Expired reservations with uncertain external outcome require reconciliation before release.
5. Profile/post attach transaction locks the owner and asset, verifies purpose, ownership, STAGED eligibility and variants. Set asset ATTACHED before assigning the FK to satisfy the SQL attachment guard. When replacing, assigning the new reference makes the `release_detached_media` trigger mark the old asset DELETE_PENDING; queue its cleanup job in the same transaction (D-13). Verify updated reference and quota/account state.
6. Media GET verifies the current session and parent/asset visibility, including moderation, block and deletion. Permit STAGED previews only to the owner. Stream the selected confirmed variant with correct MIME/length, `Cache-Control: private, max-age=300, must-revalidate`, a strong ETag (the variant checksum) and same-origin resource policy; answer a matching `If-None-Match` with 304, always after the authorization check (D-16). A copy already in a browser cache can show for up to five minutes after a block or deletion; the privacy notice says so. Use the application delivery route in the UI with ordinary image elements or unoptimized Next images because the private route must enforce authorization on each access.
7. Cleanup removes live variant objects only for an asset with no eligible parent reference and DELETE_PENDING state. The hourly retention sweep also runs the reconciliation query in `v1.constraints.sql` for ATTACHED assets with no parent; it should find none, and any result is released and raised as an alert. Treat missing already-deleted object as an idempotent success. Confirm deletion, release the appropriate storage allocation and mark DELETED. Retained provider recovery versions expire through their protected backup policy.

The S3 adapter exposes bounded operations `putVariant`, `getVariant`, `headVariant`, `deleteVariant` and health verification. Configuration includes endpoint, access keys/service identity, region, force-path-style, private bucket and timeouts. A development S3-compatible service is replaceable with the selected managed provider. Production provider validation includes ACL/policy, network and storage/versioning behavior. The isolated proof validated SeaweedFS 4.58 authenticated storage, retrieval/checksum and anonymous denial together with Sharp operation and pixel checks. [Sharp constructor and safety options](https://sharp.pixelplumbing.com/api-constructor/), [SeaweedFS project](https://github.com/seaweedfs/seaweedfs).

### 6.4 Member-controlled safety and moderation

#### Block/mute operations

Block and mute are owner-only desired-state resources. For block create/remove, share-lock both members and take their pair lock (D-01), check self-target and valid target rules, create/delete the unique relation and append `BLOCK_STATE` to the privacy journal. Creating a block removes both directed follows in the same transaction. V2 suppresses related existing notification rows; subsequent events are evaluated under the new block.

Unblocking deletes the relation and appends `BLOCK_STATE {blocked: false}` in one transaction. It restores eligibility according to current account/moderation state; removed follows require new follow actions. Direct reads, new interactions, images, relationship/suggestions lists and V2 search/bookmark/notification routes share bilateral block enforcement. Historic third-party-visible conversations can remain subject to ordinary visibility.

Mute affects only the acting member and is not journaled (D-11). Implement it in the same safety service, with desired-state idempotence, private own safety list, feed/suggestions suppression, and V2 optional notification suppression. Unmute restores future presentation eligibility. The target receives no signal identifying the safety action.

An own safety list can expose the minimal identity/reference needed to manage the actor's relationship. It is an explicit owner-only management context and does not open a blocked member's public profile or private fields.

#### Report and moderation workflow

```mermaid
stateDiagram-v2
    [*] --> PENDING: validated report
    PENDING --> RESOLVED: verified staff decision
    PENDING --> DISMISSED: verified staff decision
    PENDING --> IN_REVIEW: V2 assignment
    IN_REVIEW --> RESOLVED: V2 decision
    IN_REVIEW --> DISMISSED: V2 decision
```

- Require an eligible reporter, target visibility or a legitimate previous interaction context, bounded reason/explanation and report quotas. In report-and-block, record the report and apply the block (with its journal entry) in the same transaction. Return only a report receipt to the reporter. Deduplicate open reports by reporter/target pair using the partial database index. Do not leak hidden target context on an error.
- Role-aware staff can review an authorized report and the limited relevant target. Use the stable typed target key to resolve live content. If deleted, report target is unavailable and retained evidence remains restricted. Notes/categories are bounded and redacted according to policy.
- Basic V1 queue orders pending requests by time with stable ID, resolves/dismisses and records reason/reviewer/resolution time. The reason is required for both decisions (D-37). V2 adds the in-review state, additional filters and operational insights.
- Hide/restore content through explicit audited actions. Each action appends `CONTENT_STATE` with the audit action ID, and service rules limit moderator target scope. Resolve concurrent reviews via expectedUpdatedAt/version and row lock.
- Account suspension and role changes use the separate moderation/account lifecycle state plus authVersion/session revocation. Lock the target member `FOR UPDATE` and append `ACCOUNT_STATE` with the audit action ID. Protect high-level role changes with fresh MFA, allowed actor/target roles, and serialized last-active-admin verification. An administrator cannot assign their own new authority through an unchecked input.
- Notice to the member (D-36): hiding or restoring a member's post or reply, and suspending or reinstating the account, queue a `MODERATION_NOTICE` email in the same transaction as the action. At send time the worker reads the audit row and states the action, its time, the member's own text (at most 120 code points) and the recorded reason; the notice names neither the moderator nor any reporter, and staff forms say that the member will read the reason. Repeating the current state, and role changes, send nothing. Appeals remain out of scope (D-31).
- Retain a minimized audit record with action, restricted actor/target reference, reason and timestamp. Use role-limited access and retention maintenance. User deletion removes live identity links as specified and retains only permitted pseudonymous evidence.

### 6.5 Privacy journal and privacy-aware restore

The roadmap requires that restoring a backup never brings back data a member deleted or a protection a member or moderator set. Mingrove meets this with a privacy journal (D-10, D-11): every privacy-relevant change writes a final-state entry in its own transaction, the worker ships entries to write-once storage, and a restore replays them. Reference implementation: [`privacy-journal.mjs`](design/validation/scripts/lib/privacy-journal.mjs). Segment format: [`journal-segment.schema.json`](design/api/journal-segment.schema.json).

#### Entries

| Kind | Scope key | Written by | Payload | Replay after restore |
| --- | --- | --- | --- | --- |
| `ACCOUNT_STATE` | `account:<identityKey>` | Deactivate, reactivate, deletion request and cancel, purge, suspend, unsuspend, role change | `{lifecycle, moderation, role, graceEndsAt?, purged?, by, actionId?}` | Restrictions always apply. A reactivation or cancellation applies only if the restored row is still restricted. `purged` runs the purge of section 6.6. |
| `CREDENTIALS_CHANGED` | `credentials:<identityKey>` | Password change or reset, MFA re-enrollment, recovery-code regeneration, factor recovery | `{reason, by}` | Password replaced by an unusable hash, MFA enrollment and codes revoked, `authVersion` + 1: the member resets the password and enrolls again. No secret leaves the primary database. |
| `PROFILE_CHANGED` | `profile:<identityKey>` | Change of username, display name, bio or avatar | `{fields, by}` (field names only) | Listed fields reset: username to `restored_<id>`, display name to the username, bio to empty, avatar removed. |
| `BLOCK_STATE` | `block:<blockerKey>:<blockedKey>` | Block, unblock | `{blocked, by}` | Block inserted and both follows removed, or block removed. |
| `CONTENT_STATE` | `post:<resourceKey>`, `comment:<resourceKey>` | Delete, staff hide, staff restore; V2 edit | `{state, version?, by, actionId?}` | Row deleted, or its moderation set. A V2 `EDITED` entry newer than the restored version hides the post until its author edits it again. |

Not journaled: mutes, likes, follows, bookmarks and notification preferences. They change presentation or carry low risk, and a restore that returns one of them exposes nothing the member removed. `by` is `member`, `staff` or `system`; `actionId` links a staff change to its audit row.

Rules for writers:

1. Append in the same transaction as the change, after the scope's lock is held: the member row `FOR UPDATE` for account, credentials and profile scopes; the pair lock for blocks; the post or comment row `FOR UPDATE` for content. A journal row then exists exactly when the change committed, and `seq` order within a scope is commit order.
2. Payloads hold states and stable keys only, never member text. A unit test validates every payload the services can produce against the segment schema.
3. There are no pending states and no second database: the change and its entry commit or roll back together.

#### Shipping

The worker runs the shipper every 15 seconds under a one-key advisory lock:

1. If a segment awaits upload (`uploadedAt` is null), rebuild its body from its entries and upload it again with the same key. The body is deterministic, so the bytes are identical.
2. Otherwise, in one transaction, take up to 1,000 entries without a segment in `seq` order (`FOR UPDATE`), build the NDJSON body (header line, then one line per entry), compute its SHA-256, insert the `JournalSegment` with `prevSha256` set to the newest segment's hash, and assign the entries to it. `prevSha256` is unique, so the chain cannot fork.
3. Upload to the journal bucket as `privacy-journal/<minSeq, 20 digits>-<first 16 hex of the hash>.ndjson`. The bucket uses versioning and object lock in compliance mode for 40 days; the worker's key for it allows `PutObject`, `GetObject` and `ListBucket` only.
4. Set `uploadedAt`.

An alert fires when the oldest entry not yet in an uploaded segment is more than five minutes old. The hourly retention sweep deletes entries and segments older than 40 days once uploaded; bucket objects expire after their lock.

#### Restore runbook

1. Stop `web` and `worker`; Caddy serves the maintenance page.
2. Restore PostgreSQL to the target time with WAL-G.
3. `npm run privacy:reconcile -- --verify` loads every stored segment, checks each body hash and the chain (one unlinked oldest segment, no fork, nothing unreachable) and checks that the restored database's newest uploaded segment is on the chain. It prints the counts and the time range covered.
4. `npm run privacy:reconcile -- --apply`, in one transaction: imports the segments newer than the restored head and their entries (an identical entry already present is linked; a different entry with the same `seq` stops the run), replays the newest entry of each affected scope as in the table above, revokes every session, outstanding account token and challenge, and moves the journal sequences past the highest imported value. A second run imports nothing.
5. `npm run media:reconcile` detaches assets whose objects are missing (an avatar is removed; a post loses its image and description) and deletes bucket objects the database does not know.
6. Run the smoke suite (health, sign-in, feed, a block) against the isolated instance.
7. The owner, or the administrator acting for the owner, signs off the checklist; the sign-off is stored as a `RESTORE_COMPLETED` audit row with the counts. Start `web` and `worker` and email members that a restore happened and that they need to sign in again.

If step 3 fails, stop. The owner can approve reopening in read-only mode (all feature controls paused, every session revoked) and ask members to repeat any privacy action taken after the time covered by the last verified segment.

Changes committed in the last 60 seconds before an unrecoverable loss of the primary database can be lost together with the data they changed. The WAL archive timeout (60 seconds) and the 15-second shipper bound this window, and the privacy notice states it.

The harness exercises atomicity and per-scope order, chained segments, a byte-identical retry after a failed upload, tamper detection, and a restore emulation that re-applies a block (removing follows), a post deletion, a staff hide, a suspension, an account purge, a profile reset and a credential reset, revokes sessions, advances the sequence and is idempotent.

### 6.6 Account lifecycle, exports and scheduled processing

#### Account lifecycle transitions

| Transition | Preconditions | Committed effect |
| --- | --- | --- |
| ACTIVE → DEACTIVATED | Verified fresh owner, eligible lifecycle | Append `ACCOUNT_STATE`, set lifecycle and time, revoke sessions/challenges, hide owned content/relationships/media through eligibility policy. |
| DEACTIVATED → ACTIVE | Verified restricted owner, within reactivation retention, clear moderation | Append `ACCOUNT_STATE`, restore eligibility, issue fresh eligible session. |
| ACTIVE/DEACTIVATED → DELETION_PENDING | Fresh owner or eligible verified restricted privacy context, explicit confirmation | Append `ACCOUNT_STATE` with `graceEndsAt`, preserve previous state, create 14-day due record, revoke sessions, hide content, cancel inappropriate staged work and schedule purge. Moderation status retained separately. |
| DELETION_PENDING → previous lifecycle | Verified owner recovery before grace end, permitted state | Append `ACCOUNT_STATE`, cancel the purge job, return to recorded lifecycle, retain moderation status. New member session only if eligible. |
| DELETION_PENDING → PURGING/COMPLETED | Due, authorized maintenance job, no accepted cancellation | Lock user and deletion record, run the ordered purge below, append `ACCOUNT_STATE {purged: true}` and complete the retained deletion record. |

The purge runs in one transaction holding the member row `FOR UPDATE` (D-13; reference `purgeAccount` in `privacy-journal.mjs`):

1. Delete the member's posts; the trigger marks their images `DELETE_PENDING`.
2. Set `avatarAssetId` to NULL; the trigger marks the avatar `DELETE_PENDING`.
3. Mark the member's `UPLOADING` and `STAGED` assets `DELETE_PENDING`; mark outstanding exports `CANCELED`.
4. Delete the `User` row; cascades remove comments, likes, follows, blocks, mutes, sessions, tokens, MFA records and receipts.
5. Queue media and export cleanup jobs, append the journal entry and complete the `AccountDeletion` row.

The database rejects a purge that deletes the `User` row while an avatar is still attached (`media_requires_live_owner`), so a skipped step fails loudly instead of leaving an orphan.

Use the same safe cleanup path for expired unverified registrations and voluntary deactivations beyond retention. Suspension and deletion are distinct states. An account that is suspended has no full member session, while the specific verified restricted privacy context allows applicable own-data access or deletion without undoing the suspension.

Finalization transactions create durable media/export cleanup tasks and record needed restricted object keys before removing user/parent rows. Retained moderation records use minimized/pseudonymous references and nullable live-account relations. Remove identifying activity data and live account/social records according to the documented deletion behavior. The deletion record is completed when the purge transaction commits; media and export objects are then removed by their cleanup jobs, which retry until the storage provider confirms. A failed purge transaction leaves the account in DELETION_PENDING, retries with backoff and raises an overdue alert.

#### Export workflow

1. Fresh owner authentication and quota create one QUEUED AccountExport and deduplicated job. The partial unique index allows one outstanding archive per member; a repeated request returns it.
2. Worker locks the export/user, verifies eligibility, request auth version and lifecycle, and claims job lease. Read eligible own records in bounded pages from a consistent database snapshot where appropriate. Generate the archive described in D-14: `manifest.json` (validated against [`export-manifest.schema.json`](design/api/export-manifest.schema.json)), `account.json`, `posts.json`, `comments.json`, `likes.json`, `relationships.json` and the member's own media under `media/`; V2 adds `bookmarks.json` and `notification-preferences.json`. Other members appear only as `{id, username}`.
3. Record the archive schema version and generation time. Exclude passwords, hashes, MFA secrets/codes, tokens, private others' fields, staff/security records and object-storage credentials. Never embed a long-lived public signed URL.
4. Stream/batch archive processing through a bounded temporary file and private export storage. Limit an archive to 100 MiB. A larger account gets `EXPORT_TOO_LARGE`, and an administrator can raise that member's limit once. Never silently truncate the requested personal data.
5. Recheck current ownership, lifecycle, version and job lease before publishing READY. Store checksum, object key and 24-hour expiry. On changed restriction, failed write or revoked eligibility, keep the temporary file private and reconcile/remove it.
6. GET status returns only the owner's job state. GET download requires recent authorized owner proof and ready/unexpired state; stream a controlled ZIP with safe generated filename, no-store and bounded transfer. Expire completed artifacts and remove job metadata according to policy. Account deletion cancels/cleans outstanding exports and prevents further access.

#### Worker execution

`scripts/worker.ts` runs continuously in the `worker` container (D-17), built from the same image as `web`. It does two kinds of work.

**Queued jobs.** Every job kind has a typed payload and one unique dedupe key. Every two seconds the worker claims up to 20 due `QUEUED` jobs, or `RUNNING` jobs whose lease expired, in a short transaction with `FOR UPDATE SKIP LOCKED` and an opaque lease token, and commits the lease before any work. External I/O happens outside the claim transaction. Before recording a result the worker checks its lease and the current authorization and state, using compare-and-set settlement so an expired worker cannot publish stale output or release a newer worker's reservation. Each job has an operation timeout, lease renewal for long tasks, at most five attempts with exponential backoff (30 s doubling to 30 min) and a sanitized terminal failure code with an alert.

**Periodic tasks.** Each task takes a one-key advisory lock, so only one worker runs it even if two workers are started:

| Task | Interval | Work |
| --- | --- | --- |
| Journal shipping | 15 s | Section 6.5 |
| Statistics refresh | `STATS_REFRESH_SECONDS` (60) | Section 6.9 |
| Due lifecycle work | 60 s | Queue purges whose grace ended and expiries due under the retention table |
| Retention sweep | Hourly | Expire records under the retention table, the orphan-media query, old journal entries and receipts |

No message broker is needed: the job table survives restarts, duplicated delivery and failed database or object operations.

### 6.7 Rate limits, quotas and runtime controls

Initial settings follow roadmap Section 6.6 and Section 12. The security rate limiter differs from long-period resource quotas.

```sql
-- Counter admission: execute using parameterized SQL, with a bounded expiry.
INSERT INTO "RateLimit" (scope, "subjectHash", "windowStart", "expiresAt", count)
VALUES ($1, $2, $3, $4, 1)
ON CONFLICT (scope, "subjectHash", "windowStart") DO UPDATE
SET count = "RateLimit".count + 1
WHERE "RateLimit".count < $5
RETURNING count;

-- Quota reservation: all relevant quota buckets and reservation items are
-- allocated in the same transaction and in a consistent lock order.
UPDATE "OperationalQuota"
SET "reservedUnits" = "reservedUnits" + $2, "updatedAt" = now()
WHERE id = $1
  AND "usedUnits" + "reservedUnits" + $2 <= "limitUnits"
RETURNING id;
```

Always check the requested counter limit before insertion (including configured zero/pause). Each scope is a fixed window; the subject is an HMAC of the account, member or client IP (D-07). All limits are configuration values with these defaults:

| Scope key | Subject | Limit | Window | Applies to |
| --- | --- | --- | --- | --- |
| `auth.password.account` | Account email | 5 failures | 15 min | Login, reauthentication, change password, factor recovery |
| `auth.password.ip` | Client IP | 30 failures | 15 min | Same |
| `auth.factor.account` | Account | 10 failures | 15 min | TOTP and recovery codes (D-02) |
| `auth.register.ip` | Client IP | 10 | 1 h | Registration |
| `auth.email.identity` | Email | 5 | 1 h | Registration, resend, forgot password |
| `auth.email.ip` | Client IP | 20 | 1 h | Same |
| `auth.token.ip` | Client IP | 30 | 15 min | Verify email, reset password, recover factor |
| `auth.mfa-lost.account` | Account | 3 | 24 h | Start factor recovery |
| `post.create.member` | Member | 20 | 1 h | Posts |
| `comment.create.member` | Member | 60 | 1 h | Comments |
| `social.toggle.member` | Member | 120 | 1 min | Likes, follows, blocks, mutes, bookmarks |
| `upload.member` | Member | 10 | 10 min | Uploads |
| `report.member` | Member | 20 | 1 h | Reports |
| `search.member` | Member | 60 | 1 min | People search, V2 search |
| `read.member` | Member | 600 | 1 min | Other authenticated reads |
| `export.member` | Member | 3 | 24 h | Export requests |
| `admin.search.member` | Staff member | 60 | 1 h | Staff account search |
| `admin.invite.member` | Administrator | 20 | 7 days | Invitations |

After the third failed password for an account within a window, responses are delayed by one second. Concurrent Argon2id work is capped at four hashes per web container, with excess requests waiting up to two seconds before a 503.

The quota service uses a deterministic period (UTC day/month or a persistent storage balance), locks affected buckets in sorted order, reserves units with a unique operation identity and inserts reservation items. A failed reservation rolls back all bucket changes. On external success, move actual units from reserved into used once and release only unused units. On confirmed failure, release the reservation exactly once. Ambiguous provider outcomes are reconciled conservatively and remain accounted for until known. Storage allocation is released only after live object cleanup is confirmed; track retained backup versions and provider-billed usage independently.

Reservations are used only where the cost is known after external work: stored bytes for uploads and exports, and email deliveries (D-28). Admitted accounts (100) and weekly invites (20) are plain counters checked in the creating transaction. There is no monthly API-request quota: the reference host is flat-rate, so requests have no marginal cost. Abuse is handled by the rate limits above, and media egress is monitored with alerts at 50, 80 and 100% of the monthly allowance. Use a monthly owner-approved budget worksheet with measured/provider limits, not an assumed hard spending cap. The proof showed exactly one successful final-unit reservation under ten competing PostgreSQL connections. Actual application quotas and cost controls must be tested at each release.

Conceptual feature-control evaluation:

```text
effectiveEnabled(key) =
    releaseIncludesFeature(key)
    && deploymentEmergencyPause(key) is false
    && verifiedStoredControl(key).enabled
    && requiredSecurity/operationalStateAvailable
    && quotaAdmissionAvailable
```

Feature keys (D-22): V1 `REGISTRATION`, `INVITES`, `UPLOADS`, `EXPORTS`; V2 adds `SEARCH`, `NOTIFICATIONS_STREAM`, `ANALYTICS`. Each also has a deployment flag `EMERGENCY_PAUSE_<KEY>` that wins over the database. Account security, privacy requests and recovery cannot be paused. For optional operations, uncertainty fails safely. An authenticated out-of-band provider/ingress pause remains available when the dashboard or app configuration database is unavailable. Admin changes require fresh MFA, expected flag version and a durable audit row. Budget thresholds progressively pause optional work and reserve capacity for essential account-security, privacy and recovery operations.

### 6.8 V2.0 notifications, preferences and real-time transport

Introduce the V2 tables through additive migrations. The transactional database inbox is authoritative.

| Trigger | Recipient and deduplication |
| --- | --- |
| New active like | Post author, except own reaction. Dedupe key `like:<Like.id>`. |
| New comment | Post author, except own reply. Dedupe key `comment:<Comment.id>`. |
| New follow | Followed member, except disallowed self relationship. Dedupe key `follow:<Follow.id>`. |

Dedupe keys name the source row only and never contain identity or resource keys; a CHECK enforces the format (D-25).

In the successful V2 social transaction, evaluate recipient eligibility, bidirectional block and recipient mute/preferences. Create or update one durable eligible notification for the actual state transition. Duplicate desired-state requests produce no new event. Unlike/unfollow withdraws the related notification. A later like or follow creates a new source row and therefore a new notification; the withdrawn one stays withdrawn. Block, delete, moderation, recipient preference changes and account lifecycle changes suppress relevant unread/delivery state. Unblock/unmute does not replay obsolete suppressed events.

Inbox GET uses recipient-scoped cursor queries and current visibility, returns filtered unread count, and sanitizes actor/target summaries. Mark-read and mark-all-read update only eligible owned rows. The activity target points to its available profile or post link; unavailable items become hidden/withdrawn according to the policy.

```mermaid
sequenceDiagram
  participant A as Actor
  participant S as Social service
  participant D as PostgreSQL
  participant L as Instance LISTEN connection
  participant R as Recipient browser
  A->>S: Successful like/comment/follow
  S->>D: Transaction: social state + eligible notification
  S->>D: pg_notify with minimal recipient signal
  D-->>S: Commit
  D-->>L: Committed notification signal
  L-->>R: event: inbox.changed
  R->>S: GET notifications and unread count
  S->>D: Current recipient/visibility-scoped query
  S-->>R: Durable inbox state
```

Streams are served by the `web` containers behind Caddy, with response buffering off for the stream route (D-23). Each container allows at most three streams per member and 150 in total, counted in memory and returned with 429 beyond that. The V2 multi-instance test runs two `web` replicas behind Caddy. Use a dedicated PostgreSQL driver LISTEN connection per app instance, not one per browser. It subscribes to a fixed channel. A typed event contains only the recipient routing identifier or a generic invalidation. Broadcast only to that local instance's verified recipient connection group. Use one SSE connection per active tab/account within per-user/global reservations, HTTP no-store, proxy no-buffering, heartbeat around 15 seconds and bounded session revalidation at each signal and heartbeat. Reclaim distributed connection reservations on disconnect/lease expiry.

On connect or reconnect, fetch the current durable inbox and unread count. Send invalidation after committed social writes and reconcile state after listener reconnect. An invalidation message contains no user content. Use expiry/revocation/visibility checks on continued access and close unauthorized connections. Fall back to bounded periodic inbox refresh when the stream is interrupted. Measure multi-instance behavior and notification lag before V2 release.

PostgreSQL signaling is a wake-up mechanism; committed notification rows support restarts and missed live signals. The proof confirmed that a notification signal is received after commit and absent after rollback. [PostgreSQL LISTEN](https://www.postgresql.org/docs/17/sql-listen.html), [Next.js Pages API streaming](https://nextjs.org/docs/pages/building-your-application/routing/api-routes).

### 6.9 Statistics and V2 analytics

Preserve the eight original calculations in V1: the same formulas, tokenizer, stop-word list and tie-break as `lib/repositories/statsRepository.js` (D-12). One population is used for all eight: eligible members (ACTIVE, CLEAR, verified email) and their visible content. The result is the same for every viewer.

| Metric | Calculation |
| --- | --- |
| Total users | Eligible members. |
| Total posts | Visible posts by eligible members. |
| Total comments | Visible comments by eligible members on counted posts. |
| Total likes | Likes by eligible members on counted posts. |
| Total follows | Follows where both members are eligible. |
| Average posts per user | Total posts / total users, 0 when there are no users. |
| Average followers per user | Total follows / total users, 0 when there are no users. |
| Most frequent word | Over counted posts: lower-case, replace every character outside `[a-z0-9]` and whitespace with a space, split on whitespace, keep tokens longer than two characters that are not stop words, count every occurrence, order by count descending then word ascending. No minimum frequency. No word gives `{word: null, count: 0}`. |

One SQL statement computes all eight ([`statistics.mjs`](design/validation/scripts/lib/statistics.mjs) holds the reference statement and the original JavaScript word function for equivalence tests). On the standard dataset it takes p50 763 ms and p95 803 ms on two vCPUs, above the 750 ms request budget, so the worker runs it every `STATS_REFRESH_SECONDS` (60) and stores the result in the single-row `StatisticsSnapshot`. `GET /api/stats` reads that row (a primary-key lookup), derives the two averages and returns `computedAt`; the page shows "Updated less than a minute ago". If no snapshot exists yet, the first request computes it synchronously. Tests set `STATS_REFRESH_SECONDS=0` to compute on every read. The database must use a UTF-8 ctype (C.UTF-8 or en_US.UTF-8) so that `lower()` matches JavaScript for the characters that matter; one known difference remains, U+0130 (İ), which JavaScript lower-cases to two characters. The harness compares the SQL with the original JavaScript on input with punctuation, digits, underscores, accented letters, tabs and newlines, and shows hidden posts and suspended members' posts excluded.

For V2, insert minimal ActivityEvent records in the same transaction as completed social state transitions; because the event commits with its change, it needs no event key (D-25). Retain actor/recipient links only for the approved period and scope. For removal events, distinguish current totals from historical activity counts. Remove personal associations as required by data deletion and only retain permitted nonidentifying aggregates.

| V2 trend | Definition |
| --- | --- |
| New verified members | Count successful verification/activation events by UTC occurrence, bucketed in chosen display timezone. |
| Active members | Count distinct eligible actors with at least one `POST_CREATED`, `COMMENT_CREATED`, `LIKE_ADDED` or `FOLLOW_ADDED` event in the bucket (D-31). |
| Engagement | Actual committed posts/comments/likes/follows with corresponding removal metrics when showing net change. |
| Personal publishing | Member's posts/comments and received active interaction events in their allowed visibility scope. |
| Follower growth | Incoming follow additions minus removals and other defined eligibility transitions, using event coverage. |

Events are bucketed by UTC day and displayed in the viewer's time zone. Events are kept 180 days; daily aggregates without member links are kept 24 months. Return time range 7/30/90 days, UTC bucket start and display timezone, explicit metric definitions, coverage start and demo indicator. Use equivalent-period comparison only where enough verified history exists. Existing record creation timestamps can provide documented historical creations; earlier unknown activity/deletion counts remain unavailable. Seed synthetic dated events only in the separate demo dataset. Chart tables use the same computed data as graphics.

## 7. Interface and client design

### Visual identity and system tokens

Mingrove uses an original evergreen/neutral identity with readable editorial typography, quiet surfaces, a custom wordmark/mark, consistently labeled actions and purposeful contextual content. The visual system carries the same semantic tokens through both themes.

The tokens below are the "Tidewater" design (I-15); the design canvas "Mingrove product design" shows them on every main screen.

| Semantic token | Light | Dark |
| --- | --- | --- |
| Background | `#F4F3EC` | `#0D1914` |
| Surface/card | `#FFFFFF` | `#14231D` |
| Primary text | `#10241C` | `#E6EFEA` |
| Secondary text | `#4A5D54` | `#A9BCB2` |
| Faint text (metadata, counters) | `#5F7268` | `#93A89C` |
| Primary action | `#1F5A47` | `#8ED4B5` |
| Primary action text | `#FFFFFF` | `#0D2219` |
| Accent (likes, unread badges) | `#B5482A` | `#F0A58C` |
| Control border (fields, checkboxes, toggles, outlined buttons) | `#7E8F85` | `#6F887C` |
| Subtle divider (card edges and decorative separators only) | `#E3E4DB` | `#26392F` |
| Danger text/control | `#B42318` | `#FFB4A9` |

Use semantic CSS custom properties rather than arbitrary component text colors. Headings use Bricolage Grotesque (with its optical-size axis) and text uses Instrument Sans, both self-hosted with license information and appropriate font fallback. Interface text 15px/1.5, post text 17px/1.55 (short text-only posts 25px in the heading face), small and secondary text 13–14px, page heading 40px (32px on phones), section heading 21px, section labels 13px uppercase. Spacing scale 4/8/12/16/24/32/48px. Use 10–14px control radii, 20px card and 24px panel radii, visible focus indicators, restrained shadows, and reduced-motion compliance.

Test actual text/control-state combinations against WCAG 2.2 AA, including normal-text contrast ≥4.5:1, large text ≥3:1, focus indicators, non-text controls and visual status cues. The control border measures 3.07:1 on the light background and 3.41:1 on light cards, 4.71:1 and 4.26:1 in dark (D-27); the subtle divider is below 3:1 and must never be the only boundary of a control. Every text pair in the table measures 4.6:1 or better on both background and cards (faint text on the light background is the lowest, 4.61:1). Use comfortable primary touch targets approximately 44px. Fonts, colors, icon assets and final screenshots will be verified with the implemented components. [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

### Responsive shell

```text
DESKTOP >= 1200 px
┌────────────────────────────────────────────────────────────────────┐
│ Mingrove mark     Search / page heading                 Account   │
├───────────────┬───────────────────────────────┬────────────────────┤
│ Home          │ Main feed / page content      │ Relevant context   │
│ Discover      │ Composer                       │ Suggested members  │
│ [V2 Alerts]   │ Post cards / profile          │ or useful details  │
│ Profile       │ Conversation / stats          │                    │
│ Settings      │ Accessible controls           │                    │
│ Staff (role)  │                               │                    │
└───────────────┴───────────────────────────────┴────────────────────┘

TABLET 768–1199 px
┌──────────────────────────────────────────────────────┐
│ Header and search                        Account    │
├───────────┬──────────────────────────────────────────┤
│ Compact   │ Primary page, contextual sections inline│
│ nav       │                                          │
└───────────┴──────────────────────────────────────────┘

MOBILE < 768 px
┌──────────────────────────────┐
│ Mingrove / page title   Menu │
├──────────────────────────────┤
│ Full-width content           │
│ Composer or page actions     │
│ Post / profile / conversation│
│                              │
├──────────────────────────────┤
│ Home · Discover · Post · Me  │
│ V2 adds notifications access │
└──────────────────────────────┘
```

Desktop uses a compact 232–248px navigation, main readable measure about 680–760px and optional 280–320px contextual rail. Analytics/moderation can use a wider main area. Tablet compresses navigation with accessible labels/tooltips and moves contextual content inline. Mobile eliminates the persistent narrow side rail, uses the full main width with a safe-area-aware primary navigation, and provides the account/security/private settings entry from the profile or menu. On V2, expose notification and bookmark destinations only when their slices are available.

Use a persistent appearance preference (system/light/dark) storing only a harmless theme value, initialize before paint, and update aria labels/state accordingly. Verify 320, 390, 768, 1024, and 1440px layouts, keyboard, zoom and unusual content lengths. Localization is not part of V2.0 (D-31). Keep every user-facing string of a page in one module and use logical CSS properties and `dir=auto` on user content, so a later locale needs no restructuring.

### Route-level page specifications

| Page or route | Access and data | Main components and interaction |
| --- | --- | --- |
| `/login` | Guest/login flow; active eligible member redirects home | AuthForm with labeled email/password, visibility toggle, recovery and registration links, generic errors and pending submit. Route to MFA/restricted next action returned by API. |
| `/register` | Guest/invite | Invite context, canonical handle/display name/email/password/confirmation, policy guidance, field errors, verification status after generic acceptance. No test-account credentials displayed. |
| `/verify-email`, `/forgot-password`, `/reset-password` | Purpose-bound visitor flow | Clear fragment token from browser location, explicit confirmation form, expiry/resend/recovery copy, no third-party content on recovery routes. |
| `/auth/challenge`, `/auth/mfa` | Restricted challenge or fresh eligible session | Labeled TOTP or recovery input, enrollment QR generated locally, accessibility-friendly secret copy, one-time recovery code display and acknowledgment, expiry/restart. The factor page links to "I can't use my authenticator or recovery codes", which starts lost-factor recovery and shows the date it becomes available (D-03). Enrollment copy asks members to keep automatic time on their device (D-21). |
| `/auth/recover-factor` | Visitor with the emailed RECOVER_FACTOR token in the URL fragment | Explains what recovery does, asks for the current password, shows the available-from date before `notBefore`, then sends the member to sign in and enroll a new authenticator. |
| `/` | Member SSR guard, paginated Following query | AppShell, FeedList, Composer, PostCard, suggestions. New first-page refresh and accessible load-more. V2 adds visible Latest and Media filters. |
| `/users` | Member; query in URL | SearchField with debounced/cancelable request, people rows, follow/pending states, result/empty/error counts, URL state and pagination. |
| `/profile`, `/profile/[id]` | Member; index redirects own ID, detail applies eligibility | Header, avatar, display name/handle, bio, counts, follower/following dialogs/pages, follow or Edit Profile. Member action menu includes report/block/mute. Owner form handles staged avatar/preview. |
| `/post/[id]` | Member; authorized post query and separate comments | PostCard, conversation details, bounded CommentList/ReplyForm, owner controls, report/share. Handle unavailable item, retryable server failure and session expiry distinctly. |
| `/stats` | Member | Eight precisely defined metric cards, readable numeric states and no fake data, with "Updated less than a minute ago" from `computedAt`. Demo indicator based on environment. V2 charts appear with eligible data/coverage. |
| `/account/settings` & `/account/security` | Own account/session, fresh auth for sensitive changes | Theme, verification status, MFA/security settings, password change, device/session list and revoke dialogs. Reauthentication returns to intended safe action. |
| `/account/privacy` & `/account/status` | Own member or verified restricted scope | Export request/progress/download; deactivation with explanation; deletion confirmation/current grace deadline/cancel path; eligible restricted recovery and reactivation. |
| `/account/safety` | Member | Own block/mute management lists, explicit unblock/unmute confirmations and empty states. |
| `/admin`, report/user/audit routes | Role guard and capability-specific queries | Accessible report queue and filters, report details, account search by handle or display name (D-15), authorized hide/restore and account actions, audit records. Admin-only invitation and emergency controls. |
| `/notifications` (V2) | Member | Unread badge, paginated inbox, mark-read/all, event preferences, accessible live invalidation/reconnect state. |
| `/bookmarks` (V2) | Member | Private paginated saved-post library with remove and unavailable-resource state handling. |
| `/search` (V2) | Member | People/posts result tabs, normalized query, relevant cursor and responsive filters. |
| `/analytics/me`, `/admin/analytics` (V2) | Owner/authorized staff scope | Period selection, activity and growth charts, clear formulas, accessible tables and sparse-data handling. |
| `/404`, `/500` | Appropriate public/safe state | Original brand, useful error message, retry or safe navigation. |

### Client component contracts

| Component | Props, state and events |
| --- | --- |
| AppShell | Verified safe session view, active route, children, optional context panel. Render nav and account menu, responsive header/bottom navigation, skip link and main landmark. |
| SessionProvider | SSR-provided sanitized account bootstrap, verified `GET /auth/me` state, CSRF in memory, active auth challenge state and cache clear operation. Never use a caller ID as authority. |
| Composer | Draft text (code-point count), optional staged asset and alt text, upload progress, validation/pending/error. Submit with one stable `Idempotency-Key` per logical post, reused on retry. Clear draft only on confirmed success, retain recoverable content. |
| PostCard | Typed PostDto, controlled action callbacks and mutation status. Render defined capabilities, media with real alt text, semantic time/details, accessible counts/labels, and status. |
| PostActions | Desired-state like/bookmark, share and menu for edit/delete/report. Keep actions disabled for their in-flight operation, reconcile authoritative result, rollback optimistic visual state on failure. |
| ReplyForm/CommentList | Text validation and character count, explicit label, stable paginated order, submit receipt, authorized delete confirmation. |
| ProfileForm | Initial OwnProfile DTO with updatedAt, expectedUpdatedAt on submit, validated partial edit fields, staged image/remove intent, pending/save/cancel and field errors. |
| FollowButton/SafetyActions | Current permitted relationship DTO, desired target intent, pending state, confirmation for impactful block/removal and clear state refresh. |
| SearchField | Debounced value, normalized URL query, keyboard control and cancellation of outdated requests (AbortSignal/query library). |
| Dialog/Menu | Keyboard-driven accessible primitives with unique labels, trapped/initial/restored focus, Escape, appropriate confirm/cancel and disabled pending destructive action. |
| Notice/Toast | Meaningful error/success/retry message, severity and optional field map, accessible announcement with reduced-motion support. |
| PaginatedList | First page/loading, loaded pages, empty/error states, retry and accessible load-more button, stable deduplication and refresh. |
| Staff/analytics components | Role/capability-limited table/forms, date ranges, actual data only, keyboard navigation and accessible chart table. |

API wrappers operate on typed envelopes and return a typed client error (status/code/message/fields/requestId). They automatically attach CSRF only on relevant mutations and generate/retain one idempotency key per logical submit/retry. No application credential in query URLs, localStorage or query keys.

Server-side page helpers use the same authoritative session/policy checks as APIs and send no-store personalized page responses or a safe local login/recovery redirect. Bootstrap only the safe DTO. The session provider rechecks current state on hydration, relevant navigation and authentication responses. Ordinary member requests use the member cookie even during a linked reauthentication challenge, while challenge endpoints use the restricted cookie and verify its linked session.

Query keys are scoped to the current verified subject/session generation and resource/filter. Clear account-specific caches and cancel pending requests on logout, expiration or account change; optionally synchronize logout across same-origin tabs. Update optimistic likes/follows/bookmarks only with pending guards and authoritative response reconciliation. Invalidate feed/profile/relationship/count/inbox queries based on the successful mutation. Security/lifecycle/visibility failures refresh relevant state and surface clear recovery actions.

### Icons, error messages and screen states

Icons come from Lucide (`lucide-react`, ISC licence): 20 px inside controls and 24 px in navigation, always paired with a visible label or an `aria-label` (D-32). Members see these messages for each error code; the API's own `message` is generic and is not shown. The same table is in the OpenAPI extension `x-user-messages`.

| Code | Status | Message |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Check the highlighted fields and try again. |
| `TOKEN_INVALID` | 400 | This link or code is no longer valid. Request a new one. |
| `INVITE_INVALID` | 400 | This invitation is not valid. Ask for a new invitation. |
| `AUTH_REQUIRED` | 401 | Sign in to continue. |
| `SESSION_EXPIRED` | 401 | Your session has ended. Sign in again. |
| `INVALID_CREDENTIALS` | 401 | That email and password, or code, did not match. |
| `FORBIDDEN` | 403 | You can't do that. |
| `ACCOUNT_RESTRICTED` | 403 | Your account can't do this right now. Check your account status. |
| `MFA_REQUIRED` | 403 | Set up your authenticator app to continue. |
| `REAUTH_REQUIRED` | 403 | Confirm it's you to continue. |
| `CSRF_INVALID` | 403 | This page is out of date. Reload and try again. |
| `NOT_FOUND` | 404 | This item isn't available. |
| `METHOD_NOT_ALLOWED` | 405 | This action isn't supported. |
| `CONFLICT` | 409 | This conflicts with the current state. Reload and try again. |
| `STALE_VERSION` | 409 | This changed since you opened it. Reload to see the latest version. |
| `IDEMPOTENCY_CONFLICT` | 409 | This request was already used for something else. Start again. |
| `OPERATION_PENDING` | 409 | This is still being prepared. Try again shortly. |
| `EXPORT_TOO_LARGE` | 409 | Your export is larger than the current limit. Contact an administrator. |
| `PAYLOAD_TOO_LARGE` | 413 | That file or request is too large. |
| `UNSUPPORTED_MEDIA` | 415 | Use a JPEG, PNG or WebP image. |
| `RATE_LIMITED` | 429 | Too many attempts. Wait a moment and try again. |
| `QUOTA_EXCEEDED` | 429 | This limit has been reached for now. |
| `INTERNAL_ERROR` | 500 | Something went wrong on our side. Try again. |
| `FEATURE_PAUSED` | 503 | This feature is paused right now. |
| `SERVICE_UNAVAILABLE` | 503 | Mingrove is temporarily unavailable. Try again soon. |

Field errors (`VALIDATION_ERROR` with `fields`) appear next to their inputs; `RATE_LIMITED` adds the wait from `Retry-After` when known.

All screens distinguish first loading, populated data, legitimate empty results, next-page loading, recoverable error, unauthorized/expired session and missing/invisible resource. Forms link inline errors to fields, keep password-manager support and prevent duplicate submissions. Dialogs restore focus after completion and keyboard actions match visible behavior.

## 8. Database migration and incremental rollout

### Compatibility-first implementation sequence

The historical baseline build is now reproducible in an isolated clean install, and the target-stack probe validates final PostgreSQL/Next integration and both reference schema versions. Preserve the exact old source/database privately as evidence. M0 will formally adopt these results, recheck the currently supported patch versions, verify the selected deployment architecture and run the complete regression foundation before modifying application source.

PostgreSQL 17 is the only database from M1 (D-04): in Docker Compose for development and CI, and on the host for the demo. WP2 applies the full V1 reference schema (`v1.prisma` plus `v1.constraints.sql`) as the first migration; tables are filled as their work packages arrive, so there is no provider switch and no transitional SQLite schema. The original SQLite database is never modified. It is read only by the private import script (WP8) through Node's built-in `node:sqlite` module, opened with `readOnly: true`.

### Private import design

The actual original database contains 10 users, 30 posts, 45 comments, 97 likes, and 24 follows. Its credential-bearing file remains private. The fresh source seed independently produces 98 likes and 23 follows. Import verification uses **actual snapshot counts and keys**, not the seed assumptions.

1. Create a consistent protected SQLite backup/read-only source copy. Record migration history, database integrity, FK checks, table counts, timestamp formats, primary-key maxima and case-normalized identity collisions. Keep original backup and credential-bearing source under the agreed retention/access procedure.
2. Prepare the isolated secured rehearsal dataset. Replace every demo credential with independent freshly generated Argon2id hashes and eligible test-only account state. Remove plaintext columns from the secured active copy. Keep production/invitation accounts fresh; the original ten accounts are private migration fixtures.
3. Generate PostgreSQL schema migrations with pinned Prisma 7, reviewed SQL and supplemental checks. Archive the old provider-specific migration history. Use the appropriate V1 schema subset per slice and converge on the validated V1 reference by the release. Append custom SQL in versioned migrations. Keep V2 changes additive.
4. Read validated source records with `node:sqlite` (read-only) in the private rehearsal. Map timestamps to UTC ISO/Date values preserving their recorded instant and apply the D-24 rules: username lower-cased if it then matches `^[a-z0-9_]{3,30}$` and is unique, otherwise `legacy_<id>` (a later ID loses a case collision); display name is the original username; email trimmed and lower-cased, a collision stops the import. Preserve IDs and FK pairs. Report every changed handle and rejected row. Generate stable new identity/resource UUIDs and record the mapping securely for repeatability.
5. Convert only `data:image/png`, `data:image/jpeg` and `data:image/webp` base64 values within the original size limits through the validated media pipeline, and associate the resulting asset IDs. Any other value, including an external URL (the original app accepted any string), is dropped and listed in the protected import report with the media checksums/status.
6. Import user records first, then posts, comments, likes and follows in dependency order, preserving original integer IDs. Import other eligible secured rehearsal state only where deliberately scoped. Exclude old session/recovery credentials and expire/reissue access appropriately.
7. Use a transaction for the small source data set or deterministic resumable batches in a larger case. Verify the manifest/run identity, target emptiness or expected previously imported keys, and guard duplicate retries. Stage external media separately, reconcile failures before attaching.
8. Reset PostgreSQL sequences after explicit ID insertion. Use a whitelisted table selection and `pg_get_serial_sequence`, with correct empty-table semantics. Example for the User table:

```sql
SELECT setval(
  pg_get_serial_sequence('"User"', 'id'),
  COALESCE(MAX(id), 1),
  COUNT(*) > 0
) FROM "User";
```

9. Compare source/target counts, complete ID/key and relation pair sets, sampled or hashed normalized content/timestamps, uniqueness, image associations, password-hash format and FK integrity. Test an inserted new record obtains an ID greater than imported maximum. Run the following-feed, cross-account browsing, profile and statistics regressions against the secured target.
10. Rehearse paused writes, target verification, secure application connection switch, and rollback before accepting writes. After accepting new writes, use a compatible application rollback or a verified forward/data recovery procedure that preserves the new transactions. Avoid a stale database cutover.

The hosted demonstration starts with a fresh PostgreSQL database and newly authorized synthetic invite accounts. Its deployment uses the reviewed active migration history, never the private original database or hardcoded legacy credentials.

### Prisma 7 configuration and build steps

Use generated client output outside source-control tracking and a Prisma config file with the datasource/migration URL. Runtime uses the PostgreSQL driver adapter and explicitly bounded pool parameters.

```ts
// prisma.config.ts (reference)
import { defineConfig, env } from "prisma/config"
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: env("MIGRATION_DATABASE_URL") }
})
```

```ts
// lib/prisma.ts (reference)
const adapter = new PrismaPg({
  connectionString: config.databaseUrl,
  max: config.poolMax,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000
})
const prisma = new PrismaClient({ adapter })
```

Use a development global singleton for hot reloads. At release, run the pinned Prisma migration CLI with a distinct migration credential and then start the app with runtime privileges after readiness.

Engine supply (D-09): the image build runs `prisma --version` after `npm ci`, which downloads and checksum-verifies the schema engine into a cached layer, so a deploy never downloads one. CI caches `node_modules/@prisma/engines` keyed on the lockfile hash, and `PRISMA_ENGINES_MIRROR` points to an internal mirror where the default engine host is blocked. Migrations that contain PL/pgSQL (`$$` bodies) run only through `prisma migrate deploy` with the native engine; the driver-adapter path mis-parses them. The isolated proof generated and validated both release schemas with Prisma 7.10.1, deployed a V1 migration plus custom constraints, and used separate V2 schema and follow-up constraint migrations for the new enum value and dependent partial index. Separate migration of PostgreSQL enum additions from SQL that uses the new value avoids a transaction-order problem.

The local development and CI path uses PostgreSQL after the provider cutover. Product fixtures are deterministic and separate from benchmark generation. Protect reset commands with explicit environment and disposable-database identity checks.

## 9. Performance and operational design

### Read/write optimization and performance measurement

Initial API design already bounds every collection, validates query sizes, returns only allowlisted projections, uses private media streams and avoids full feed/user reloads. M5 measures this implementation and optimizes proven bottlenecks.

| Hot path | Query/implementation approach |
| --- | --- |
| Following/profile/latest timeline | Indexed author/time/ID and moderation ordering, bounded visibility query, batched engagement/author fields. Profile and following share core predicate. |
| Comments | Post/time/ID index and separate ascending page; never embed the full thread in feed records. |
| People and relationships | Canonical handle ordering, unique/reverse follow and block indexes, bounded literal search and optional measured search index. |
| Session/auth | Unique digest lookup, bounded expiry refresh, indexed user session/expiry checks; no stale permission cache. |
| Media | Private correctly sized raster variants, known dimensions, lazy load below fold, bounded stream and decoder parallelism. Content never appears as large inline strings in normal list records. |
| Analytics | One aggregate statement run by the worker every 60 s into `StatisticsSnapshot`; the request reads one row (D-12). V2 event/date indexes. |
| Notifications | Recipient/time/ID, unread partial index, minimal signal per changed inbox, durable page reconciliation. |

Use the roadmap's functional fixture and standard workload (1,000 users, 20,000 posts, 100,000 comments, 200,000 likes, 20,000 follows) in disposable benchmark environments, never the charged demo quota. Load tests use k6 (D-26): 25 virtual users for 10 minutes on the reference VM size, with the mix feed 40%, post detail 15%, profile 10%, people search 5%, like or unlike 10%, follow or unfollow 5%, comment 5%, post 5%, statistics 3%, media 2%. Single-client measurements of the central queries on that dataset (PostgreSQL 16, two vCPUs) were: following feed p50 1.9 / p95 2.7 ms, cursor page 11 1.7 / 2.4 ms, page projection 4.6 / 9.3 ms, people search 1.4 / 2.5 ms, and the statistics statement 763 / 803 ms (hence the snapshot). Record exact versions, seed, environment, concurrency, duration, p50/p95, payload size, query count, throughput, error rate, CPU/memory/pool state and `EXPLAIN (ANALYZE, BUFFERS)`. Initial goals are p95 ordinary read ≤300 ms, social write ≤400 ms excluding independently measured hash/file work, analytics ≤750 ms, first 20-post JSON ≤100 KiB, unexpected 5xx <0.5% with intact data, and V2 notification latency p95 ≤2 seconds. Record core-web-vitals lab evidence before release and field measurements when samples support them.

### Environment variables and validation

| Key/group | Purpose |
| --- | --- |
| `APP_ENV`, `APP_URL` | Explicit development/test/demo/production identity and trusted absolute origin. Determines hosted invite and HTTPS cookie policy. |
| `DATABASE_URL`, `MIGRATION_DATABASE_URL` | Separate runtime and migration connection settings. Require TLS and appropriate provider connection pool limits on hosted DB. |
| `DB_POOL_MAX`, timeouts | Bounded per-instance pool budget (web 10, worker 4, V2 listener 1). The total across containers stays below `max_connections`. |
| `TRUSTED_PROXY_CIDRS` | Networks of the trusted proxy (D-07); required in hosted environments. |
| `CSRF_HMAC_KEY`, `CURSOR_HMAC_KEY`, `RATE_HMAC_KEY`, `INVITE_HMAC_KEY`, `AUDIT_HMAC_KEY` | Distinct random secret material for the respective fixed purposes. |
| `MFA_KEYRING`, `MFA_ACTIVE_KEY_ID` | Protected versioned encryption keys from secret/key management. Retain authorized old decrypt capability for rotation/recovery only within policy. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, scoped credential keys, `S3_FORCE_PATH_STYLE` | Private media and export storage adapter configuration. |
| `JOURNAL_S3_BUCKET`, `JOURNAL_S3_ACCESS_KEY_ID`, `JOURNAL_S3_SECRET_ACCESS_KEY` | Write-once privacy journal bucket and its put/get/list-only key (D-10), used by the worker and the reconcile command only. |
| `STATS_REFRESH_SECONDS` | Statistics snapshot interval, default 60; 0 computes on every read (tests). |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_TLS`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | Transactional email adapter and authorized sender. Local tests use mail capture. |
| `DEMO_INVITES_REQUIRED`, bounded quota/retention settings | Validated environment-specific feature and quota defaults. |
| `EMERGENCY_PAUSE_<KEY>` | Trusted deployment-level restrictive flags for the D-22 keys, with deny precedence over database enable settings. |
| `LOG_LEVEL`, monitoring endpoint/credentials | Structured logging and error/metric reporting with required privacy redaction. |

Use a safe `.env.example` with placeholders and local synthetic configuration. Validate configuration at startup, including key lengths/encoding, origin scheme, enum and numeric bounds and environment restrictions. Keep runtime secrets outside tracked files, build assets, client props and NEXT_PUBLIC values. Redact connection URLs, token/cookie fields, secrets and private payloads in structured logs.

### Container and hosting topology

**Status, 22 December 2026: no hosted deployment.** The owner decided that Mingrove runs locally only. The running topology is `compose.yaml` on the owner's computer: PostgreSQL 17, SeaweedFS for the S3 buckets (a one-shot `buckets` container creates them), Mailpit for email, and a one-shot `migrate` container that applies the migrations (I-13) before `web` and `worker` start. The local journal bucket has no object lock, so `JOURNAL_OBJECT_LOCK` is off there (I-14). The VM, Caddy, WAL-G and the hosted services below remain the reference design for a future deployment; the expanded figure in `design/architecture/` tags them HOSTED.

```mermaid
flowchart LR
    Member["Member browser · http://localhost:3000"] --> Web["web · Next.js"]
    subgraph Local["Owner's computer · Docker Compose (compose.yaml)"]
      Migrate["migrate · one-shot, prisma migrate deploy"] --> Pg[("postgres · PostgreSQL 17")]
      Web --> Pg
      Worker["worker · same image"] --> Pg
      Web --> S3[("seaweedfs · S3 API: media, exports, journal")]
      Worker --> S3
      Worker --> Mail["mailpit · SMTP capture, inbox on :8025"]
    end
```

The reference deployment is one Linux VM (2 vCPU, 4 GiB RAM, 40 GiB disk) running Docker Compose (D-17):

```mermaid
flowchart LR
    Member["Member browser"] --> Caddy["caddy · TLS, HSTS, only trusted proxy"]
    subgraph VM["Linux VM · Docker Compose"]
      Caddy --> Web["web · Next.js (V2 test: 2 replicas)"]
      Worker["worker · same image · npm run worker"]
      Web --> Pg[("postgres · PostgreSQL 17 + WAL-G")]
      Worker --> Pg
    end
    Web --> Media[("S3 bucket · media and exports, private, versioned")]
    Worker --> Media
    Worker --> JournalBucket[("S3 bucket · privacy journal, object lock")]
    Worker --> SMTP["Transactional SMTP"]
    Pg --> WAL[("S3 bucket · WAL-G base backups and WAL")]
    Web --> Monitor["Logs, metrics, error monitor"]
```

| Service | Configuration |
| --- | --- |
| `caddy` | Automatic TLS, HSTS one year, overwrites `X-Forwarded-For`, `flush_interval -1` on `/api/notifications/stream`, maintenance page during restores. |
| `web` | Non-root Node 24 image with `next start`; at least 1 GiB memory (D-16). |
| `worker` | Same image, `npm run worker` (section 6.6). |
| `postgres` | PostgreSQL 17, UTF-8 with C.UTF-8 ctype, `max_connections` 50, WAL-G with `archive_timeout = 60`, daily base backup, 35-day retention. |

Object storage is a managed S3-compatible service with object lock; email uses a transactional SMTP provider with a verified sending domain. The vendor is chosen at M6 from this capability list: a VM that runs Docker, S3-compatible storage with object lock and versioning, SMTP with a sending domain, and a monthly cost inside the approved worksheet. Recovery targets are RPO 1 hour and RTO 2 hours; the design delivers a recovery point of about one minute.

Local Compose provides the same services with SeaweedFS for S3 and Mailpit for SMTP capture. CI uses disposable databases and storage. The application image runs non-root, installs pinned dependencies, fetches the Prisma engine and builds Next in stages (D-09). Use one explicit migration step, a readiness check and a versioned release image digest. The proof used Debian Bookworm slim plus ca-certificates/OpenSSL, a non-root Node user, Next production build and local Docker runtime.

### Health, logging and failure behavior

- GET live verifies the process can respond. GET ready checks required schema compatibility, DB availability and restoration/operational safety state with bounded timeouts. Report minimally; distinguish required healthy state from optional email/analytics degradation.
- Log JSON request ID, severity, endpoint, safe actor reference as appropriate, status, duration and sanitized cause. Collect request latency/rates, database pool and readiness, storage/email/job failures, privacy cleanup delay, quota/reservation usage and cost indicators. Redact password, verification/recovery, session/cookie, email link, raw auth header and sensitive user/audit fields.
- Database/control-state outage denies protected/expensive operations with sanitized 503, pauses dependent workers, preserves durable pending work, and triggers alerts. Email provider outage leaves unverified/recovery state protected and queued, subject to bounded retry. Storage outage leaves objects private and unattached until verified.
- Missing key material or failed authentic decryption denies affected auth/recovery/restore operations. Rotate keys with explicit encrypted record versions and authorized recovery of old backups; verify re-encryption and incident handling. Admin UI loss falls back to restricted provider/ingress operator controls with stronger deny precedence.
- A restored database stays behind the maintenance page until the restore runbook in section 6.5 is complete: journal verification and replay, session revocation, media reconciliation, smoke tests and the owner's recorded sign-off. A journal chain that fails verification stops the runbook; the owner decides on read-only reopening.

Test each operational fault in restricted staging with synthetic data, verify safe failure, alert, restart/retry, consistency and actual recovery time. Document backup settings, key recovery, incident responses and rollback in the release runbooks.

### Retention and cost controls

Use the roadmap's explicit retention table as the implementation policy. Maintenance jobs enforce unverified registration expiry (14 days), unused invites (72 hours), voluntary deactivation expiry (180 days), deletion grace (14 days), expired/used auth record cleanup (24 hours), staged/removed media cleanup targets (24 hours), export availability (24 hours) and metadata retention (seven days), application logs (30 days), security events (90 days), bounded moderation evidence (365 days), V2 notices/events (180 days), permitted nonidentifying aggregates (24 months), normal encrypted backups/object recovery versions (35 days) and privacy journal entries and segments (40 days, longer than the backups they protect). Document actual provider capabilities and verify expiry with controllable clocks and isolated restored copies.

Initial hosted resource settings mirror the roadmap, including a proposed USD 50/month planning target, 100 admitted member accounts, 20 weekly invites, 50 MiB/100 media items per member, 2 GiB active/staged/export storage, 100,000 storage requests/month, 100 daily/1,000 monthly email deliveries, bounded request/image/export concurrency and 10 GiB monthly media egress. Ordinary API requests are rate-limited, not metered (D-28). Provider-specific fixed charges, variable unit prices/ceilings, backup/monitoring costs, forecast and uncapped exposure determine approved final values. Alert at 50/80/100%, automatically pause costly optional usage when remaining discretionary allocation is insufficient, and reserve essential security/privacy/recovery capacity. Provider-enforced limits are verified separately.

### Deployment and rollback procedure

1. Validate clean supported dependencies and lockfile, static checks, migrations, unit/integration/browser/security tests, supply-chain scan/SBOM/license review and build image digest.
2. Apply reviewed compatible migrations using a release job with least necessary dedicated credentials. Confirm target schema and recovery point. Start the non-root app with runtime secrets and verify health/readiness.
3. Verify restricted HTTPS staging, email/invites, media access, security headers, permissions, retention/quotas/emergency controls, monitoring and benchmark results.
4. Restore a previous backup to an isolated target and run the section 6.5 restore runbook, including journal replay and media reconciliation, and an application rollback. Verify new writes and schema compatibility when reverting image versions.
5. Complete human usability and independent release verification against the exact candidate. Resolve automatic rejection conditions, record any allowed lower-severity acceptance and authorized release decision before inviting the approved audience or publishing a tag.

## 10. Implementation sequence and verification

### Implementation-ready work packages

The roadmap milestones are implemented through the following packages (D-29). A package starts when its dependencies are complete and ends with its tests passing, a short result note in `docs/progress/` and a commit. Estimates are ideal working days for one developer, tests and documentation included (D-19): V1 100 days (120 with a 20% contingency), V2 30 days (36). Keep V1 scope independent of V2 work.

Critical path: WP0 → WP1 → WP2 → WP3 → WP4 → WP5/WP6 → WP9 → WP10/WP11 → WP12 → WP14 → WP15 → WP16. WP7, WP8 and WP13 run beside it once their dependencies are done.

| Package / milestone | Depends on | Days | Deliverables | Exit criteria |
| --- | --- | --- | --- | --- |
| WP0 / M0 Baseline evidence | — | 3 | Private backup and SHA-256 of `prisma/dev.db`; baseline harness run; threat-model outline; ASVS 5.0.0 Level 1–2 matrix (253 rows) generated from the pinned CSV | 20 baseline API and 12 browser checks pass on the untouched original; matrix and backup hash committed |
| WP1 / M0 Tooling and CI | WP0 | 4 | Node 24, strict TypeScript (with `allowJs` during migration), ESLint, Vitest, Playwright; Docker Compose with PostgreSQL 17, SeaweedFS and Mailpit; GitHub Actions for lint, types, unit and PostgreSQL integration tests and build, with the Prisma engine cache (D-09); `.env.example` | CI green from a clean checkout; `docker compose up` gives a working stack; baseline checks run in CI |
| WP2 / M1 Platform core | WP1 | 5 | Validated configuration; logger with redaction; request IDs; typed API wrapper and error mapper for every OpenAPI code; transaction helper and lock functions (D-01); Prisma 7 client with the pg adapter; migration 1 = V1 reference schema and constraints; synthetic seed | `migrate deploy` twice (second a no-op); the harness database checks pass against this migration; deadlock and lock-timeout retries proven through Prisma; each error code maps to its status |
| WP3 / M1 Authentication | WP2 | 12 | Password service with screening (D-08); sessions, challenges, CSRF and cookies (D-05, D-06); rate limiter and client-IP rule (D-07); every authentication endpoint in the OpenAPI file, including lost-factor recovery (D-03); email jobs on a minimal worker; functional authentication pages | Each authentication endpoint has positive, negative and rate-limit tests; TOTP current-step and replay tests; the five-failure challenge test; the 72-hour recovery test with a controlled clock; no plaintext password anywhere |
| WP4 / M1 Protected API conversion | WP3 | 8 | Original endpoints on the new contract (posts, comments, likes, follows, users, statistics) with principals, CSRF, validation, DTO allowlists and visibility predicates; `SessionProvider` replaces the stored user ID; arbitrary image strings refused | API-POLICY matrix for every converted route; actor substitution denied; every preserved behaviour in the roadmap's list has a passing test on the new contract |
| WP5 / M2 Lists and queries | WP4 | 5 | Signed cursors; feed, profile, comments, people search, suggestions, followers and following; projections and counts | Cursor tests (ties, deleted anchor, tampering); no unbounded list; first 20-post JSON ≤ 100 KiB on the fixture |
| WP6 / M2 Media | WP4 | 7 | Upload route, Sharp pipeline, S3 adapter, staged/attached lifecycle on the triggers, media GET with ETag (D-16), cleanup job, storage reservations | MEDIA tests pass; peak memory of two concurrent 20-megapixel decodes measured and container memory set from it; orphan query empty after the suite |
| WP7 / M2 Privacy journal and worker | WP3 | 5 | Journal appends in every writer of section 6.5 (the WP3 credential writers retrofitted); worker loop with jobs and periodic tasks; shipper; `privacy:reconcile` and `media:reconcile` | Payload-schema test; atomicity, retry, tamper and restore-emulation tests on the application's own code, as in the harness |
| WP8 / M2 Legacy import rehearsal | WP6 | 3 | `scripts/migrate-legacy.ts` with `node:sqlite` read-only, D-24 mapping, media conversion, import report, sequence reset | Counts and keys match the snapshot (10 users, 30 posts, 45 comments, 97 likes, 24 follows); new rows get IDs above the imported maximum; the original file's hash is unchanged |
| WP9 / M3 Design system and pages | WP5, WP6 | 12 | Tokens including the control border (D-27), fonts, Lucide icons, AppShell, every V1 page of the route table with all screen states, the error messages of section 7 | axe reports no serious violations on any page; keyboard walkthrough; contrast table re-measured; screenshots at 320–1440 px |
| WP10 / M4 Account lifecycle | WP7, WP9 | 7 | Deactivate and reactivate, deletion, cancellation and ordered purge, exports in the D-14 format, retention sweep | PRIV tests including a purge with media; export manifest valid against its schema; expired download 404; deadlines with a controlled clock |
| WP11 / M4 Safety | WP7, WP9 | 4 | Blocks and mutes with the policy applied everywhere; safety page | SAFE tests through feed, profile, direct URL, search, relationship lists, media and counts; block and follow in both commit orders |
| WP12 / M4 Reports, moderation, administration | WP10, WP11 | 7 | Reports, queue, hide and restore, suspension and roles, audit, invites, feature controls (D-22), account search (D-15), `admin:provision`, session revocation | Role-escalation tests; last-administrator protection; audited search; duplicate-report handling |
| WP13 / M4 Statistics | WP7 | 2 | Statistics statement, snapshot refresh, `/stats` page | Equivalence test with the original JavaScript; zero and visibility cases; `GET /api/stats` p95 ≤ 50 ms |
| WP14 / M5 Performance | WP12, WP13 | 4 | Standard dataset seed, k6 scenarios (D-26), `EXPLAIN (ANALYZE, BUFFERS)` review, index changes | p95 ordinary read ≤ 300 ms, social write ≤ 400 ms, unexpected 5xx < 0.5% at 25 virtual users for 10 minutes on the reference VM size; report committed |
| WP15 / M6 Deployment and operations | WP14 | 7 | Production image and Compose (Caddy, web, worker, PostgreSQL with WAL-G), secrets, backups, monitoring and alerts, cost worksheet, emergency flags, SBOM and licences, restore drill | Deploy from the image digest; a point-in-time restore drill with journal replay inside RTO 2 h; alerts fire in a fault drill; budget approved |
| WP16 / M7 V1 release | WP15 | 5 | Documentation, screenshots, usability study with 3–5 people, independent review, fixes and retest | The V1.0 release gate of the roadmap passes and is recorded |
| WP17 / V2-M1 Foundation and editing | WP16 | 5 | V2 migrations (two steps), post editing with `expectedVersion` and the `EDITED` journal entry, bookmarks, activity events | V1 regression green; stale edit returns 409; repeated save idempotent; one event per change |
| WP18 / V2-M1 Discovery | WP17 | 4 | Latest and media filters, people and post search with the GIN index, ranked cursors | Visibility, ranking and pagination tests; search p95 ≤ 300 ms on the standard dataset |
| WP19 / V2-M2 Notifications | WP17 | 7 | Notifications in the social transactions, preferences, inbox API and page, SSE with LISTEN and stream caps (D-23) | Dedupe and suppression tests including blocks, mutes and preferences; reconnect test; delivery p95 ≤ 2 s across two web replicas |
| WP20 / V2-M3 Analytics and moderation | WP17 | 6 | Trends (D-31), personal and staff analytics pages, `IN_REVIEW` workflow, queue filters, report history | Deterministic date, zero and coverage tests; privacy-scope tests |
| WP21 / V2-M4 Performance and operations | WP18, WP19, WP20 | 4 | k6 run with the V2 endpoints, two-replica drills, restore drill with V2 tables | V1 targets still met; drills pass |
| WP22 / V2-M4 V2 release | WP21 | 4 | Documentation, screenshots, follow-up usability, independent review | The V2.0 release gate passes and is recorded |

### Testing contract and evidence mapping

Use Vitest for domain/validation units and integration checks with actual PostgreSQL in the final stack, plus Playwright for ordinary user journeys on the real application. Integrations include database, object store and captured mail, with controlled clocks and faults. Every protected route should have an explicit principal/role/ownership and negative path matrix.

| Test ID family | Coverage and required evidence |
| --- | --- |
| BASE-* | Existing registration/login/social/feed/profile/comments/likes/follows/share/stats outcomes characterized before security changes and preserved in verified new flow. |
| AUTH-* | Argon2id hash storage, common password validation, verification and resend, token expiry/reuse, pre-auth challenge scope, MFA/enrollment/replay/recovery, reset, current/other session revocation, expiry, rate limits, enumeration defenses. |
| API-POLICY-* | Every protected API rejects missing/expired/forged identity, unauthorized target or role, wrong lifecycle, CSRF, invalid input and unexpected fields. Validate allowlisted nested response shapes. |
| DATA-* | Unique relations, self-target constraints, post/comment ownership, cascades, migrations, explicit IDs/timestamps/sequence, cursor ordering and missing anchor, typed DB error mapping. |
| MEDIA-* | Input sizes/signatures/pixel caps/raster formats, invalid routes/storage failures, staged ownership and state, attachment trigger, blocked/suspended/deleted access, cleanup and quota consistency. |
| PRIV-* | Own export and private download, expiry, deactivation/reactivation/deletion/cancel/purge, failure retry, retention deadlines, pseudonymized evidence, journal atomicity and payload schema, shipping retry, chain verification and restore reconciliation. |
| SAFE-* | Reciprocal block and mute policies through feed/profile/direct URL/search/relation/media/count, report-and-block, moderation resolution, staff boundaries and admin escalation. |
| CONC-* | Both orders of block/follow/comment, the REPEATABLE READ negative control, shared author locks with a waiting suspension, lock-timeout retry, session revoke/sensitive operation, deletion/upload/export, final quota across processes, single-use secret, five-failure challenge, duplicate transitions and V2 event/edit cases. |
| UX-* | All required page states, keyboard/forms/dialogs, contrast, touch size, reduced motion, browser/device matrix, human unfamiliar-user tasks and retest. |
| OPS-* | Clean Docker/CI, minimal health, secret config, provider outages, approved budget and emergency flags, persistent data, point-in-time restore with journal replay, broken-chain handling, key recovery, rollback, SBOM/license evidence. |
| PERF-* | k6 standard run (D-26), statistics refresh time, decode memory, query plans for the hot paths. |
| V2-* | Editing/version, saved content, advanced ranking/filtering, notifications/preferences/SSE and multi-instance reconnect, and true time-range analytics. |

At M0, generate the complete ASVS 5.0.0 verification matrix from the pinned official requirements and populate it through implementation. Include requirement ID, applicability, control implementation, concrete test or review evidence, expected/actual result, candidate and reviewer. For example, password/replay controls map to v5.0.0-6.2.4 and 6.5.1, server session and termination controls to 7.2.1 and 7.4.1, object/field permissions to 8.2.2 and 8.2.3, CSRF to 3.5.1, uploads to 5.2.2, quotas and pixel limits to 5.2.4 and 5.2.6 (both Level 3, beyond the Level 2 target, D-30), brute-force controls to 6.1.1 and 6.3.1 (D-02), breached passwords to 6.2.4 and 6.2.12 (D-08), lost factors to 6.4.4 (D-03), TOTP lifetime to 6.5.5 (D-21), session timeouts to 7.3.1 and 7.3.2 (D-05), privacy data protection to 14.1.1/14.1.2 and resource/supply-chain controls to 2.4.1/15.1.2/15.1.3. Verify the exact requirements against the pinned catalog, reproduce the tests and record outcomes independently. [ASVS 5.0.0 requirements](https://asvs.owasp.org/downloads/), [pinned catalog CSV](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv).

Automatically reject unresolved applicable Critical findings, High security/privacy/safety findings and High findings in essential product or recovery functions, failed essential regressions or acceptance tests, missing required evidence or applicable ASVS verification, untriaged security findings, failed privacy-aware restoration/recovery, unapproved spending exposure, unavailable required emergency controls and missing independent/human verification. Lower-severity residual findings follow the roadmap's explicit reviewer/owner approval and remediation policy. Only claim ASVS Level 2 achievement when all applicable Level 1 and 2 requirements have independently verified satisfaction and reviewed applicability decisions.

### Independent usability study

Arrange three to five authorized unfamiliar human participants for the restricted V1 candidate, with consent and synthetic accounts. Give task goals only: create/verify account, discover/follow a member, publish a post, change security settings, report/block, and request deletion. Observe completion, assistance, device, errors/misunderstanding and time where useful. Record anonymized raw counts and completion percentages, investigate essential journey and privacy/security blockers, revise UI and retest the affected journeys. Repeat targeted testing for added V2 workflows. This human study complements the automated browser and accessibility checks.

## 11. Feasibility and open implementation checks

See the [validation results and procedure](design/validation/RESULTS.md) and [reproducible proof instructions](design/validation/README.md).

Revision 1's proof (Docker on Linux arm64, PostgreSQL 17.11) is recorded in RESULTS.md. Revision 2 re-ran the database, native and V2 checks against the revised schemas on Linux x86_64 with PostgreSQL 16.15 and Node 22.23, without Docker; the revision 2 addendum in RESULTS.md has the details.

| Design validation | Revision 2 result |
| --- | --- |
| Reference schemas | Both Prisma schemas validate; Prisma 7.10.1 generates both clients; strict TypeScript and the Next 16.5.3 production build pass. |
| V1 migration | SQL generated by the same schema-engine commit (WebAssembly build) plus `v1.constraints.sql` applies in one transaction: 29 tables, 6 triggers, 9 partial indexes, 47 CHECK constraints. |
| Database checks | 19 of 19 pass, also on repeated runs: constraints, the D-01 concurrency rules (both commit orders, the REPEATABLE READ negative control, shared author locks, lock-timeout retry), session revocation, session timestamps, media triggers and ordered purge, staged-attachment race, final quota unit, tokens including lost-factor recovery, the five-failure challenge, transactional notifications, the privacy journal (atomicity, order, shipping, tamper detection, restore emulation) and the statistics equivalence. |
| Native checks | Argon2id; TOTP accepting the current step only and refusing previous-step codes and replays; authenticated encryption; Sharp limits. The S3 check runs in the Compose flow. |
| V2 migration | Applying the V2 SQL in one transaction fails on the new enum value, as designed; the two-step apply succeeds, preserves data and generates the V2 client; identity-free dedupe keys are enforced and the activity event key is gone. |
| Statistics cost | One statement for all eight metrics on the standard dataset: p50 763 ms, p95 803 ms, which led to the snapshot design (D-12). |
| API contract | 82 operations (69 V1, 13 V2) lint clean with Redocly; the export and journal schemas validate their examples and reject three negative cases. |
| Baseline harness | Extended to 20 API and 12 browser checks to cover the whole preservation contract; it needs the Prisma 5 engine host, which was not reachable in the revision 2 environment. |

Lessons from the proof that shape the design: the Argon2id const-enum/isolatedModules fix; the Prisma 7 driver-adapter and generated-client changes; native Linux runtime dependencies; SQL checks, partial indexes and triggers kept in migration history and applied by the native engine; V2 enum additions committed before indexes use them; and READ COMMITTED as the only safe level for lock-then-check.

Still to do during implementation: the production services and UI, the private legacy import rehearsal, provider hosting and recovery drills, the full ASVS audit, performance measurement of the full application, human usability testing and independent release verification. On a machine with Docker and network access, also run the Compose flow (including the S3 check) and the extended baseline harness.

### Design reference inventory

| Artifact | Purpose |
| --- | --- |
| Existing detailed design (private development history, D-40) | As-built behavior of the prototype, exact original contracts, file/repository data map, migration and regression baseline. |
| [Professional upgrade roadmap](PROFESSIONAL_UPGRADE_PLAN.md) | Agreed product scope, milestone gates, risk, retention, budget and release policy. |
| [V1 reference Prisma schema](design/schema/v1.prisma) / [SQL constraints](design/schema/v1.constraints.sql) | Exact V1 schema implementation reference with database-level checks. |
| [V2 reference Prisma schema](design/schema/v2.prisma) / [SQL constraints](design/schema/v2.constraints.sql) | Additive advanced data model and indexes/checks. |
| [Decision register](design/DECISIONS.md) | Every design decision (the D entries) and implementation finding (the I entries), each with its reasons, the alternatives that lost, when to revisit it, and its evidence. |
| [OpenAPI contract](design/api/openapi.yaml), [generator](design/api/build_openapi.py) and [lint configuration](design/api/redocly.yaml) | Field-level V1 and V2 HTTP contract with access, CSRF, idempotency, rate-limit and error metadata. |
| [Export schema](design/api/export-manifest.schema.json), [journal segment schema](design/api/journal-segment.schema.json), [examples and validator](design/api/validate-examples.mjs) | Archive and journal formats. |
| Reference code: [`tx.mjs`](design/validation/scripts/lib/tx.mjs), [`privacy-journal.mjs`](design/validation/scripts/lib/privacy-journal.mjs), [`statistics.mjs`](design/validation/scripts/lib/statistics.mjs) | Tested transaction helper, journal (append, ship, verify, reconcile, purge) and statistics, to port into `lib/server/`. |
| [Superseded material](design/superseded/README.md) | Revision 1 files kept for reference only, such as the old ledger SQL. |
| [Design proof folder](design/validation/README.md) | Isolated Docker/Prisma/native/browser harness and commands. |
| [Executed validation evidence](design/validation/RESULTS.md) | Observed outcomes, environment, limitations and compatibility findings. |

Implementation can use this document as the contract for each roadmap work package and the reference artifacts as reviewed starting material. Verify each slice before integrating the next one.
