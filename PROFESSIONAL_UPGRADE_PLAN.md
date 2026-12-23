# Full-Stack Social Networking Platform — Professional Upgrade Plan

**Prepared:** December 21, 2026  
**Status:** Implemented: V1.0 and V2.0 merged into `main` on 22 December 2026. [docs/progress/STATUS.md](docs/progress/STATUS.md) tracks progress and the remaining steps; the checklists below are the original plan and were not ticked off.  
**Working product name:** Mingrove  
**Release objective:** A secure, polished, maintainable social networking platform with a reproducible deployment and documented verification evidence.

> **Design revision 2 (21 December 2026).** The open technical decisions in this roadmap are settled in the [decision register](design/DECISIONS.md) (D-01 to D-32) and written into the [detailed design](MINGROVE_DETAILED_DESIGN.md) and the [API contract](design/api/openapi.yaml). Where this roadmap gives a range or leaves a choice, the register's value applies.

### Roadmap navigation

- [Existing-system review](#2-review-of-the-existing-project)
- [Release strategy](#release-strategy-and-scope)
- [Technology stack and architecture](#3-target-technology-stack)
- [Phase 0 — Baseline and data protection](#5-phase-0--establish-the-baseline-and-protect-project-data)
- [Supported-stack feasibility check](#supported-stack-feasibility-check)
- [Phase 1 — Security and authentication](#6-phase-1--security-authentication-and-regression-testing)
- [Threat model and ASVS verification](#60-threat-model-and-security-verification-standard)
- [Phase 2 — Architecture and database migration](#7-phase-2--typescript-service-layer-postgresql-and-media-storage)
- [Phase 3 — Product identity and user experience](#8-phase-3--original-product-identity-and-premium-user-experience)
- [Phase 4 — New functionality](#9-phase-4--meaningful-product-functionality)
- [Account lifecycle and retention](#91-account-lifecycle-privacy-and-data-retention)
- [Member-controlled safety](#92-blocking-muting-and-member-safety)
- [Phase 5 — Performance and scalability](#10-phase-5--performance-and-scalability)
- [Automated testing and quality assurance](#11-automated-testing-and-quality-assurance)
- [Concurrent security testing](#concurrent-security-and-lifecycle-testing-postgresql)
- [Human usability testing](#independent-human-usability-testing)
- [Phase 6 — Deployment and operations](#12-phase-6--reproducible-deployment-and-operations)
- [Cost and demonstration controls](#operational-cost-and-demonstration-controls)
- [Failure and emergency recovery policy](#failure-and-emergency-recovery-policy)
- [Phase 7 — Documentation and release](#13-phase-7--documentation-repository-organization-and-release)
- [Milestones and completion criteria](#14-implementation-order-and-release-milestones)
- [Independent release verification](#independent-release-verification)
- [Release decision policy](#release-decision-policy)
- [Release acceptance checklists](#15-final-definition-of-done)

## 1. Product vision and delivery strategy

Mingrove will be a community-oriented platform where people create short posts, discover interesting members, follow conversations, interact with content, save posts, and understand their activity. It will have its own visual identity, a carefully designed mobile experience, and the security and operational standards expected of a publicly accessible application.

The existing application is the starting point. It already has Next.js pages, React components, REST-style API routes, a Prisma database, relational models, and repository functions. I will build on those foundations, establish secure behavior first, and evolve each feature through tested, reviewable changes.

The project will demonstrate the complete engineering lifecycle of a full-stack product.

- **Product experience** — intuitive onboarding, a useful feed, meaningful discovery, responsive interaction, and thoughtful visual design.
- **Engineering quality** — strict TypeScript, explicit application boundaries, predictable API contracts, well-defined data models, and repeatable tests.
- **Trust and safety** — secure authentication, resource-level permissions, privacy-conscious responses, abuse protection, and accountable moderation.
- **Operational quality** — reproducible builds, database migrations, accessible monitoring, realistic performance measurements, backups, and recovery procedures.
- **Portfolio quality** — a coherent product story, original branding, a clear architecture, current screenshots, a concise demonstration, and evidence supporting technical claims.

### Proposed product decisions

These decisions give the implementation a concrete direction and can be adjusted during plan review.

| Decision | Proposed direction |
| --- | --- |
| Product name | Mingrove is a working name. Confirm brand, domain, and publishing suitability before creating a public identity. |
| Audience | Individuals who want to share updates, discover people, and participate in conversations. |
| Content visibility | Signed-in members can discover each other and read member-visible posts. This matches the current interface's authenticated browsing flow. Shared links take visitors through sign-in and return them to the requested content. |
| Account model | Email and password, verified email, a second authentication factor, account recovery, revocable sessions, member control over personal data, and privileged roles. |
| Feed | Chronological following feed by default, with community discovery and additional useful filters. |
| Application shape | A modular Next.js application using the existing Pages Router, API routes, and repository pattern. |
| Data | PostgreSQL as the normal development, test, and production database after migration. Object storage for images. |
| Public release | An invitation-controlled demonstration with newly generated synthetic accounts, approved hosting and spending limits, and independently verified security and operational checks. |

### Release strategy and scope

Two product releases keep delivery achievable while retaining the eight engineering milestones. V1.0 establishes the complete, secure core product. V2.0 adds advanced community features and operational maturity using the verified V1.0 foundation.

| | V1.0 — Secure professional platform | V2.0 — Advanced community platform |
| --- | --- | --- |
| Product experience | Original identity, polished responsive light/dark interfaces, accessible onboarding, existing following feed, text/image posts, sharing, comments, likes, people search, profiles, and the eight current community metrics. | Post editing, bookmarks, additional feed filters, improved post/people search, real-time notifications and preferences, advanced analytics, and expanded moderation tools. |
| Architecture | Supported dependencies, strict TypeScript, PostgreSQL, object storage, modular services, documented API contracts, and bounded cursor-paginated lists. | Extend the existing services and models through focused feature slices. Optimize measured multi-feature workloads. |
| Trust and privacy | Argon2id, verified sessions, email verification and recovery, MFA, ownership/role permissions, blocking, muting, reporting, basic moderation, account export/deactivation/deletion, and enforceable retention. | Extend privacy and visibility enforcement across advanced features, expand moderation review tooling, and strengthen controls identified by the threat model. |
| Verification | Complete core regression suite, applicable ASVS 5.0.0 security evidence, accessibility checks, a practical performance baseline, and independent clean-checkout and security review. | Repeat the full V1.0 gates, independently verify the added features, test multi-instance notification delivery and concurrency, and publish before/after performance evidence. |
| Deployment | Reproducible Docker, CI, authorized HTTPS demo, invite controls, budgets/quotas, essential logs and monitoring, backup restore and rollback drills. | Verified multi-instance deployment, operational load testing, refined monitoring and recovery exercises, and updated operational documentation. |
| Localization | English interface. Each page keeps its strings in one module and layouts use logical CSS properties, so a later locale needs no restructuring. | Not part of V2.0 (D-31). English/Arabic with RTL and multilingual search remains a possible later release. |

The V1.0 scope is a release boundary. Once its acceptance criteria pass, complete independent engineering/security review, human usability testing, and the release process. V2.0 work follows as a distinct delivery track. Security, privacy, safety, and the practical recovery controls required for a responsibly hosted V1.0 are part of its initial scope. This final revision fixes the planned feature scope and strengthens compatibility, verification, recovery and spending decisions across the two releases.

**Feature delivery method:** Build in vertical slices. Each slice includes its schema/migration, service and permission rules, API contract, interface, automated tests, documented operational behavior, and verified result. Implement each slice's cursor pagination, visibility rules, and applicable ASVS checks as part of that slice. The design-system milestone provides reusable foundations for those slices.

## 2. Review of the existing project

### Current implementation

I inspected the application source, styling, Prisma schema and migration, seed script, dependency manifest and lockfile, installed primary package versions, Next.js configuration, project documentation, six existing screenshots, and the local database using read-only aggregate queries.

| Area | Current implementation | Location |
| --- | --- | --- |
| Frontend | React 19, Next.js Pages Router, JavaScript, global CSS | `pages/`, `components/`, `css/style.css` |
| Main screens | Login, registration, home feed, people search, profiles, post detail, statistics | `pages/login.js`, `pages/register.js`, `pages/index.js`, `pages/users.js`, `pages/profile/`, `pages/post/`, `pages/stats.js` |
| Shared interface | Layout, post cards, avatars, notices, confirmation dialogs | `components/` |
| Backend | Ten API handler files for authentication, users, posts, comments, likes, follows, and statistics | `pages/api/` |
| Data access | User, post, comment, like, follow, and statistics repositories, plus serializers | `lib/repositories/` |
| Database | Prisma ORM with SQLite and five related application models | `prisma/schema.prisma`, `prisma/migrations/` |
| Browser helpers | JSON requests, relative-time formatting, localStorage-based user identity | `lib/client/` |
| Demo data | A seed script that deletes existing rows before recreating demo records | `prisma/seed.js` |
| Documentation | Prototype README, manual testing template, report queries, demo recording script | `README.md`, `TESTING.md`, `REPORT_QUERIES.md`, `DEMO_SCRIPT.md` |
| Visual assets | Six captured screens showing the existing authentication, feed, discovery, profile, conversation, and statistics interfaces | `screenshots/` |

### Reusable foundations

- The repository pattern gives the new service layer a natural place to delegate database work.
- The relational model already links posts, comments, likes, and follows to users. Unique constraints enforce one like per user/post and one follow per follower/following pair.
- The following feed already implements an important product rule. It includes the member's own posts and posts from people they follow.
- Post and comment deletion, profile editing, and follow/like actions have established UI flows that can be regression-tested.
- The statistics page derives eight metrics from database records. Those metrics provide a foundation for genuine analytics.
- The shared components, CSS theme variables, responsive breakpoints, labeled authentication fields, live notices, and confirmation dialog are a useful base for the redesigned interface.

### Current local database and verification record

| Read-only check | Observed result |
| --- | --- |
| Users | 10 |
| Posts | 30 |
| Comments | 45 |
| Likes | 97 |
| Follow relationships | 24 |
| Applied Prisma migrations | 1 |
| SQLite integrity check | Passed |
| Foreign-key violations | 0 |
| Self-follow relationships | 0 |
| Case-normalized username/email collisions | 0 in the current snapshot |
| Password records in Argon2 format | 0 of 10 |
| Stored profile/post inline images | 0 in the current snapshot |

The README and statistics screenshot show 98 likes and 23 follows. The supplied database contains 97 likes and 24 follows. Existing records will therefore be treated as a real mutable data snapshot when rehearsing migration. The seed script is a separate fixture source. The final supplied review also reports independent confirmation of the database counts, integrity checks and absence of Argon2-formatted passwords.

The project folder has no Git repository at the time of review. Installed versions match the lockfile for Next.js 15.5.15, React/React DOM 19.2.5, and Prisma CLI/Client 5.22.0. The available Node.js version is 22.14.0.

### Baseline build reproduction record

| Attempt | Outcome |
| --- | --- |
| Existing `npm run build` in an isolated temporary copy with the supplied installed dependencies | Failed during the Next.js compilation step. macOS system policy blocked the native SWC library, and the fallback cache directory could not be created. |
| Check for an isolated Docker environment during the follow-up review | Docker CLI was installed. Access to the local Docker daemon socket was denied in that review environment. |
| Fresh `npm ci` in a disposable source copy with the existing lockfile and a separate npm cache | Registry lookups failed with `ENOTFOUND`. The clean dependency installation could therefore not complete and the build did not run. |
| Isolated Linux reproduction for the design proof | Fresh `npm ci` from the lockfile, Prisma generate and migrate, seed and `next build` passed; 16 baseline API and 9 browser checks passed ([design/validation/RESULTS.md](design/validation/RESULTS.md)). |

The source and supplied database were preserved. The production build has since been reproduced in an isolated Linux environment (last row above); the existing manual test document still contains blank result fields. The baseline harness now has 20 API and 12 browser checks covering the whole preservation contract, and M0 runs it again before any change. M0 must reproduce the original locked source and dependencies in a permitted clean macOS or Linux/container environment before beginning major dependency or architecture upgrades. Record the exact environment, command and outcome. If the original build has a source defect, reproduce and document the defect and validate the feature baseline before applying its minimal fix.

### Findings and priorities

| Priority | Finding from the source review | Implementation response |
| --- | --- | --- |
| Critical | `userRepository.js` creates a plaintext `password` field and compares it directly during login. The seed script also creates records with a shared password. | Argon2id, secure credential migration, and account recovery. |
| Critical | `lib/client/session.js` stores a user ID in localStorage. Login returns the user record and creates no verified server session. Client-side logout clears only that ID. | Server-side sessions, secure cookies, expiry, revocation, and a verified current-user endpoint. |
| Critical | Post/comment creation accepts `authorId`, deletion accepts `requesterId`, likes accept `userId`, follows accept `followerId`, and reads accept `viewerId` supplied by the caller. | Resolve the acting member from the session in every handler and enforce resource ownership and privileges in services. |
| Critical | Profile update compares a caller-supplied `requesterId` to the URL ID. Existing owner checks for deletion also rely on unverified IDs. | Verified identity and atomic ownership checks across all mutations. |
| High | `cleanUser()` removes only the password. Public-facing user and nested author objects can still contain email and internal fields. User search also matches email. | Explicit field selections, public and private response types, and privacy-preserving search. |
| High | Avatar validation is primarily browser-side. The API accepts `avatarData` and `imageData` without verifying image content. | Server-enforced limits, content decoding, safe image processing, and object storage. |
| High | Authentication, registration, social mutations, and reads have limited abuse controls, type validation, and consistent error handling. Some delete repositories swallow every database error. | Schema validation, typed errors, rate limits, CSRF protection, and structured error logs. |
| High | The dependency versions are behind currently supported security releases. There is no dependency audit workflow. | Patch the runtime and dependencies in the security phase, with ongoing dependency review. |
| High | The supplied `.gitignore` omits the plain `.env` file and several classes of local database, backup, and generated files. The folder contains `.env`, `prisma/dev.db`, `node_modules`, `.next`, and editor/OS metadata. | Protect credentials and local data, introduce clean Git tracking, and use environment templates. |
| High | Unbounded user and post lists, complete comment retrieval on a post, and the full scan of post content for statistics will increase database work and response size as the dataset grows. | Cursor pagination, targeted selections, indexes, bounded analytics, and measured query optimization. |
| Medium | `Layout.js` redirects after initial client rendering, and individual pages duplicate current-user and loading state. Search can issue overlapping requests. Mutations reload entire lists and can be submitted repeatedly. | Shared session state, server-rendered authorization for pages, managed requests, and predictable mutation states. |
| Medium | There is no TypeScript configuration, dedicated lint or test command, automated integration/E2E suite, or GitHub Actions workflow. | Incremental TypeScript adoption and automated regression gates. |
| Medium | The current screenshots show a basic three-column social layout, generic initial-letter branding, demo credentials on login, and instructional panels. Navigation collapses to icons on narrow screens and the mobile sidebar consumes feed width. | An original design system, purposeful content, accessible interactions, and mobile-first navigation. |
| Medium | `ConfirmModal` has dialog semantics but lacks keyboard focus management and Escape handling. Several icon-only actions and the reply field lack clear accessible labels. Empty, loading, missing-resource, and error states overlap. | Accessibility fixes, deliberate interaction states, and keyboard and screen-reader verification. |

## 3. Target technology stack

I will retain the core stack and introduce dependencies where they support a specific product or engineering requirement.

| Concern | Target |
| --- | --- |
| Runtime | Latest patched Node.js 24 LTS release, pinned consistently in development, CI, and the container image. |
| Web framework | Supported, security-patched Next.js 16.x with compatible React 19 releases. Keep existing Pages Router routes and React components. |
| Language | Strict TypeScript for application code, API contracts, services, repositories, and tests. |
| Database | PostgreSQL 17 on the latest supported patch, Prisma ORM 7 on its newest maintained release, and the PostgreSQL driver adapter. |
| Passwords and sessions | Argon2id through a maintained implementation such as `@node-rs/argon2`, cryptographically secure random tokens, a database-backed session store, and a maintained cookie library. |
| Validation | Zod schemas shared where appropriate by forms and API handlers, with server validation as the authority. |
| Email | Transactional email via an SMTP adapter, with a local email capture service such as Mailpit for development and tests. |
| Images | Sharp or an equivalent maintained raster image decoder, S3-compatible object storage, and a small storage adapter. |
| Client data management | A query library such as TanStack Query for paginated reads, cache invalidation, and reliable mutation state, plus a verified session provider. |
| Visual system | CSS custom properties, component-scoped styles where useful, self-hosted fonts, one coherent icon library, accessible interactive primitives, and an accessible chart library. |
| Testing | Vitest for units and integration tests, Playwright for browser tests, PostgreSQL-based integration fixtures, and accessibility checks with axe. |
| Operations | Docker and Compose, GitHub Actions, structured logging with Pino or an equivalent logger, error monitoring, database and object-storage backups. |

**Dependency decisions based on the current review.** The Next.js support policy lists 16.x as Active LTS and extends 15.x security maintenance through January 31, 2027. The December 2026 security release lists 16.5.2 and 15.5.31 as patched releases for their respective lines. The locked 15.5.15 needs a security update. I will select the newest compatible patched release at implementation time, using the 16.x line as the target and an immediate patched 15.x update if a major-version issue delays migration. [Next.js support policy](https://nextjs.org/support-policy), [December 2026 security release](https://nextjs.org/blog/december-2026-security-release).

Prisma 7 is maintained and Prisma 8 is currently in release-candidate status. Prisma 5.22.0 will be upgraded to the maintained 7.x line, including its generated-client configuration and driver adapter changes. Node.js 24 LTS and PostgreSQL 17 provide a compatible runtime and database foundation. Exact versions will be checked, pinned, and recorded when the work begins. [Prisma versioning and support](https://www.prisma.io/docs/versioning-and-support), [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Prisma supported databases](https://www.prisma.io/docs/orm/v7/reference/supported-databases), [Node.js release status](https://nodejs.org/en/about/previous-releases).

## 4. Target application architecture

```mermaid
flowchart TD
    Browser["Responsive Next.js interface"] --> Edge["HTTPS ingress"]
    Edge --> API["Pages Router pages and REST API handlers"]
    API --> Guard["Session, permission, validation and rate-limit checks"]
    Guard --> Service["Application services"]
    Guard --> Stream["Authenticated notification stream (V2.0)"]
    Maintenance["Worker process (jobs, journal shipping, statistics)"] --> Service
    Service --> Repository["Prisma repositories"]
    Repository --> DB[("PostgreSQL")]
    Service --> Storage["Image storage adapter"]
    Storage --> Bucket[("Private object storage")]
    Service --> Mail["Transactional email adapter"]
    DB --> Stream
    Stream --> Edge
    API --> Observability["Structured logs, metrics and error monitoring"]
```

| Layer | Responsibility |
| --- | --- |
| Pages and components | Rendering, navigation, accessibility, composition, and interaction feedback. |
| Client helpers | Typed API calls, verified session state, paginated queries, mutation state, and invalidation. |
| API handlers | HTTP method and content-type checks, parsing, session resolution, authorization, service invocation, and response mapping. |
| Application services | Business rules, ownership and role decisions, state transitions, transactions, notification and analytics event creation. |
| Repositories | Focused Prisma queries, explicit selections, relation loading, atomic operations, and pagination. |
| Infrastructure | Database client, email and object storage adapters, configuration, logging, health checks, and external monitoring. |
| Shared contracts | Request schemas, response types, public data representations, error codes, identifiers, and pagination contracts. |

### Proposed organization

```text
pages/
  api/                 REST endpoints and authenticated streams
  ...                  Existing and new user-facing routes
components/
  ui/                  Shared accessible interface primitives
  feed/                Post and composer components
  profile/             Profile and account components
  notifications/       Inbox and unread indicators
  analytics/           Chart and metric components
lib/
  api/                 HTTP handlers, error mapping and validation
  client/              Query helpers, session provider and formatting
  contracts/           Shared request and response schemas
  server/
    auth/              Credentials, sessions, recovery and CSRF
    services/          Feature-specific domain operations
    integrations/      Email and image storage implementations
    config/            Validated server environment
    observability/     Logging and monitoring
  repositories/        Existing repository pattern, evolved in place
  prisma.ts            Server-only database client
prisma/
  schema.prisma
  migrations/          Active PostgreSQL schema history
  legacy/sqlite/       Archived SQLite schema and migrations
  seed/                Deterministic development and benchmark fixtures
styles/                Theme tokens and shared styles
tests/
  unit/
  integration/
  e2e/
  performance/
docs/
  architecture.md
  api/openapi.yaml
  security.md
  deployment.md
  database-migration.md
  recovery.md
  testing.md
  performance.md
  decisions/
```

The exact locations of feature components will evolve as existing files are converted. I will keep the dependency direction explicit. Server modules and the generated Prisma client stay on the server, while shared API contracts remain safe to import from React. Repository interfaces will accept a transaction client where operations must commit together.

## 5. Phase 0 — Establish the baseline and protect project data

### Work

- [ ] Inventory the existing routes, repository functions, component interactions, schema, database records, build scripts, and documentation as the baseline implementation begins.
- [ ] Preserve the original source and credential-bearing SQLite database privately. Use the SQLite consistent backup mechanism, record only aggregate counts and integrity results, and restrict access. Prepare a disposable copy of the database for migration rehearsal. The supplied ten demo accounts will be treated as legacy synthetic records.
- [ ] Resolve the baseline environment using a permitted clean checkout or Linux Node container with access to the locked dependencies. Install from the existing lockfile, apply the original SQLite migration to a fresh test database, generate the client, run the unchanged production build, start the application on an isolated interface, and execute browser/API smoke checks against synthetic fixtures. Record the SWC, Docker, and registry failures from this review and the successful reproduction or reproducible source-level defect.
- [ ] Create a disposable test database and convert the existing manual scenarios into executable regression cases. Protect the supplied database from seed and test reset commands.
- [ ] Capture the core feature and visual baseline at desktop and mobile widths. Record expected behavior, API paths, and known failures.
- [ ] Clean the initial tracking configuration before creating local Git history. Exclude environment secrets, databases and sidecar files, backups, generated clients, dependencies, build output, test artifacts, and editor/OS metadata. Include a safe environment example. Review credential-bearing seed, documentation, and screenshot content before adding it to shareable Git history.
- [ ] Establish small, meaningful commits for each completed work package once the source is safe to track. Repository publishing will require the user's authorized destination.
- [ ] Start a threat model, privacy data inventory, and ASVS 5.0.0 applicability matrix before security implementation. Schedule an independent reviewer and arrange a small group of authorized human usability testers for the first release candidate.

### Supported-stack feasibility check

During M0, build a minimal disposable compatibility harness using the proposed supported Node.js, Next.js/React, TypeScript, Prisma 7, PostgreSQL, password hashing, image-processing, Docker and Playwright versions. Use a separate directory, temporary container services and synthetic fixture data. Keep the existing application and original database outside this experiment. Establish this proof alongside the original locked-version baseline so the current behavior and target-stack viability each have their own recorded result.

| Compatibility check | Required proof and evidence |
| --- | --- |
| Next.js, React, Node.js and TypeScript | Clean lockfile installation, strict type checking, a minimal Pages Router page and typed API handler, successful production build and running production-mode application. |
| PostgreSQL and Prisma | Generated client with the selected driver adapter, real connectivity, an initial migration and incremental migration on a fresh PostgreSQL database, repeatable migration deploy, and a successful API read/write and rollback test. PostgreSQL is used from M1 (D-04), so no SQLite adapter test is needed. |
| Argon2id | Load the selected native implementation inside the target runtime, create a hash with the proposed algorithm/parameters, verify the correct password, reject an incorrect password, and record the implementation/version without exposing credentials. |
| Image processing | Load the selected native image library, decode and safely re-encode a small valid raster, reject a malformed or excessive-pixel test fixture, and verify the generated image can be served by the production-mode API. |
| Docker execution | Build and start the target Linux application image and PostgreSQL service from the selected pinned versions. Exercise the native libraries on the deployment architecture, health readiness and database persistence across an application restart. |
| Automated browser testing | Run a representative Playwright browser against the running production-built harness. Verify that the page renders, invokes the typed database API and displays the processed test image, and save the test result. |

Record the exact versions, lockfile, image identifiers, target platform, configuration, commands, expected and actual results, and any compatibility defects in `docs/verification/stack-feasibility.md`. Retain a minimal reproducible harness or sanitized test procedure as implementation evidence. If a proposed combination fails, isolate the incompatibility, select a compatible maintained and patched version or library, document the decision, and rerun the affected checks and integrated proof. Resolve integration issues before applying the corresponding major upgrades to the application.

Both the original baseline reproduction and the supported-stack proof must have recorded outcomes before advancing M0. The proof succeeds when every required target-stack check passes together in the selected runtime. All proof and implementation work begins only after the project owner authorizes implementation.

### Existing behavior to preserve

These are behaviors implemented in the supplied source. Verify them in the isolated baseline where possible and preserve their intended user-facing functionality through both releases.

| Feature | Required behavior |
| --- | --- |
| Registration and login | The registration form creates an account and redirects to login. Valid email/password sign-in opens the home feed and the account menu supports sign-out. |
| Following feed | Own posts are present. Following another member adds their posts to the following feed, and unfollowing removes them. |
| Cross-account browsing | A second member can discover and open another member's profile and visible posts. |
| Posting | Members can create short text posts, view them on the feed and profile, and delete their own posts. The original composer had no image control (images existed only through direct API calls); V1 adds image posts through the composer, and valid legacy image data is imported by the D-24 rule. |
| Comments | Members can reply to posts. The comment author or the parent post author can delete a comment, matching the existing ownership rule. |
| Likes | Like and unlike update the post count and persist across reloads. Repeated requests preserve the unique relationship. |
| Follows | Follow and unfollow update profile counts, discovery controls, and the following feed. Self-following is rejected. |
| Profile | Members can edit their own username and bio, preview, save, and remove their profile image, and see persisted changes. |
| Sharing | Post detail links, the share action, and cross-account navigation continue to work. |
| Statistics | All eight metrics keep their formulas, tokenizer, stop words and tie-break, computed over eligible members and visible content, the same for every viewer and refreshed every minute (D-12). |

### Known defects to correct

- Existing browser identity and logout behavior use localStorage and caller-supplied IDs. Characterize those flows, then verify server-side denial and revocation after the security fix.
- Password storage and comparison, overbroad serialized user fields, email search, weak validation, upload handling, and unbounded queries are defects documented in Section 2.
- The baseline production build and browser regression were reproduced in isolation (Section 2). M0 reruns the extended harness on a machine that can reach the Prisma 5 engine host.

### New acceptance tests

Email verification, password recovery, MFA, real server session expiry/revocation, permission denials, accountable data export/deactivation/deletion, block/mute, reporting and moderation, object storage, and controlled demo invitations are new V1.0 requirements. Bookmarks, post editing, advanced search/filters, live notifications/preferences and advanced analytics are V2.0 acceptance requirements. Track them independently of existing-behavior regression outcomes.

**Exit criteria:** The source and data are recoverable, the original build is reproduced or a reproducible source defect is documented with a minimal remediation and verified baseline, core feature tests have recorded outcomes, the isolated supported-stack feasibility checks pass with recorded evidence, and development and test environments are isolated. Characterization failures and new acceptance tests have explicit ownership in the next applicable milestone.

## 6. Phase 1 — Security, authentication and regression testing

This is the first implementation priority. The application will remain in a controlled local/test environment through the security work and dependency upgrade.

### 6.0 Threat model and security verification standard

Maintain `docs/security/threat-model.md` with a data-flow diagram, trust boundaries, protected assets, threat scenarios, risk severity, responsible implementation milestone, mitigating control, verification method, and residual risk. Start this work during M0, use it to guide M1, and revisit it when adding new features, changing infrastructure, and preparing each release.

| Trust boundary | Assets and interactions |
| --- | --- |
| Browser ↔ HTTPS ingress/API | Untrusted inputs, session cookies, CSRF tokens, public/member-visible content, personal data, uploads, and rate-limit identity. |
| API ↔ services and database | Verified session identity, permissions, password hashes, MFA secrets, account state, private user fields, relationship data, reports, and transactions. |
| Application ↔ object storage/email provider | Media object keys, scoped credentials, delivery metadata, account verification and recovery links. |
| Application ↔ notification connections and moderation tools | Recipient-scoped events, current visibility state, privileged roles, sensitive reports, and audit records. |
| CI/CD ↔ package registries, container registry and hosting | Source, lockfile, native dependencies, build artifacts, deploy permissions, environment secrets, and image integrity. |
| Operations ↔ logs, exports, backups and restoration | Sensitive data minimization, restricted access, retention schedules, account deletion records, and recovered database/media state. |

Classify data as member-visible, private account data, restricted security/moderation data, or operational metadata. Maintain an inventory of storage locations, allowed recipients, encryption/access controls, and retention. Review the threat model against STRIDE categories and product abuse cases. [OWASP Threat Modeling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html).

| Example threat | Planned control and verification |
| --- | --- |
| Credential stuffing, account takeover or recovery abuse | Argon2id, compromised password screening, MFA, account/IP limits, single-use recovery tokens. Exercise repeated attempts, replay and account enumeration. |
| Forged identity, cross-account access or role escalation | Server session checks, target ownership, field allowlists, staff capabilities, reauthentication. Test each protected endpoint with anonymous and conflicting identities and roles. |
| CSRF, injected content, SQL injection or unsafe redirects | Origin and CSRF controls, escaped rendering, strict schemas, parameterized queries, restrictive URL rules and security headers. Run negative API and browser tests. |
| Malicious uploads, decompression abuse or direct media access | Raster validation and re-encoding, byte/pixel/concurrency limits, private object storage and authorized delivery. Test deceptive images and blocked/deleted resource links. |
| Harassment, unwanted interactions or abuse of reports | Block/mute, reciprocal interaction denial, bounded reports and audited moderation. Exercise blocked accounts through search, feed, post links, media and relationship operations. |
| Sensitive data exposure or deleted data returning after restore | Field-level DTOs, minimal logs, private exports, verified deletion and the privacy journal replayed after restore (D-10). Test cross-user exports, expired downloads and backup restoration after deletion. |
| Notification data crossing account boundaries | Recipient-specific durable records, authenticated streams, current visibility checks, replay/deduplication and closed expired sessions. Exercise reconnects, role changes and block/deletion events. |
| Resource exhaustion or unexpected hosting expense | Per-user and global quotas, bounded queries/decoders, invitation caps, provider budget alerts and emergency feature controls. Test concurrent quota consumption and disabled routes. |
| Compromised package, secret or build/deployment artifact | Locked dependency graph, SBOM, trusted package sources, pinned CI actions/images, least-privilege deploy identity, secret scanning and independent review. Inspect the exact release image and evidence. |

#### OWASP ASVS 5.0.0 verification

Use the published stable **OWASP Application Security Verification Standard 5.0.0** as the versioned verification catalog. Review every Level 1 and Level 2 requirement for each release and include additional relevant higher-level controls identified by the threat model. Level 2 is the proposed assurance target for the member-facing application and its sensitive data. The official requirements catalog and versioned requirement identifiers will be the source of truth. [OWASP ASVS 5.0.0 downloads](https://asvs.owasp.org/downloads/), [ASVS v5.0.0 source](https://github.com/OWASP/ASVS/tree/v5.0.0).

Create `docs/security/asvs-matrix.csv` from the pinned catalog with one row per reviewed requirement. Record the full versioned requirement ID, level, short description, applicability and rationale, affected component/route, implementation milestone, precise test case or manual procedure, expected outcome, actual result, evidence location, release commit, verification date, reviewer, and remediation owner. Use Pending, Pass, Fail, and Not applicable (with a documented reason) statuses. Record a risk-based deviation and its mitigating evidence explicitly when a requirement permits relaxation. An untested or unmet requirement cannot be recorded as Pass.

Representative initial mappings are below. The complete matrix will be derived from the official catalog and maintained through implementation.

| ASVS 5.0.0 ID | Mingrove verification example | Evidence |
| --- | --- | --- |
| v5.0.0-6.2.4, v5.0.0-6.2.9, v5.0.0-6.2.12 | Weak and breached passwords rejected, long passphrases accepted. | Validation and registration/password-change integration results. |
| v5.0.0-6.3.3, v5.0.0-6.4.3, v5.0.0-6.5.1 | Required MFA, recovery preserves second-factor protection, and challenges/recovery codes cannot be replayed. | Two-factor enrollment, sign-in, replay and reset browser/API tests. |
| v5.0.0-7.2.1, v5.0.0-7.2.3, v5.0.0-7.4.1, v5.0.0-7.4.2 | Server validates opaque sessions, tokens use secure randomness, logout and disabled/deleted accounts revoke access. | Session code review, cookie checks, expiry/revocation and lifecycle tests. |
| v5.0.0-8.2.1, v5.0.0-8.2.2, v5.0.0-8.2.3 | Function, object and field access match the permission matrix. | Cross-account/role API test results and DTO disclosure review. |
| v5.0.0-3.5.1 | State-changing requests require verified application-origin defenses. | Forged cross-origin and missing/invalid CSRF token tests. |
| v5.0.0-5.2.2, v5.0.0-5.2.4, v5.0.0-5.2.6 | Validate actual upload content, enforce user storage limits, reject oversized decoded images. 5.2.4 and 5.2.6 are Level 3, beyond the Level 2 target, and are kept as additional controls (D-30). | Malformed/deceptive upload, quota and pixel-boundary tests. |
| v5.0.0-6.1.1, v5.0.0-6.3.1 | Documented and enforced limits on password and second-factor guessing (D-02). | Concurrent wrong-code test, per-account and per-IP limit tests. |
| v5.0.0-6.4.4 | Lost-factor recovery proves identity at the enrollment level: password, emailed token and a 72-hour wait (D-03). | Recovery flow tests with a controlled clock. |
| v5.0.0-6.5.5 | A TOTP code is valid for at most 30 seconds (D-21). | Previous-step and replay rejection tests. |
| v5.0.0-7.3.1, v5.0.0-7.3.2 | Inactivity and absolute session limits set by the documented risk analysis (D-05). | Session expiry tests and the recorded rationale. |
| v5.0.0-14.1.1, v5.0.0-14.1.2, v5.0.0-14.2.4 | Classified assets have documented and enforced protection, access and retention policies. | Data inventory, export/deletion tests, log inspection and retention/restore drills. |
| v5.0.0-2.4.1, v5.0.0-15.1.3 | Anti-automation, expensive-operation and concurrent/global resource controls work. | Load, quota exhaustion and emergency-control tests. |
| v5.0.0-13.3.1, v5.0.0-15.1.2 | Secret lifecycle and dependency inventory are verified for the release. | Secret scans, environment review, package/container SBOM and independent inspection. |

Reference IDs and applicability will be verified against the [pinned ASVS 5.0.0 requirements CSV](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv). The V1.0 and V2.0 review gates require evidence for all applicable controls within the selected verification scope, correction of release-blocking findings, and independent review. Report achieved coverage and any deviations accurately.

ASVS Level 2 is a target until every applicable Level 1 and Level 2 requirement in the declared scope has independently verified evidence of satisfaction. Independently review inapplicability decisions and any relaxation explicitly permitted by the requirement, including its documented rationale and verified mitigating controls. A failed, pending, unverified or merely risk-accepted applicable requirement cannot support a Level 2 compliance claim. Publish the actual verification scope, completed requirements, outstanding findings and evidence. [ASVS 5.0.0 assessment and reporting guidance](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x04-Assessment_and_Certification.md).

### 6.1 Passwords and existing account migration

- [ ] Add an Argon2id credential hash field, an email verification timestamp, and account state to the user model through a reviewed migration.
- [ ] Use Argon2id with per-password random salts and the encoded hash format provided by the password library. Begin at or above 19 MiB memory, two iterations, and one parallel lane, then benchmark a stronger practical configuration against the expected server memory and login load. [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- [ ] Adopt a passphrase-friendly policy with a proposed range of 15–128 characters, screening against the offline breached-password list of D-08 (pinned SecLists data, entries of 15–128 code points; the first 3,000 cover ASVS 6.2.4) and product- and account-specific words, with no third-party call. Accept spaces and Unicode exactly as entered, support password managers and paste, and define a 1,024-byte processing limit. [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [ASVS authentication requirements](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md).
- [ ] Treat the ten supplied demo identities and credentials as legacy synthetic fixtures. Rehearse the import into PostgreSQL from a read-only copy of the SQLite file (D-04, D-24). The importer never reads the old password column: it gives every rehearsal account a fresh random Argon2id hash and preserves the user IDs and social records for migration verification.
- [ ] Build the secured PostgreSQL database without old credential values or plaintext remnants; the original file itself is never modified. Retain the original credential-bearing source database under restricted access for the agreed backup period.
- [ ] Replace the seed implementation with explicit, environment-scoped fixture initialization and fresh generated credentials. Use new synthetic accounts created through the authorized invite/registration flow in the hosted demo. Validate the import with the private rehearsal dataset. The rollout's hosted account dataset starts fresh.
- [ ] Guard destructive resets by environment and database target. Remove hardcoded shared login details from the interface and publishing artifacts. Document any future migration of real account credentials as an independently scoped and authorized recovery/migration procedure.

### 6.2 Server-verified session lifecycle

I will implement one database-backed session lifecycle through a focused server authentication module. It will use maintained password hashing and cookie libraries and Node's established cryptographic random and digest primitives. Existing integer user IDs can remain the foreign keys for the social data.

- [ ] Create a `Session` model that belongs to a user, stores the SHA-256 digest of a high-entropy opaque token, and records creation, last activity, idle expiry, absolute expiry, and revocation. Generate 32 random bytes for each new token. Use the stored digest to look up the session.
- [ ] Issue the raw session token exclusively through a host-only session cookie with `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` and expiration in HTTPS environments. Use a `__Host-` cookie name in production and an explicit local-development configuration for localhost HTTP.
- [ ] Set member session limits of 7 days of inactivity and 30 days absolute lifetime, and 30 minutes idle and 8 hours absolute for privileged sessions, with reauthentication within 5 minutes for sensitive actions (D-05). The risk analysis required by ASVS 7.3.1 and 7.3.2 is recorded in D-05: low-value social data, mandatory MFA at every sign-in, server-side revocable sessions visible to the member, and short privileged sessions. Refresh idle expiry within the absolute deadline using bounded database updates. Propose a maximum of five concurrent member sessions and two privileged sessions. Revoke the oldest session when the cap is reached, with clear user feedback. Measure and document session policy and rationale against the ASVS session requirements.
- [ ] On every protected API request, resolve the session, verify expiry and revocation, and load the member's current verification, account status, and role. Share this check through a single server-side authorization entry point.
- [ ] Rotate the session on successful authentication and privilege-sensitive changes. Revoke the appropriate sessions on logout, logout-all, password reset, account suspension, and role changes. Clear expired or revoked cookies and clean expired database records.
- [ ] Replace `lib/client/session.js` with a verified session provider backed by `GET /api/auth/me`. Remove the legacy localStorage identity key. Update all pages and components to use the verified member for rendering and submit only target resource IDs and editable content.
- [ ] Protect member-only pages during server-side rendering with a shared `getServerSideProps` authorization helper. Preserve safe local return paths through login, handle expired sessions uniformly, and clear personal client caches on logout or account change.
- [ ] Provide account settings for ending the current session, reviewing active sessions, and ending other sessions. Show only privacy-appropriate device information.
- [ ] Provide an explicitly authorized, audited administrator operation to revoke sessions for a selected account or all accounts during a security incident.

The session and data-access design follows the Pages Router authentication guidance and OWASP session management practices. Secure authorization checks belong in the API and service path for each resource operation. [Next.js Pages Router authentication](https://nextjs.org/docs/pages/guides/authentication), [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

### 6.3 Email verification and recovery

- [ ] Add registration, email verification, resend, forgot-password, reset-password, and password-change flows with dedicated UI screens and transactional email templates.
- [ ] Add a purpose-bound verification/recovery token record. Generate independent high-entropy tokens, store digests, set expiration, and consume tokens exactly once in a database transaction. Initial expiry targets are 24 hours for verification and 30 minutes for password reset.
- [ ] Use a configured application origin when generating links. Present a confirmation page followed by a token-consuming POST request so that automated email link previews cannot redeem a token. Keep tokens out of request logs, referrers, analytics, and browser history after the link is processed.
- [ ] Require verified email and completion of the configured MFA enrollment/challenge for member features. Provide verification, MFA enrollment and recovery paths for restricted accounts. Use neutral responses for email-based registration/recovery requests and failed sign-ins to reduce account enumeration, including equivalent status and timing behavior.
- [ ] Complete password reset and invalidation of previous sessions atomically. Ask the member to sign in again with the updated password. Add reauthentication and verification to sensitive account changes.
- [ ] Provide retry and resend behavior for delivery failures. Use a local mail capture service for integration and browser tests and a real transactional provider for the authorized hosted environment. [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

#### MFA and recovery

- [ ] Implement MFA in the shared authentication lifecycle with a maintained TOTP implementation, encryption of enrollment secrets using securely managed key material, one-time high-entropy recovery codes stored as digests, fresh enrollment confirmation, and atomic prevention of repeated use of a TOTP or recovery code. Enforce MFA for hosted member and staff access as the Level 2 target requires. Staff account provisioning has the same protection from its first privileged use.
- [ ] Use a short-lived, restricted authentication challenge before issuing a full member session. Allow at most five wrong codes per challenge and ten second-factor failures per account per 15 minutes (D-02). Accept only the current 30-second TOTP step (D-21). Require appropriate reauthentication and recovery evidence before replacing or disabling a factor. Password reset preserves enrolled MFA and revokes previous sessions.
- [ ] Provide self-service lost-factor recovery for a member who has neither the authenticator nor recovery codes: the password, an emailed one-time token, and a 72-hour waiting period that any normal sign-in or password change cancels; completion removes the factor and the next sign-in enrolls a new one (D-03).
- [ ] Email change is not offered in V1 (D-18); a member who needs another address exports the data, deletes the account and registers again.
- [ ] Test setup, first login, repeated login, replay, recovery code use, lost-factor recovery, password reset, and privilege changes. Document the member/staff enrollment and recovery experience. If the project owner later chooses a different member MFA policy, assess it against requirement v5.0.0-6.3.3 and record the required rationale, controls, and resulting verification status. [ASVS 5.0.0 authentication requirements](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md).

### 6.4 Complete authorization policy

Define a verified member as an authenticated, email-verified account in an active state with the required MFA completed. Start with a member role. Establish the central role policy during M1 and deliver basic privileged workflows in V1.0's Phase 4 slices.

| Operation | Authorized actor | Target and checks |
| --- | --- | --- |
| Register, sign in, request recovery, verify email | Visitor | Valid schema, origin protections, throttling, token checks where applicable, and valid invitation for hosted demo registration. |
| Read/update own account settings | Authenticated account as appropriate to its verification state | Own account only. Sensitive changes require fresh authentication. |
| Export, deactivate or request deletion of an account | Verified member with fresh authentication | Own account only, job/download ownership checks, lifecycle state transitions. |
| Cancel pending deletion or reactivate after voluntary deactivation | Account owner through restricted recovery/reauthentication flow | Proof of password and required second factor, eligibility and time window. |
| Read feed, discover users, read profile and visible posts/comments | Verified member | Server-derived viewer identity, content visibility, and resource existence. |
| Create post or comment | Verified member | Authenticated member is the author. Referenced post must be visible and available. |
| Edit/delete post | Verified member | Post owner. Staff moderation uses an audited moderation operation. |
| Delete comment | Verified member | Comment author or parent post author. Staff moderation uses an audited operation. |
| Like/unlike and follow/unfollow | Verified member | Session member owns the relationship. Validate the target, reject self-follow, and enforce unique pairs. |
| Block/unblock or mute/unmute | Verified member | Own safety relationships, target checks and unique non-self pairs. Apply the visibility and interaction policy. |
| Edit profile/avatar | Verified member | Session member owns the profile and attachment. |
| Save/list/remove bookmarks | Verified member | Bookmarks belong exclusively to the acting member. |
| Read/mark notifications | Verified member | Notification recipient only. |
| Update notification preferences | Verified member | Own preferences and permitted product notification categories. |
| Read community statistics | Verified member | Community-level aggregates with documented safe visibility scope. |
| Read personal analytics | Verified member | Own analytics and permitted aggregate metrics. |
| Submit content report | Verified member | Reportable visible target, valid reason, and anti-spam rules. |
| Review reports, hide/restore content, restrict accounts | Moderator or administrator | Explicit scoped capabilities, target restrictions, and audit trail. |
| Change roles, administer elevated accounts, review privileged audit data | Administrator | Fresh authentication, elevated-role protection, and administrative audit trail. |
| Issue/revoke demo invites, administer emergency controls, revoke active sessions | Administrator with fresh authentication | Explicit deployment scope and audit entry. |
| Health probe | Infrastructure/anonymous as appropriate | Minimal health response and limited request rate. |

- [ ] Update every existing API file in `pages/api/`. `requesterId`, mutation `authorId`, `userId`, `followerId`, and `viewerId` are removed from client identity contracts and rejected as unexpected fields.
- [ ] Preserve target identifiers such as a post ID, a profile ID, the followed user's ID, and an author filter on a list of visible posts.
- [ ] Move authorization and business rules into shared server services. Use ownership predicates and transactions so concurrent modification or deletion cannot bypass a permission decision.
- [ ] Define the authoritative transaction order for conflicting authorization and state changes. Recheck session, account, role, visibility and quota state within the protected operation before its final commit or external publication. Implement and verify the dedicated concurrent security matrix in Section 11 against the final PostgreSQL runtime.
- [ ] Enforce the same security policy at related reads, writes, list endpoints, attachment access, and eventually notification delivery. Hiding UI controls provides interaction guidance while server checks enforce permissions.
- [ ] Introduce allowlisted public user, post, and comment representations through Prisma `select` clauses and serializers. Return username, display name, bio, image reference, permitted counts, and public content fields as needed. Keep email, credential hashes, session data, verification tokens, and operational account fields within authorized server and own-account scopes.
- [ ] Apply central visibility and interaction rules to account lifecycle state, moderation decisions, and block/mute relationships. Use the same rule for lists, detail routes, social mutations, media delivery, later notifications, and eligible member analytics.
- [ ] Remove email from discoverable search fields. Adapt `pages/users.js` and all labels to search public profile information.

### 6.5 Input validation, upload protection and common web threats

- [ ] Define strict request schemas for every path, query, and body. Validate identifiers as bounded positive integers and reject arrays, incorrect types, unknown fields, malformed JSON, and oversized requests.
- [ ] Keep the current post, comment, and bio limits of 280, 220, and 200 characters respectively through the security upgrade. Share length and whitespace rules between server and client. Propose a canonical case-insensitive handle policy of 3–30 characters with a unique normalized value. Check existing records and resolve any legacy incompatibilities without silent identity changes.
- [ ] Validate email normalization, bounded lengths, upload purpose and ownership, feed filters, sort options, and page sizes. Enforce important invariants in database constraints as well as services.
- [ ] During the initial security phase, strictly validate any legacy image data URLs accepted by the avatar or post API. Set decoded byte and pixel-count limits, verify actual image format, decode and re-encode raster images, and strip metadata. Reject unsupported formats, corrupt files, arbitrary remote URLs, oversized data, and deceptive file types.
- [ ] Use a 2 MiB avatar upload limit consistent with the current interface and a proposed 5 MiB post-image limit for the final multipart upload path. Align parser and proxy limits with transport encoding and test boundary behavior.
- [ ] Apply CSRF protection to every state-changing route, including login and logout. Verify trusted origins, use a session-bound CSRF token for authenticated mutations, and require the correct content type or validated upload flow. Provide the CSRF value through the verified session endpoint, retain it in client memory, and validate it in a custom request header. Use same-origin requests and protected cookies. [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- [ ] Apply a Content Security Policy appropriate to Next.js, frame restrictions, content-type sniffing protection, referrer policy, HTTPS security headers, and a restrictive permissions policy. Validate the policy against the production build and image/email flows.
- [ ] Render user content as escaped text, validate allowed URL schemes where links are introduced, and use parameterized Prisma/SQL operations. Restrict redirects to safe application paths.
- [ ] Protect sensitive and personalized responses from shared caching with appropriate cache headers. Redact credentials, tokens, cookies, email links, and private data from logs and error monitoring.
- [ ] Test upload controls with valid, mislabeled, malformed, oversized, and resource-intensive files. [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

### 6.6 Abuse protection

Use atomic, database-backed rate-limit counters initially so enforcement is shared across application instances. Apply a lightweight ingress limit and application-level limits based on trusted client IP and account/member identity.

| Operation | Proposed initial limit |
| --- | --- |
| Failed sign-ins | Five per account and 30 per client IP per 15 minutes, with a one-second delay after the third failure. Second-factor failures: five per challenge and ten per account per 15 minutes (D-02). The complete table with every scope key is in the detailed design, section 6.7. |
| Registration, reset and resend | Five requests per identity per hour, with IP protection and neutral responses. |
| Post/comment creation | 20 posts and 60 comments per member per hour, configurable. |
| Like/follow/bookmark interactions | 120 requests per member per minute, with duplicate-safe operations. |
| Image uploads | 10 per member per 10 minutes and a bounded decoding concurrency limit. |
| Search and other reads | Bounded page size and separate per-member/IP limits, tuned during performance tests. |

These are launch defaults for a controlled demonstration. Validate the limits against normal usage and repeated abusive requests, return `429` with retry information, expire old counters, and verify the trusted proxy rule: the client IP comes from `X-Forwarded-For` only when the peer is in `TRUSTED_PROXY_CIDRS` (D-07). Use backoff and recovery paths to reduce account lockout abuse. Keep the password hashing workload bounded under concurrent failed logins.

### 6.7 Dependencies and security verification

- [ ] Patch Next.js and React against official security releases. Upgrade the Node.js runtime and migrate Prisma CLI and Client together to the selected maintained version, on PostgreSQL from M1 (D-04). Fetch the Prisma engines during the image build and cache them in CI (D-09). Introduce any minimal TypeScript/generator configuration required for the supported Prisma release at this point.
- [ ] Review version-specific upgrade instructions, application API changes, native dependencies, and transitive dependency advisories. Run a clean install, dependency audit, and production-mode test suite after each dependency work package.
- [ ] Configure automated secret scanning and dependency checks. Track and resolve applicable security findings, establish an update cadence, and document the resulting versions.
- [ ] Define risk-based dependency remediation time frames. Propose immediate review of applicable critical issues, rapid remediation or disabling affected functions for exposed critical issues, seven days for high-risk issues, 30 days for medium-risk issues and a documented routine update cadence. Resolve applicable release-blocking findings before release.
- [ ] Maintain the ASVS matrix and threat model from the first security changes. Review all applicable controls, implement required tests, and record repeatable evidence. Review the authentication and recovery design and its dependencies before exposing member access.
- [ ] Add automated tests for every authorization row above, including direct requests with forged actor IDs, anonymous credentials, expired and revoked sessions, cross-account operations, duplicate data, and concurrent writes.
- [ ] Verify that server-side authentication and validated permissions work through the browser forms and every protected endpoint.

**Exit criteria:** The secured working database uses fresh Argon2id credentials, browser identities are derived from valid server sessions, login/logout/reset/verification/MFA work, every protected route enforces authentication and ownership, sensitive fields are excluded from member-visible responses, uploads and repeated login attempts are tested, supported security-patched dependencies are installed, applicable M1 security controls have traceable evidence, and all Phase 0 regressions pass.

## 7. Phase 2 — TypeScript, service layer, PostgreSQL and media storage

### 7.1 Incremental TypeScript migration

- [ ] Add a strict TypeScript configuration compatible with the upgraded framework. Allow existing JavaScript during transition, enable linting, and introduce consistent imports and aliases.
- [ ] Convert the server-side foundation first. Start with Prisma configuration, API contracts, auth, validation, serializers, and repositories.
- [ ] Introduce focused services for users/auth, posts, comments, social relationships, and statistics. Move business logic currently split between API handlers and repositories into the appropriate service.
- [ ] Convert API handlers to typed request/response handling, then convert the client request helper, session state, components, and pages feature by feature.
- [ ] Define explicit public response types and service input types. Use generated Prisma types for database queries and runtime schemas for untrusted input.
- [ ] Add ESLint and a consistent formatting policy. Remove temporary JavaScript allowances when migration is complete. Fix substantive type and lint errors at the source.

### 7.2 Standardized REST API

Keep the established route paths where practical. Update the in-repository client alongside any intentional contract change. The contract is [design/api/openapi.yaml](design/api/openapi.yaml): 82 operations (69 V1, 13 V2) with access, CSRF, idempotency, rate-limit, error-code and feature metadata.

Define a shared cursor contract in this phase and use it whenever a collection endpoint is converted or introduced. Default to 20 items and cap ordinary collection responses at 50. Validate the cursor against the requested filter and sort, apply stable ordering with a unique tie-breaker, and return a continuation value and completion state. Every affected screen must support further pages. Phase 5 will evaluate and optimize the implemented contracts under realistic workloads.

```json
{
  "data": {
    "items": []
  },
  "meta": {
    "requestId": "request-id",
    "nextCursor": null
  }
}
```

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Check the highlighted fields.",
    "fields": {
      "content": "A post requires text."
    }
  },
  "meta": {
    "requestId": "request-id"
  }
}
```

| HTTP status | Behavior |
| --- | --- |
| 200 / 201 | Successful read, mutation, or resource creation with a typed response. |
| 400 | Invalid request shape, query, target ID, or field validation. |
| 401 | Missing, invalid, expired, or revoked authentication. |
| 403 | Verified identity lacks the required permission, action requires verification, or CSRF protection fails. |
| 404 | Target does not exist or its visibility policy excludes the caller. |
| 405 | Unsupported method with an `Allow` header. |
| 409 | Unique or state conflict, including a stale edit version. |
| 413 / 415 | Upload/request exceeds limits or uses an unsupported type. |
| 429 | Rate limit exceeded, with retry timing. |
| 500 / 503 | Sanitized unexpected-error or temporary-service-unavailability response. |

The HTTP layer will map known Prisma and domain failures consistently, attach request IDs, and log unexpected failures internally. Media delivery, streaming responses, and infrastructure health checks will use their appropriate content types.

### 7.3 Planned endpoint inventory

| Endpoint | Method(s) | Purpose | Release |
| --- | --- | --- | --- |
| `/api/auth/register` | POST | Create an account and initiate verification, consuming a valid invite when required. The existing `POST /api/users` path can delegate to the same service during transition. | V1.0 |
| `/api/auth/login`, `/api/auth/mfa/challenge` | POST | Verify credentials and required second factor, then issue a session cookie. | V1.0 |
| `/api/auth/mfa/enroll`, `/api/auth/mfa/confirm`, `/api/auth/mfa/recovery` | POST | Restricted or freshly authenticated MFA enrollment, confirmation and recovery operations. | V1.0 |
| `/api/auth/mfa/lost`, `/api/auth/recover-factor` | POST | Start and complete lost-factor recovery (D-03). | V1.0 |
| `/api/auth/me` | GET | Return the current account's permitted details and session state. | V1.0 |
| `/api/auth/logout`, `/api/auth/logout-all` | POST | Revoke session(s) and clear the current cookie. | V1.0 |
| `/api/auth/verify-email`, `/api/auth/resend-verification` | POST | Confirm email ownership and request another verification link. | V1.0 |
| `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/change-password` | POST | Secure account recovery and password change. | V1.0 |
| `/api/auth/sessions`, `/api/auth/sessions/[id]` | GET, DELETE respectively | Review or revoke one's own sessions. | V1.0 |
| `/api/account/deactivate`, `/api/account/reactivate` | POST | Voluntary account deactivation and verified reactivation. | V1.0 |
| `/api/account/deletion`, `/api/account/deletion/cancel` | POST | Request deletion or cancel within the grace period through an authenticated recovery flow. | V1.0 |
| `/api/account/exports`, `/api/account/exports/[id]`, `/api/account/exports/[id]/download` | POST, GET, GET respectively | Request a private export, check its status, and retrieve the completed export through authorized access. | V1.0 |
| `/api/users` | GET | Paginated discovery and public profile search. | V1.0 |
| `/api/users/[id]` | GET, PUT | View a profile or update one's own profile with an allowlisted body. | V1.0 |
| `/api/users/[id]/followers`, `/api/users/[id]/following` | GET | Paginated relationship lists. | V1.0 |
| `/api/posts` | GET, POST | Paginated following feed/profile posts and post creation. Additional feed filters in V2.0. | V1.0 + V2.0 |
| `/api/posts/[id]` | GET, DELETE, PATCH | Post details and author deletion in V1.0, author editing in V2.0. | V1.0 + V2.0 |
| `/api/posts/[id]/comments` | GET | Paginated conversation comments. | V1.0 |
| `/api/comments`, `/api/comments/[id]` | POST, DELETE respectively | Create a comment or delete an authorized comment. | V1.0 |
| `/api/likes`, `/api/follows` | POST, DELETE | Idempotent relationship creation/removal by the current member. | V1.0 |
| `/api/blocks`, `/api/mutes` | GET, POST, DELETE | Review and manage the current member's safety relationships. | V1.0 |
| `/api/uploads`, `/api/media/[id]` | POST, GET respectively | Validated image upload and authorized media delivery. | V1.0 |
| `/api/search` | GET | Search visible profile fields and post text, with result types and cursors. | V2.0 |
| `/api/bookmarks` | GET, POST, DELETE | Private saved posts for the current member. | V2.0 |
| `/api/notifications` | GET | Paginated inbox and unread count. | V2.0 |
| `/api/notifications/[id]/read`, `/api/notifications/read-all` | PATCH, POST respectively | Mark owned notifications as read. | V2.0 |
| `/api/notifications/stream` | GET | Authenticated Server-Sent Events stream. | V2.0 |
| `/api/account/notification-preferences` | GET, PATCH | Review and change own product notification preferences. | V2.0 |
| `/api/stats` | GET | Community aggregates. | V1.0 |
| `/api/analytics/me`, `/api/admin/analytics` | GET | Personal analytics and authorized operational/advanced analytics. | V2.0 |
| `/api/reports` | POST | Submit a permitted report, including unwanted interactions. | V1.0 |
| `/api/admin/reports`, `/api/admin/reports/[id]` | GET, PATCH respectively | Privileged report review and resolution. | V1.0, expanded V2.0 |
| `/api/admin/users` | GET | Audited staff account search by handle or display name (D-15). | V1.0 |
| `/api/admin/users/[id]`, `/api/admin/moderation/actions` | GET and PATCH, POST respectively | Authorized account and content moderation or role management. | V1.0, expanded V2.0 |
| `/api/admin/audit` | GET | Privileged paginated audit records. | V1.0 |
| `/api/admin/invites`, `/api/admin/invites/[id]` | POST, DELETE respectively | Issue or revoke controlled demo invitations. | V1.0 |
| `/api/admin/controls`, `/api/admin/sessions/revoke` | PATCH, POST respectively | Audited emergency feature controls and session revocation. | V1.0 |
| `/api/health/live`, `/api/health/ready` | GET | Infrastructure health and readiness. | V1.0 |

Every protected endpoint will have a declared access policy, validated schemas, integration tests, and the expected error contract before it is exposed.

### 7.4 Data model evolution

Preserve the IDs, timestamps, content, relationships, existing uniqueness constraints, and intended cascade behavior of the five current application models. Apply intentional schema extensions through migrations.

| Model | Planned additions and responsibilities |
| --- | --- |
| `User` | Argon2id hash, normalized handle/email, display name, verification timestamp, distinct account lifecycle and moderation status, role, avatar relation, and timestamps. |
| `Post` | Existing author/content, media relation, optional alt text, visibility/moderation state. Add edit timestamp/version in V2.0. |
| `Comment` | Existing post/author/content with moderation state and appropriate timestamps. |
| `Like` | Unique user/post pair and event creation time. |
| `Follow` | Unique follower/following pair, self-follow constraint, and creation time. |
| `Session` | User relation, a unique digest of the session token, and its creation, expiry and revocation times. |
| `AccountToken` | User, token digest, purpose, expiry, and consumption timestamp for recovery and verification. |
| `MfaEnrollment`, `RecoveryCode` | Protected TOTP enrollment secret, last accepted time step and single-use hashed recovery codes. |
| `DemoInvite` | Unique invite digest, issuer, expiry, consumption and optional intended recipient restriction for controlled demo registration. |
| `RateLimit` | Atomic bounded counters with expiry for authentication and abuse protection. |
| `MediaAsset` | Owner, storage key, purpose, format, size, dimensions, processing/status metadata, attachment references, and timestamps. |
| `Block`, `Mute` | Independently unique acting-member/target-member pairs, non-self constraint, and timestamps. |
| `AccountExport` | Owner, job status, protected temporary artifact reference, expiry and job timestamps. |
| `AccountDeletion` | Owner/deletion-request state, grace period and processing status. |
| `PrivacyJournal`, `JournalSegment` | Final-state entries for privacy-relevant changes, written in the same transaction and shipped to write-once storage for replay after a restore (D-10, D-11). |
| `StatisticsSnapshot` | The eight community statistics, refreshed every minute by the worker (D-12). |
| `OperationalQuota`, emergency control configuration | Atomic environment-level consumption counters/reservations and auditable enable/disable settings. |
| `Bookmark` (V2.0) | Unique member/post pair and saved timestamp. |
| `Notification`, product notification preferences (V2.0) | Recipient, actor, event type, target reference, deduplication key, creation/read state, and per-member event preferences. |
| `Report` | Reporter, one validated target, reason, review state, reviewer and timestamps. |
| `ModerationAction` | Staff actor, target, action, reason, and immutable audit timestamp. |
| `ActivityEvent` (V2.0) | Minimal typed event, occurrence time, actor and relevant resource reference for trustworthy analytics. |

An architecture document will include the final entity relationship diagram, foreign-key and deletion policies, indexes, and descriptions. Notification, media, moderation, and analytics references will have explicit cleanup or retention behavior when parent records are deleted. Introduce V2.0 models in their feature migrations after the V1.0 baseline.

### 7.5 Migrate from SQLite to PostgreSQL

Prisma migration SQL is database-specific. Starting a PostgreSQL migration history creates a schema, and transferring existing data requires a separate, verified import. The current SQLite migration and schema will be archived with the source history. [Prisma Migrate provider limitations](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/limitations-and-known-issues).

1. Preserve the original credential-bearing database privately. Development, including the authentication work, uses PostgreSQL from M1 (D-04); the original SQLite file is only read, through a read-only copy, by the import rehearsal. Record source counts, foreign-key integrity, normalization conflicts and any legacy media.
2. Create a dedicated PostgreSQL database for rehearsal and a version-pinned Prisma configuration. Generate and review a new PostgreSQL baseline migration from the secured schema.
3. Write a repeatable migration/import script with preflight checks and a dry-run/verification mode. Demonstrate preservation of original primary keys, UTC timestamps, content and valid relationships using the private rehearsal dataset. Import users, posts, comments, likes, follows, and eligible records in dependency order.
4. Import only the fresh hashed rehearsal credentials and compatible account state, with fresh MFA fixtures where required. Invalidate earlier sessions and outstanding recovery tokens for the rehearsal cutover. Review normalization conflicts or unsupported legacy records explicitly.
5. Convert valid legacy media (PNG, JPEG or WebP data URLs within the original limits) into object storage and record the corresponding references; drop and report anything else, such as external URLs (D-24). Track failures and resume safely.
6. Reset PostgreSQL ID sequences after importing existing integer IDs. Compare counts, key sets, relationship pairs, sampled field values and timestamps, and application-level behavior between source and target. Verify foreign keys and uniqueness.
7. Test the importer on an empty database, a realistic modified copy, and an interrupted/retried import. Use transactions or deterministic resumable batches with a completion manifest.
8. Rehearse the cutover privately with writes paused, a fresh protected backup, reviewed migration output, and a validated target. Switch the rehearsal application's connection after verification and run the smoke suite. Retain the protected source backup and record the migration result.
9. Apply the verified PostgreSQL migrations to a clean database for the hosted V1.0 demo. Initialize fresh synthetic accounts through the invitation and verification flow and use original product demo content. The existing local dataset serves as migration evidence in isolation.
10. Use PostgreSQL for ongoing development and integration tests. Configure distinct application and migration database credentials, explicit connection pool limits, TLS for hosted connections, and versioned Prisma migrations.

**Rollback design:** Before the new database accepts writes, revert to the previous secured application/database pair if verification fails. After a successful cutover has accepted new writes, preserve those records through a forward fix or a verified recovery procedure that accounts for the new transactions. Document the data-loss implications of any restoration.

### 7.6 Object storage and uploads

- [ ] Replace inline `avatarData` and `imageData` payloads with media references and image URLs produced by the application. Keep binaries in private object storage.
- [ ] Implement an authenticated upload endpoint with size limits before buffering, file signature and decode validation, permitted JPEG/PNG/WebP raster formats, pixel-count limits, safe re-encoding, metadata stripping, and randomized server-generated object keys.
- [ ] Produce bounded avatar and post-image variants and record dimensions for stable layout. Require or prompt for image descriptions appropriate to the content.
- [ ] Associate staged assets with the uploading member and intended purpose. Attach a validated asset to a post or profile in a database transaction. Reject attempts to attach another member's asset.
- [ ] Handle storage failure, DB failure after upload, retries, replacement and deletion. Record staged/attached states and reconcile orphaned objects through a repeatable cleanup process. Remove replaced content only after the new database association is committed.
- [ ] Serve media through an authorized media endpoint that checks the asset and attached resource's current visibility and moderation rules. Permit owners to preview their validated staged uploads. Cache privately for at most five minutes with an ETag and revalidate after authorization (D-16); the privacy notice states that an already cached image can show for up to five minutes after a block or deletion. Verify that hidden or removed content cannot be fetched through stale application references.
- [ ] Provide a reproducible S3-compatible development/test service and a managed S3-compatible storage bucket for the hosted application. Use least-privilege credentials, encryption, and retention/versioning appropriate to the deployment.

**Exit criteria:** Strict type checking and linting pass, services and repositories have clear responsibilities, the standardized core API passes regression tests, cursor contracts are implemented for converted collections, PostgreSQL migrations and the private synthetic-data import rehearsal are verified, object storage handles images across restarts, and all security tests continue to pass.

## 8. Phase 3 — Original product identity and premium user experience

### 8.1 Design direction

**Mingrove** will use a calm, contemporary community identity. The interface will emphasize readable conversations, clear member information, stable navigation, and deliberate use of space. Develop a custom wordmark and small abstract mark, a recognizable set of colors, and consistent typography and interaction patterns.

The starting colours below are the plan's first proposal. The interface uses the "Tidewater" tokens instead (MINGROVE section 7, decision I-15); the values are kept here as history.

| Design element | Proposed direction |
| --- | --- |
| Light theme | Warm neutral background, white/off-white surfaces, ink-colored text, deep evergreen primary actions, and a restrained warm accent. Starting colors include `#F6F7F2`, `#172820`, and `#245B4C`. |
| Dark theme | Deep green-charcoal background, slightly lighter surfaces, off-white text, and desaturated mint accents. Starting colors include `#101A17`, `#192822`, and `#90D6BB`. |
| Typography | A distinctive but readable heading face such as Bricolage Grotesque with Geist or Instrument Sans for interface and body text. Self-host properly licensed fonts and use a consistent type scale. |
| Components | A coherent set of buttons, links, navigation items, post cards, forms, menus, dialogs, avatars, alerts, skeletons, filters, pagination controls, badges, and chart elements. |
| Layout | Readable content measures, strong spacing hierarchy, a compact global header and navigation, and contextual panels containing live, relevant content. |
| Interaction | Clear hover, focus, pending, selected, disabled, success and error states. Subtle transitions with reduced-motion support. |
| Content | Original synthetic demo profiles, conversations, and licensed or generated imagery suitable for publication. Initial avatars remain available as a fallback. |

Visual tokens and final component examples will be documented with measured contrast and device screenshots. The goal is a product identity that feels complete across the social and administrative experiences.

### 8.2 Navigation and responsive layout

- **Desktop:** Use a purposeful navigation rail and global search, readable feed cards, and a compact context area for discovery or account activity. Give analytics and moderation screens wider working space.
- **Tablet:** Use collapsible labeled navigation and a flexible primary column. Move contextual content to an accessible secondary panel or inline section.
- **Mobile:** Use full-width content, a compact header, accessible bottom navigation for primary destinations, a prominent compose action, and reachable settings. Add bookmarks and notification navigation when those V2.0 features are available. Account for safe areas, virtual keyboards, focus, and scrolling.
- Support system-based, light, and dark theme selection with a persisted preference and consistent initial rendering. Use semantic color tokens across components.
- Verify at approximately 320, 390, 768, 1024, and 1440 pixels and at 200% zoom. Handle long names, unbroken content, image proportions, unusual text lengths, and narrow dialogs.

### 8.3 Screen-by-screen implementation

Phase 3 establishes the design system and upgrades existing screens. Build each new member or staff interface within its feature's vertical slice in Phase 4, including accessibility and executable tests. Expose navigation destinations as their user journeys become available.

| Screen | Upgraded experience |
| --- | --- |
| Authentication and onboarding | Original branding, clear validation, password visibility controls, password-manager support, verification/resend flows, MFA enrollment/challenge and recovery, password reset, accessible status and recovery states, and a concise onboarding path to profile setup and discovery. |
| Home feed | Following timeline, meaningful composer, media preview, character count, preserved draft during recoverable failures, bounded suggestions, load-more controls, refresh state, and clear empty-feed guidance. Add advanced filters in V2.0. |
| Post cards | Consistent typography, author links, timestamps, media with accessible descriptions, like/comment/share/report controls, authenticated ownership-aware actions, and optimistic updates with reconciliation when appropriate. Add bookmarking and post editing in V2.0. |
| Conversation detail | Stable post header, readable reply list, paginated comments, labeled reply composer, error/retry state, deletion confirmation, and navigation back to the originating view. |
| Discover | Paginated people search, debounced input, canceled stale requests, relevant results, filter state in the URL, follow controls, and useful empty/results states. Add unified people/posts search in V2.0. |
| Profile | Distinct profile header, avatar, display name, handle, bio, relationship counts and paginated lists, member's posts, and clear follow/edit/block/mute/report actions. Move editing into a focused form/dialog with image preview, progress, errors and cancellation. |
| Notifications (V2.0) | Unread badge, accessible inbox, reaction types, read/unread filtering, mark-all-read, live updates, and navigation to available posts or profiles. |
| Bookmarks (V2.0) | Private saved-post library with pagination, remove controls, and empty-state guidance. |
| Settings and account | Appearance, profile and security settings, verification and MFA status, password management, active sessions, safety lists, data export, deactivation, deletion and clear retention information. Add product notification preferences with V2.0 notifications. |
| Analytics | Accessible cards for the eight current metrics, clear definitions and a labeled demo dataset in V1.0. Add time ranges, engagement/activity charts, tabular alternatives and personal insights in V2.0. |
| Moderation and administration | Role-aware navigation, basic report queue, content review, scoped moderation actions, user status, audit history and emergency controls. Add expanded review/filter and analytics capabilities in V2.0. |
| Error and loading routes | Branded 404/500 pages, distinct loading/empty/missing/error states, retry paths, stable loading skeletons, and contextual network/session recovery. |

### 8.4 Accessibility and interaction quality

- [ ] Replace generic glyph controls with a consistent icon set and descriptive accessible names. Provide semantic headings, landmarks, visible focus, correct link/button semantics, and meaningful pressed/expanded states.
- [ ] Upgrade `ConfirmModal` and account menus with keyboard navigation, focus containment and restoration, Escape handling, unique dialog labels, deliberate initial focus, and accessible confirmation text.
- [ ] Provide explicit labels, associated hints, field errors, accessible form submission, loading announcements, and feedback that remains understandable without color.
- [ ] Target WCAG 2.2 AA, including normal-text contrast of at least 4.5:1 and large-text contrast of at least 3:1, visible keyboard focus, reflow and appropriate control sizing. Aim for comfortable 44-pixel touch targets on primary mobile controls. [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- [ ] Prevent duplicate submits, use consistent pending indicators, handle rejected optimistic updates, distinguish a genuine 404 from a network/server error, and preserve form content on recoverable failures.
- [ ] Remove demonstration instructions from the login page, sidebar panels, composer, profile tips, statistics, and synthetic posts. Replace them with concise product copy, real functionality, and a clearly labeled demo environment where appropriate.
- [ ] Refresh the application title, metadata, favicon, share preview information, and all public-facing documentation screenshots.

**Exit criteria:** The original identity is consistent across all implemented screens, the existing social journeys are fully usable on mobile/tablet/desktop, light and dark themes are verified, important accessibility checks pass, and clear interaction states cover successful and failed operations.

## 9. Phase 4 — Meaningful product functionality

V1.0 prioritizes the account lifecycle, member safety and essential moderation slices below. Preserve and polish the existing product throughout. Deliver the advanced features in the V2.0 track after V1.0 has passed its independent release review.

### 9.1 Account lifecycle, privacy and data retention

**V1.0 scope.** Provide members with clear privacy settings and control over their own account and data.

- [ ] Implement voluntary account deactivation with fresh authentication. Immediately revoke active sessions and make the account's profile, authored content, media and member-facing relationships unavailable. Preserve the records privately during the bounded reactivation period. Keep moderation suspension and voluntary account lifecycle states distinct.
- [ ] Provide reactivation through a restricted owner recovery/sign-in flow that verifies credentials and the required second factor. Reapply the current moderation and account eligibility policy before issuing a new full session.
- [ ] Implement account deletion with a clear explanation of its effects, fresh authentication, a confirmation step, and a proposed 14-day cancellation period. Mark the account as pending deletion, revoke its sessions and hide its profile/content immediately. Permit cancellation only through the verified owner recovery flow before the deadline.
- [ ] Purge after the grace period using an idempotent worker job that runs the ordered purge steps of D-13. Delete the account's credential material, tokens, personal profile, authored posts/comments, likes, follows, safety relationships, bookmarks and eligible notification records. Remove personal activity identifiers and apply explicit referential cleanup rules. Retain only the minimum appropriately protected and time-bounded moderation/security evidence or nonidentifying aggregates defined in the retention policy.
- [ ] Remove avatar and post media associations, invalidate access, and reconcile live storage objects and eligible versions. Track deletion progress across the database and object storage so interrupted work can resume safely.
- [ ] Add a private, machine-readable personal data export in the D-14 format (a ZIP with a versioned `manifest.json`, validated against `design/api/export-manifest.schema.json`), with an archive containing an account/profile summary, own posts/comments and media, own social relationships, safety/settings data, and other owned records that are appropriate for the requester. Include a format/version and generation timestamp. Exclude credential hashes, secrets, recovery codes, security logs, internal staff records, and private information belonging to other members.
- [ ] Require recent authentication for export requests and downloads, enforce owner-only job access, limit parallel requests and archive size, and store the export in restricted temporary storage. Generate download access for a short lifetime, expire the export automatically, and show accessible progress, expiry and failure states.
- [ ] Implement the worker process (D-17) for due deletions, expired exports, tokens, stale media, retention cleanup, journal shipping and statistics refresh. Use persisted job state and bounded batches to support retry and restart. Test with a controllable clock, isolated storage and a failure/retry scenario.

#### Proposed retention policy

Use the following initial hosted-demo defaults. Confirm the final durations and any applicable requirements with the project owner before accepting real users. Document the reasons, storage locations, cleanup jobs, access policy and verification evidence in `docs/privacy-and-retention.md`.

| Data category | Proposed retention and deletion treatment |
| --- | --- |
| Active account and member content | Retain while the account/content is active. Allow deletion through the documented member controls. |
| Unverified and unused invited accounts | Expire unverified registrations after 14 days and unused demo invitations after 72 hours. Purge associated expired provisional records. |
| Voluntarily deactivated account | Retain privately for up to 180 days with a reactivation path and advance notice where deliverable. On expiry, apply the deletion lifecycle. |
| Account deletion request | 14-day cancellation period, then purge active personal records and live media within 24 hours in normal operation. Record and alert on overdue cleanup. |
| Session and account/recovery tokens | Enforce their configured expiry/revocation immediately. Purge expired or consumed records within 24 hours, subject to minimal security event retention. |
| Rate-limit counters | Retain through their enforcement window, then remove within 24 hours of expiry. Use pseudonymized identifiers where practical. |
| Personal data export | Keep the completed archive available for 24 hours with authenticated download access. Delete expired files within 24 hours and job status metadata after seven days. |
| Staged, detached or deleted media | Expire unattached staged uploads after 24 hours. Reconcile removed live objects within 24 hours. Restrict protected backup versions to the backup retention period. |
| Product notifications (V2.0) | Retain for 180 days, or remove sooner when their visibility or lifecycle rules require it. |
| Individual activity events (V2.0) | Retain raw event details for 180 days. Remove or deidentify personal identifiers on account deletion. Retain genuinely nonidentifying aggregate trends for up to 24 months. |
| Application/HTTP logs and error monitoring | 30 days. Redact sensitive values and minimize actor and network identifiers. |
| Security events and incidents | 90 days by default, with restricted access. Document a bounded, reviewed retention exception for an active investigation if necessary. |
| Reports, moderation decisions and privileged audit records | 365 days from case resolution or action. Minimize retained evidence, remove personal identifiers or use appropriate restricted pseudonyms on account deletion, and expire records through the retention job. Any exceptional longer retention requires a documented case-specific decision. |
| Hosted backups and object-storage recovery versions | 35-day rolling retention target, encrypted and accessible only for authorized recovery. Expire deleted content from recovery copies as those copies age out. |
| Privacy journal entries and segments used during restoration | 40 days, longer than the 35-day backups they protect. Entries hold only states and stable keys (no member text); segments sit in a separate write-once bucket with object lock (D-10, D-11). |
| Original pre-upgrade SQLite data | Private project-owner archive. Retain a working backup for 30 days after the verified rehearsal and agree on secure handling of the original credential-bearing source with its owner. |

Backups can contain records that were subsequently deleted. Restrict these copies to recovery use. Every privacy-relevant change also writes a privacy journal entry in its own transaction, and the worker ships entries to write-once storage every 15 seconds. A restore runs the runbook in the detailed design (section 6.5): verify the stored chain, replay later deletions, restrictions and resets, revoke recovered sessions and tokens, reconcile media, and reopen only after the owner's recorded sign-off. Changes made in the last minute before an unrecoverable loss of the primary database can be lost with the data they changed; the privacy notice states this.

**Slice acceptance:** A member can request and download their own export, deactivate/reactivate, request and cancel deletion in the grace period, and have deletion finalized across the database and media. Another member cannot access their private export or unavailable content. Tests cover expired download access, repeated operations, retention deadlines, failure recovery and restoration of a backup predating deletion.

### 9.2 Blocking, muting and member safety

**V1.0 scope.** Give ordinary members direct controls for unwanted interactions, with server-enforced behavior shared across the application. Extend these policies into V2.0 notifications and saved/search features as their slices are implemented.

| Behavior | Block | Mute |
| --- | --- | --- |
| Visibility | Bilateral exclusion of the two accounts' profiles, authored posts/comments, discovery results and recommendations from each other's member-facing views. | The acting member hides the muted account's posts/replies from their ordinary feed and recommendations. Explicit searches and direct member-visible profile/post views remain available. |
| Relationships and interaction | Prevent new follows, likes and comments directed at the other account's content. Remove existing follow edges in both directions atomically. Existing historical content and other eligible relationships can remain visible to authorized third parties. | Follow and interaction permissions remain governed by the normal visibility policy. |
| Links, media, counts and bookmarks | Apply the block to direct profile/post/comment links, shared links, authorized media delivery, member relationship lists, viewer-dependent counts, and saved-post results as those features become available. | Direct authorized media and content access remain available. |
| Notifications (V2.0) | Suppress new notifications in both directions and hide existing blocked-actor notifications. Apply current block state on inbox/stream delivery. | Suppress the muting member's optional notifications from the muted account. |
| Reversal | Unblocking restores normal eligibility under current account and moderation policies. Removed follow edges require a new follow. | Unmuting restores normal feed and notification eligibility for future activity. |
| Safety and staff review | Permit a deliberate report-and-block action and authorized staff investigation of retained report context. Avoid exposing blocked resource details through the report response. | Members can report unwanted interactions normally. |

- [ ] Add unique blocker/blocked and muter/muted relationships with self-target validation. Provide own safety lists and clear profile/post menu actions with confirmation appropriate to the action.
- [ ] Centralize visibility and interaction checks in services/repositories, including both directions of block. Serialize conflicting block/follow/interaction updates with the D-01 contract (READ COMMITTED, shared member locks, a member-pair lock, bounded retries).
- [ ] Verify pagination, deep links, account status changes, blocked/removed media, search, relationship lists and counts, feed results, and staff-only report access. Refresh client state when a safety action completes and enforce changes independently on the server.
- [ ] Keep aggregate community analytics privacy-conscious. Community statistics use one eligible population and are the same for every viewer (D-12); a word count carries no attribution. Define the effect of blocking and muting on V2 personal analytics.
- [ ] Deliver per-member event-type notification preferences, optional mute settings, and a focused settings UI with the V2.0 notification slice. Essential account-security email and recovery communications follow their separate security policy.

**Slice acceptance:** Cross-account tests show the complete block/mute behavior through every relevant V1.0 path. Repeat the same matrix across V2.0 discovery, bookmarks, notification events and personal analytics before V2.0 release.

### 9.3 Roles, reporting and moderation

**V1.0** includes the member/moderator/administrator capability matrix and essential report handling. **V2.0** expands queue filters, investigation context, moderation analytics and operator workflows once the basic controls are verified.

- [ ] Introduce member, moderator, and administrator permissions with a central capability matrix. Registration receives member permissions by default. Provision the first administrator with `npm run admin:provision -- --email <address>` (D-15): run on the host with the migration credentials, it promotes an existing active, MFA-enrolled account, refuses when an administrator already exists, and writes an audit entry. It never handles a password.
- [ ] Use the shared MFA and recovery lifecycle for privileged accounts. Require fresh authentication for sensitive administrative changes. Prevent self-elevation and accidental loss of the final active administrator.
- [ ] Provide report actions for posts, comments, profiles and unwanted interactions, including report-and-block. Use defined report categories, an optional explanation, target checks, abuse limits, duplicate handling, and a consistent confirmation state.
- [ ] Give staff an audited account search by handle or display name; each search is recorded with its result count, not its text (D-15).
- [ ] Create a basic prioritized report queue with pending/resolved states, relevant context and resolution reason. Expand review states, filtering and workflow in V2.0.
- [ ] Implement hide/restore, account suspension/reactivation, and report resolution through authorized staff operations. Apply resulting visibility state consistently to feeds, profiles, search, comments, media and later notifications and analytics.
- [ ] Record privileged actions in an append-only audit trail with actor, target, decision, reason, and UTC time. Restrict audit and role-management access, revoke affected sessions when privileges or status change, and enforce the defined moderation evidence retention and pseudonymization policy.
- [ ] Write clear community guidelines, reporting expectations and account/privacy information based on actual product behavior. Document report handling, escalation, and recovery.
- [ ] Test unauthorized moderation, role escalation, duplicate reports, hidden-content access, blocked-member report handling, deletion/retention behavior, session invalidation, and administrator/moderator boundaries.

### 9.4 Post editing, bookmarks and feed filters

**V2.0 advanced feature slice.**

- [ ] Add owner-only post editing through `PATCH /api/posts/[id]`, including current content, permitted image updates, validation, and an `editedAt` indicator.
- [ ] Use an explicit edit version or equivalent conditional update to detect concurrent edits and return a clear conflict response. Preserve creation time, post identity, comments, likes, and bookmarks through edits.
- [ ] Add a private bookmark model and saved-post page. Make save/remove idempotent, enforce unique member/post pairs, and remove unavailable bookmarks from readable results.
- [ ] Keep Following as the default chronological feed, introduce Latest for visible community posts, and offer a useful media filter. Make Saved a dedicated private destination.
- [ ] Implement debounced and paginated search for usernames, display names, public bios, and visible post text. Use PostgreSQL search facilities and appropriate indexing after evaluating actual query plans. Use a documented, deterministic ranking and stable result order.
- [ ] Improve recommended members with a bounded query for eligible non-followed accounts. Use a straightforward, explainable recency/activity signal and test its behavior on an empty or newly created account.

### 9.5 Real-time notifications and preferences

**V2.0 vertical slice.** Deliver the notification model, transaction logic and permissions, durable inbox API, real-time transport, interface/settings, automated tests and documentation together.

- [ ] Create a durable notification for new likes, comments, and follows, associated with the correct recipient and source resource.
- [ ] Write the notification in the same transaction as the successful social state transition. The notification commits with the social change, and its dedupe key names only the source row (`like:<id>`, `comment:<id>`, `follow:<id>`), so retries cannot duplicate it and keys never carry identities (D-25). Suppress self-notifications; an unlike or unfollow withdraws the notification.
- [ ] Provide paginated notification history, unread counts, read/unread filters, and individual or bulk read actions scoped to the recipient.
- [ ] Add per-member preferences for likes, comments and follows, and apply both member mute and reciprocal block rules. Reconcile unread counts after a preference, block, removal or account state change, and suppress replay of unavailable events.
- [ ] Use Server-Sent Events for one-way real-time updates. Have the application listen for PostgreSQL notification signals over a dedicated connection per instance and notify authenticated connected recipients after the corresponding database transaction commits. Keep event payloads minimal.
- [ ] Treat the durable notification table as the source of truth. Reconcile the inbox and unread count on connection or reconnect, deduplicate repeated events, and support periodic recovery checks if a live signal is missed. Configure heartbeat messages (15 seconds), connection limits (three streams per member and 150 per web container), timeouts, and Caddy streaming for the stream route (D-23).
- [ ] Revalidate authentication throughout long-lived connections and close sessions that expire, are revoked, or become ineligible. Handle notifications pointing to deleted or moderated resources according to the visibility policy.
- [ ] Verify real-time delivery across separate browser sessions and application instances, including disconnection, repeated requests, and service restart.

The PostgreSQL signal provides a lightweight delivery mechanism, while the table preserves notification history and recovery. [PostgreSQL LISTEN documentation](https://www.postgresql.org/docs/17/sql-listen.html).

### 9.6 Meaningful analytics

**V1.0** preserves the existing `/stats` route and its eight metrics, computed by one SQL statement every minute and served from a snapshot (D-12). **V2.0** introduces time-series events, personal analytics, engagement trends and deeper authorized operational/moderation analytics.

| Metric | Definition and intended scope |
| --- | --- |
| Total users | Eligible members: active, not suspended, verified email. |
| Total posts | Visible posts by eligible members. |
| Total comments | Visible comments by eligible members on counted posts. |
| Total likes | Likes by eligible members on counted posts. |
| Total follows | Follows where both members are eligible. |
| Average posts per user | Total posts divided by total users, zero when there are no users. |
| Average followers per user | Total follows divided by total users, zero when there are no users. |
| Most frequent post word | The original tokenizer, stop-word list and tie-break over counted posts, with no minimum frequency, the same for every viewer (D-12). |
| New members and growth (V2.0) | Verified registrations and relevant account state changes over a selected time range. |
| Active members (V2.0) | Distinct eligible members performing a defined meaningful activity in the selected day/week/month. |
| Engagement trends (V2.0) | Daily or weekly completed likes, comments, follows, and posts with clearly defined event semantics. |
| Personal insights (V2.0) | Own publishing activity, received interactions, and follower growth over the selected time range. |

- [ ] Verify all eight community metrics against deterministic V1.0 fixtures, including account lifecycle, moderation, block visibility where applicable, zero denominators and deletion.
- [ ] In V2.0, provide last 7, 30, and 90 day ranges, UTC storage, explicit display timezone behavior, comparisons over equivalent periods, meaningful chart labels, and understandable handling of insufficient data.
- [ ] Create minimal activity events in the same transaction as each change, so they need no event key (D-25). "Active members" are distinct eligible members with at least one post, comment, like or follow in the bucket (D-31). Count actual state transitions, including appropriate removal events for net-growth calculations, and document event coverage.
- [ ] Use existing record timestamps for verified historical creation information. Show the beginning of event-based historical coverage and avoid fabricating past deletion, activity, or growth values from the current snapshot.
- [ ] Use real aggregate and event queries for charts. Seed realistic synthetic time-series activity in the dedicated demo database and clearly label that environment as demonstration data.
- [ ] Keep real usage and synthetic datasets in distinct environments. Exclude unnecessary personal identifiers and content text from analytics events. Document event retention and metric formulas, including how moderation and account visibility affect community counts. Provide authorized staff with raw operational totals where needed.
- [ ] Provide accessible chart data tables, loading and empty states, and test every calculation against deterministic fixtures, including zero records and date boundaries.

### 9.7 Optional English and Arabic localization

Localization is not part of V2.0 (D-31). The list below records the work if the owner schedules it after V2.0.

- [ ] Introduce translation catalogs and a persisted language preference, translated navigation and validation feedback, and the correct document `lang` and `dir` for English/LTR and Arabic/RTL.
- [ ] Use CSS logical properties, RTL-aware navigation, mixed-direction user text, a properly licensed Arabic typeface, localized dates/numbers/plurals, and accessible form/chart behavior.
- [ ] Evaluate Unicode-aware tokenization and multilingual search relevance, then test Arabic and mixed-language content across mobile, tablet and desktop. Keep user-created text in its authored language.

**V1.0 exit criteria:** Existing core features plus account lifecycle, privacy/retention, blocking, muting, reporting, essential moderation and original community stats work end to end with verified ownership, persistence, accessible states and adverse-case tests.

**V2.0 exit criteria:** All scheduled advanced slices work end to end, with their own permissions, cursor pagination, tests, documentation and measured outcomes. Re-run the complete V1.0 regression and privacy/safety matrix. Localization is outside V2.0 (D-31).

## 10. Phase 5 — Performance and scalability

### Query measurement and optimization

The cursor contract is established in Phase 2, and each collection is paginated when its feature is delivered. Phase 5 measures and optimizes the existing implementation. Run the core workload for V1.0 and extend the same benchmark with the V2.0 feature and multi-instance workloads.

- [ ] Verify the implemented pagination for feeds, profile posts, discovery, comments, relationship and safety lists, and administration queues in V1.0. Extend these checks to advanced search, notifications and bookmarks in V2.0.
- [ ] Exercise the default/maximum page sizes, stable ordering with a unique tie-breaker such as `createdAt, id`, cursor validation, deleted anchor records, changed resource visibility, concurrent inserts, and completion state under realistic workloads.
- [ ] Measure loaded-page interaction, continuation behavior, response size, and client render performance. Confirm that the accessible load-more controls remain usable and stable throughout.
- [ ] Select only fields required by the public API representation. Replace complete nested author selections and unbounded comment payloads with focused data shapes, counts, and separate paginated reads.
- [ ] Replace the home screen's complete user download plus client filtering with a bounded suggestions query. Evaluate the query used to determine viewer likes and follows while preserving accurate per-viewer results.
- [ ] Keep the statistics on the database side: one statement refreshed every minute into a snapshot (D-12), measured during design at p50 763 ms and p95 803 ms on the standard dataset. Measure V2 time-series queries the same way.

### Planned index review

| Table | Candidate indexes and constraints |
| --- | --- |
| User | Canonical unique username and email, deterministic discovery/search ordering, supported public-field search index. |
| Post | `(authorId, createdAt, id)`, `(createdAt, id)`, visibility-aware timeline/search indexes where query plans justify them. |
| Comment | `(postId, createdAt, id)`, author foreign-key lookup as needed. |
| Like | Existing unique `(userId, postId)`, reverse `(postId, userId)` for post interactions. |
| Follow | Existing unique `(followerId, followingId)`, reverse `(followingId, followerId)` for followers and counts. |
| Block and Mute | Unique acting-member/target-member pair, reverse block lookup for bilateral visibility, actor/cursor indexes for safety lists. |
| Session and AccountToken | Unique token digest, user/expiry indexes for lookup and revocation. |
| AccountExport, AccountDeletion, RateLimit, OperationalQuota | Owner/status/expiry lookups and unique counter keys for bounded scheduled processing and atomic reservations. |
| Bookmark (V2.0) | Unique member/post pair and member/timestamp/ID ordering. |
| Notification (V2.0) | Recipient/timestamp/ID, recipient/read state, and unique event/deduplication identity. |
| Report and ModerationAction | Review status/timestamp and audited target/actor lookups. |
| ActivityEvent (V2.0) | Event type/time and permitted user/time queries used by analytics. |

Use PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` on the isolated benchmark database and document the query plan changes. Introduce specialized full-text search indexes, partial indexes, or rollups where the data supports their benefit.

### Frontend and operational performance

- [ ] Optimize images with known dimensions, appropriate thumbnail sizes, lazy loading below the fold, and stable placeholders. Evaluate static assets, fonts, and route bundles.
- [ ] Replace unnecessary full-page navigation with Next.js navigation where appropriate. Use query invalidation and targeted updates following interactions instead of re-fetching unrelated complete resources.
- [ ] Bound connection pools, request concurrency, image decoding, maintenance jobs and V2.0 notification connections. Verify the applicable workload across multiple application instances in the advanced track.
- [ ] Use caching or additional background processing when profiling identifies material benefits. Keep permission-sensitive and member-specific responses isolated. Document freshness, invalidation and failure behavior for any introduced cache or worker.

### Reproducible benchmark

Create a deterministic seed generator with realistic distributions, timestamps, follow relationships, active and inactive users, and a mix of text and image posts.

| Workload | Proposed scale |
| --- | --- |
| Functional fixture | A small deterministic multi-account dataset for fast tests. |
| Standard performance dataset | 1,000 users, 20,000 posts, 100,000 comments, 200,000 likes, and 20,000 follows. |
| Load scenario | k6 with 25 virtual users for 10 minutes for steady-state API usage, plus 50-user bursts, using the fixed request mix of D-26. Add a separate multi-instance notification-stream scenario for V2.0. |
| V1.0 operations | Sign-in, following feed, people search, profile, post/comment reads, representative interactions, visibility filtering, statistics and bounded export/upload processing. |
| V2.0 operations | Repeat the V1.0 workload and add community feed, advanced search, notification delivery, bookmarks, editing and time-series analytics. |

Record dataset size, seed version, hardware/container resources, database version, response sizes, SQL query counts, latency percentiles, throughput, unexpected errors, resource utilization, and actual test duration. Capture the legacy behavior in an isolated environment where feasible and a secured pre-optimization baseline under the same workload. Repeat after each major optimization and publish the measured comparison.

| Proposed initial target | Measurement |
| --- | --- |
| Paginated feed, profile, search and comment reads | p95 API latency at or below 300 ms on the documented steady-state benchmark. |
| Typical social mutation | p95 at or below 400 ms, with password hashing and file processing measured independently. |
| Analytics summary | p95 at or below 750 ms for the defined dashboard workload. V1 statistics read a snapshot (target p95 ≤ 50 ms); V2 trend queries are measured directly. |
| Feed payload | First page of 20 text/metadata posts at or below 100 KiB uncompressed, with image files delivered independently. |
| Real-time notification | p95 visible update within 2 seconds of a committed interaction in the tested hosted configuration. |
| Reliability under load | Unexpected 5xx rate below 0.5%, with no detected data integrity failures. |
| Browser performance | Target p75 LCP ≤ 2.5 seconds, INP ≤ 200 ms, and CLS ≤ 0.1 when sufficient field samples are available. Record controlled lab measurements before release. |

These are proposed performance goals, subject to the recorded infrastructure and workload. Apply the relevant targets to each release. Document any missed target and the corrective work or justified revision before that release. Record V1.0 benchmark evidence and repeat it on the same dataset for V2.0 comparisons. [Web Vitals guidance](https://web.dev/articles/vitals).

**Exit criteria for each release:** Applicable pagination works with stable ordering, indexes and query improvements have recorded evidence, the release-specific workload is reproducible, performance and resource use are documented, and integrity, privacy, quota enforcement and authorization tests remain green under load.

## 11. Automated testing and quality assurance

Testing starts in Phase 0 and continues through every work package. Maintain separate identifiers and expected results for pre-existing functionality, corrected defects, new V1.0 requirements, and new V2.0 requirements. The V1.0 release gate applies to its implemented scope, and V2.0 repeats V1.0 regression coverage plus the added features.

### Test strategy

| Level | Scope |
| --- | --- |
| Unit | Validation, normalization, password policy, session expiration, permission predicates, token lifecycle helpers, response mapping, cursor logic, statistics formulas, and notification deduplication. |
| Integration | Real Prisma migrations and database constraints, API request/response behavior, session and permission checks, transactions, concurrent interactions, storage/email integrations, and query behavior. |
| End to end | Playwright flows through registration, verification, MFA, login, recovery, posting, comments, likes, follows, discovery, profiles, privacy lifecycle, safety, invitations, statistics and moderation. Extend to bookmarks, editing, notifications and advanced analytics in V2.0. |
| Security and abuse | Anonymous and forged-identity requests, invalid tokens, cross-account actions, CSRF, rate limiting, excessive payloads, malicious files, private-field disclosure, privilege changes, and hidden resources. |
| Accessibility | Automated accessibility scans with manual keyboard, focus, screen-reader, contrast, form, dialog and chart checks. |
| Responsive and browser | Chromium for full journeys, additional Firefox/WebKit smoke tests, mobile/tablet/desktop viewports, zoom, both themes, and reduced motion. |
| Reliability and performance | Deterministic load tests, concurrent writes, quota enforcement, retention/deletion job replay, storage failures, database unavailability, migration replay, backup and restore, and container smoke checks. Add multi-instance notification reconnects in V2.0. |

### Mandatory regression matrix

| Area | Positive cases | Adverse cases |
| --- | --- | --- |
| Accounts | Register, verify, enroll and use MFA, sign in/out, password reset/change, revoke sessions | Duplicate normalized identities, invalid password/email, unverified account, unknown login, expired/used token, repeated MFA/recovery code, reset replay/bypass, throttling, revoked cookies |
| Authorization | Member A operates on owned content, both members browse visible profiles | Anonymous write/read of protected data, Member B editing/deleting A's post/profile, forged actor or viewer ID, changed role, suspended account, cross-site mutation |
| Account lifecycle and exports (V1.0) | Export own data, deactivate/reactivate, request/cancel/finalize deletion, remove media and pseudonymize retained evidence | Other account's export access, stale download, partial purge, repeated requests, state bypass, restoration of deleted personal records |
| Posts and comments | Create, edit, delete, reply, comment-owner and post-owner deletion | Empty or over-limit text, wrong types, missing target, stale edit, duplicated retry, concurrent deletion |
| Likes and follows | Create/remove relationship and update counts and feed | Duplicate/concurrent requests, self-follow, absent target, impersonation, DB error during removal |
| Block and mute (V1.0) | Manage safety lists, remove reciprocal follows on block, suppress configured content, restore eligible visibility on unblock | Block bypass through direct IDs/media/search/pagination/relationship lists, concurrent block and interaction, unwanted report disclosure |
| Media | Upload valid avatar/post image, replace/remove, reload and read | Invalid signatures, corrupt image, unsupported type, remote URL, decoded size/pixel violations, wrong owner, interrupted upload, failed DB/storage operation |
| Discovery and pagination | Search public fields and text, follow filters, stable multi-page results | Email data leak, invalid cursor/limit/query, simultaneous inserts/deletions, ties, hidden results, stale client responses |
| Notifications/bookmarks (V2.0) | Realtime like/comment/follow, preferences, unread state, reconnect, save/remove | Duplicate events, unrelated receiver access, expired stream session, blocked/muted actor, unavailable content, concurrent saves |
| Moderation | Submit, review, resolve, hide/restore, suspend/reactivate with audit | Role escalation, unauthenticated admin calls, moderator exceeding authority, reporter spam, hidden resources in other access paths |
| Analytics | All eight original values plus trend/personal calculations on controlled changes | Empty dataset, date boundaries, deleted or hidden records under the defined policy, demo-data contamination, unauthorized personal/staff metrics |
| Invitations, quotas and emergency controls (V1.0) | Valid single-use invite, permitted quota consumption, tested pause/re-enable controls | Expired/replayed invite, parallel quota overrun, disabled endpoint bypass, provider failure, reserved account-security email path |
| Retention and deployment | Clean install/migrate/build/start, health readiness, persistent state, timely retention cleanup, restore and redeploy | Unavailable dependencies, missing config, failed migration, expired retained data, deletion reapplication after restore, rollback, independently restored backup |
| Localization (after V2.0, if scheduled) | Switch language, RTL/LTR views, localized forms/dates, mixed-language content and search | Missing translations, incorrect text direction, overflow, broken focus/navigation or accessibility regressions |

### Concurrent security and lifecycle testing (PostgreSQL)

Build a dedicated integration suite for simultaneous operations on the final PostgreSQL implementation, using independent transactions/connections and controlled synchronization barriers to exercise both commit orders and contested requests. Test shared-state operations through at least two application processes or containers connected to the same disposable database, including for the V1.0 quota and security gates. V2.0 extends this into the multi-instance deployment workload.

Apply the D-01 contract everywhere: READ COMMITTED, one global lock order, locks taken before the checks that depend on them, atomic conditional updates and database constraints. Retry the complete transaction on deadlock or lock timeout, at most three attempts, with fresh authorization and state checks. Include the REPEATABLE READ negative control from the design harness so the suite proves it can detect a violation. Record expensive external work as idempotent reserved/staged operations and recheck authorization and resource eligibility before publishing or attaching it. [PostgreSQL application-level consistency](https://www.postgresql.org/docs/17/applevel-consistency.html), [Serialization failure handling](https://www.postgresql.org/docs/17/mvcc-serialization-failure-handling.html).

| Competing operations | Invariant to verify against both execution orders |
| --- | --- |
| Block/unblock or suspension versus follow, like or comment | Once the restrictive state commits, further forbidden interactions are rejected. Earlier valid actions are reconciled according to the block/moderation policy, reciprocal follow removal is atomic, and stale client state cannot permit a forbidden write or notification. |
| Session revocation, role change or account restriction versus a sensitive account/admin mutation | Revalidate session and authority within the protected transaction and serialize against revocation/restriction. If revocation commits first, the mutation fails safely. A mutation that commits first has valid authorization at its commit boundary, with subsequent sessions and outstanding work handled by the current policy. |
| Account deletion/deactivation versus media upload, attachment or export creation/download | The lifecycle restriction immediately controls visibility and future access. Staged work may complete only after current ownership, active-account state and permissions are verified. Failed or canceled work is reconciled and temporary objects stay private until cleanup. Test deletion after staging but before attachment/export availability, and access to completed exports after restriction. |
| Several instances compete for the last storage, email, invitation or processing quota | Atomic reservation admits only the available units across all instances. Repeated attempts cannot reserve twice, failures settle or release reservations exactly once, and actual usage is reconciled with provider records. |
| Simultaneous verification, invite, recovery-code or TOTP challenge redemption | At most one valid consumption of each one-time secret occurs. Subsequent attempts receive the expected denial, and security state and sessions remain consistent. |
| Duplicate social actions, concurrent deletion/edit (V2.0) and notification creation (V2.0) | Uniqueness and edit-version constraints protect counts, ownership and content. Successful transitions create only eligible durable notifications, and conflicting retries preserve deletion/visibility rules. |

For each case, assert API outcomes, committed database state and invariants, session/visibility results, applicable audit entries, notification or external-storage state, and quota settlement. Define the operation's authorization/commit boundary, including appropriate handling of external work and content already delivered before revocation. Repeat controlled races and representative load cases, check for unexpected failures or deadlocks, and keep sanitized logs and test evidence. Run this suite in PostgreSQL-based CI and repeat it against the target release configuration.

### Independent human usability testing

Recruit **three to five authorized human testers** unfamiliar with the application for the V1.0 candidate. Use fresh synthetic identities and an isolated controlled staging dataset. Arrange an observer independent of the implementing party. Obtain participants' agreement to the observation and any optional recording, allow them to choose a supported device, and anonymize collected results. Provide only the task goal and the necessary test invitation/account context. Participants should discover the controls and complete the tasks without walkthrough instructions.

| Ordinary task | Observable successful completion |
| --- | --- |
| Create an account | Use the invitation, register, complete email verification and MFA, and reach the permitted app. |
| Discover and follow somebody | Find the designated test member, open their profile, follow them and observe the relevant feed/relationship change. |
| Publish a post | Use the composer to publish a test post and locate the persisted content. |
| Change security settings | Locate security settings, review sessions and complete a designated safe password or session-management change. |
| Report or block an account | Identify the appropriate report/block control for a designated synthetic account and understand the resulting state or confirmation. |
| Request account deletion | Locate the deletion workflow, understand the effect and grace period, complete fresh authentication/confirmation and see the expected pending-deletion state for a disposable account. |

Record unassisted, assisted and unsuccessful completions per task, completion rates with raw participant counts, time where useful, navigation difficulties, mistakes, observed misunderstandings, feedback and device/browser details. Aim for at least 80% unassisted completion per essential task as an initial qualitative study target. Investigate all task failures and treat serious security/privacy misconceptions or barriers to essential actions as release blockers. Fix material usability defects, retest affected journeys with authorized human participants, and document results and remaining minor issues with the release review. Repeat targeted human usability testing for the advanced V2.0 journeys and relevant V1.0 regressions.

### GitHub Actions and quality commands

Once local Git history and the approved GitHub destination are available, create a CI workflow running on changes and pull requests.

- Install dependencies reproducibly with `npm ci` using the committed lockfile and pinned Node.js runtime.
- Validate Prisma schema and generate the client. Provision an isolated PostgreSQL service, apply migrations from an empty database, and seed deterministic test fixtures.
- Run lint, strict type checking, unit tests, integration tests, automated security tests, production build, and Playwright smoke/regression suites.
- Run dependency and secret scanning, and scan the deployment image. Review high/critical runtime vulnerabilities and require resolution of applicable release-blocking findings.
- Pin CI actions to reviewed immutable references and deployment base images to documented digests. Use least-privilege workflow permissions, restrict release secrets to the authorized deployment workflow, review install scripts and the lockfile, and keep build and deploy artifacts linked to the exact commit.
- Generate a software bill of materials (SBOM) for the dependency graph and final runtime image at each release. Use CycloneDX or SPDX output from maintained tooling, such as `npm sbom` for npm dependencies. Scan the complete runtime image, review package origins and licenses, retain third-party notices and asset/font licensing information, and record approval or remediation for unresolved license findings before publishing. Store the SBOM, scan results and release image digest as verification artifacts. [npm SBOM documentation](https://docs.npmjs.com/cli/npm-sbom/).
- Validate the ASVS requirements-to-tests matrix and collect the implemented scope's security evidence. Run privacy lifecycle, safety, concurrent PostgreSQL security and global quota tests for every hosted release.
- Upload sanitized test reports, coverage, and browser traces for failures. Keep credentials, user data, and session tokens out of artifacts.
- Require successful checks before release and repeat the smoke suite against the authorized staged deployment.

Provide consistent local commands such as `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`, `npm run test:performance`, `npm run build` and `npm run check`. These are planned commands to implement and document.

Use branch coverage of at least 80% for the authentication, permission, validation, privacy lifecycle, safety, and core service modules as an initial quality target, alongside explicit tests for critical success and denial paths. Track outcomes by release commit, environment, command, and date. Fix regressions before advancing a dependent phase. Provide an independent reviewer with the reproducible commands, fixture generator, exact release identifier and sanitized evidence for both release gates.

## 12. Phase 6 — Reproducible deployment and operations

### Development, test and production environments

| Environment | Configuration and data |
| --- | --- |
| Development | Docker Compose with web, worker, PostgreSQL 17, SeaweedFS (S3) and Mailpit (mail capture). Explicit synthetic fixtures and persistent local volumes. |
| Test/CI | Disposable PostgreSQL database, isolated storage namespace and captured email. Deterministic fixtures and repeatable migration/reset procedures. |
| Staging/demo | One Linux VM running Docker Compose with Caddy, web, worker and PostgreSQL 17 with WAL-G (D-17); managed S3-compatible storage with object lock; transactional email; HTTPS; fresh synthetic demo data, one-time invitations, separate secrets and restricted operator access. |
| Production configuration | Same tested application image and database version with production-only secrets, independent data, backups, monitoring, and the authorized domain and hosting configuration. |

### Container and configuration work

- [ ] Add a multi-stage Dockerfile with pinned compatible base images, reproducible dependency installation, Prisma generation, an optimized Next.js production build, and a minimal non-root runtime. Validate the native Argon2id and image libraries in the target Linux image. Generate and scan the final runtime SBOM and record its image digest.
- [ ] Add `compose.yaml` for local services, documented volume persistence, health checks, and development commands. Use `.dockerignore` to protect secrets, local databases, backups, dependencies, and build artifacts.
- [ ] Provide a safe `.env.example` with variable names and development placeholders. Validate required server configuration at startup.
- [ ] Define environment variables for database and migration connections, application origin, session/CSRF and rate-limit secrets, encrypted MFA key handling, storage endpoint/bucket/credentials, email delivery, environment identity, error monitoring, quotas, and retention configuration.
- [ ] Inject real secrets at runtime through the selected hosting provider's secret management. Restrict database, storage, email, and deployment credentials to their required privileges.
- [ ] Provide versioned container images and one explicit migration/release job. Apply reviewed migrations using the pinned Prisma CLI and appropriate migration credentials. Launch the application after schema readiness is confirmed. Run the worker container for jobs, journal shipping, statistics and retention, and monitor its outcomes.

### Hosting design

The reference deployment is one Linux VM (2 vCPU, 4 GiB RAM, 40 GiB disk) running Docker Compose: Caddy for TLS and as the only trusted proxy, the web container, the worker container and PostgreSQL 17 with WAL-G continuous archiving (`archive_timeout` 60 seconds, daily base backups, 35-day retention) (D-17). Storage is a managed S3-compatible service with three buckets: media and exports, the write-once privacy journal, and WAL-G backups. Choose the vendor at M6 from this capability list: a VM that runs Docker, S3-compatible storage with object lock and versioning, SMTP with a verified sending domain, and a monthly cost inside the approved worksheet. Select the region, provider and approved cost envelope with the project owner before provisioning external resources.

- Configure HTTPS, secure cookies, correctly scoped ingress limits, and connection/drain timeouts. Caddy overwrites `X-Forwarded-For`, and the application trusts it only from `TRUSTED_PROXY_CIDRS` (D-07).
- Implement a lightweight liveness probe and a readiness probe that verifies required database connectivity and migration compatibility without revealing configuration or user data.
- Validate email delivery and verification links using the configured origin. Configure the sending identity and authentication with the chosen provider.
- Maintain stable, persistent database and media storage across deployments and keep application replicas replaceable. Test multi-instance notification distribution and resource consumption as part of V2.0 operational maturity.
- Require one-time, time-limited demo invitations for hosted registration. Start the hosted environment with a fresh synthetic dataset, protect staff provisioning, and cap registrations and invites. Keep the staged environment access-controlled during security and independent release review.

### Operational cost and demonstration controls

Include a cost plan and enforceable application-wide limits before exposing the hosted demonstration to invited testers. Obtain the owner's approval for provider selection and actual expense. The initial budget proposal is a **USD 50/month spending target** for the demo, subject to the owner's preferred currency, selected services and verified provider pricing. Provider budget notifications may arrive after resource usage is incurred, and actual charges can exceed a notified amount. Treat a spending limit as provider-enforced only after verifying its specific behavior and coverage. [AWS budget notification timing, as an example](https://docs.aws.amazon.com/cost-management/latest/userguide/bcm-lite-use-budget.html).

#### Monthly cost worksheet

Before provisioning, record the dated official pricing, currency, region and billing terms for the selected services. For each service calculate the actual fixed monthly expense, maximum controlled variable-resource consumption at its unit price, already committed/in-flight cost, and provider-enforced limit (if available).

| Cost category | Fixed expense and variable exposure to calculate |
| --- | --- |
| Application hosting | Monthly plan or base instance charges, maximum replica count, billed compute hours, CPU/memory tier, restart/load-test cost and any request/transfer overage. |
| PostgreSQL | Base managed database tier, fixed backup charges, bounded storage/compute volume, connections, I/O, transfer and point-in-time recovery overages. |
| Object storage | Minimum service charge, live/staged files, 35-day recovery versions, operation count, export archives and egress costs. |
| Transactional email | Fixed plan/minimum, delivery and retry units, approved total sends and overage price. |
| Domain, ingress and observability | Domain cost prorated monthly, base fees and applicable usage/retention ceilings for ingress, logging, monitoring and alarms. |

Sum the fixed expenses, conservatively estimated maximum controlled variable expenses, and a contingency/reserve for essential security and recovery work. Document charges that may exceed a limit or cannot be capped directly, including billing/metering delay, retained storage, committed subscriptions, unexpected provider requests/transfer, taxes and currency conversion where applicable. Select service tiers and lower resource quotas as needed so the projected spend and remaining exposure are acceptable to the owner. Record explicit approval of the budget and uncapped charge exposure before paid provisioning.

| Control | Proposed starting limit for the hosted demo |
| --- | --- |
| Accounts and invitations | 100 admitted member accounts, at most 20 new invitations per week, with one-time invite digests and a 72-hour expiry. |
| Member media | 50 MiB or 100 uploaded images/attachments per member, alongside the per-file limits. |
| Environment storage | 2 GiB for active/staged media variants and exports, 100,000 storage requests/month as an initial planning ceiling. Set a separate verified budget for provider-billed retained versions/backups and storage operations. |
| Email | 100 deliveries/day and 1,000/month across the environment, plus existing per-account and IP limits. Reserve capacity and an operator recovery path for required account-security communications. |
| Global API and work concurrency | No monthly request quota: the host is flat-rate and abuse is handled by per-member and per-IP rate limits (D-28). Sustained limit of 60 requests/second with bounded burst, up to 50 concurrent ordinary requests, two concurrent image decodes per web container (D-16) and two active export/maintenance tasks. Tune using actual hosting capacity and cost measurements. |
| Compute, database and advanced streams | One VM running one web and one worker container in V1.0, with PostgreSQL on the same VM (`max_connections` 50). The V2.0 multi-instance test runs two web replicas; streams are capped at three per member and 150 per web container (D-23). Set provider-specific storage, I/O and logging ingestion ceilings in the cost worksheet. |
| Egress and spending | Initial 10 GiB/month media-egress planning quota. Track provider request/transfer/compute meters and total monthly charges. Apply verified provider spending/usage limits where available. Test app-side restrictions before the approved spending target is exhausted. |

- [ ] Enforce application-wide quotas (D-28): reservations with settlement for stored bytes (uploads, exports) and email deliveries; plain counters for admitted accounts and weekly invites; rate limits for everything else. Release unused reservations on failure and reconcile against actual provider usage. Exercise concurrent attempts to exceed each limit.
- [ ] Configure operator alerts for unexpected consumption, unusually high invitation/registration activity, quota exhaustion, and overdue usage reconciliation. Review pricing, provider limits, and expected monthly costs before enabling paid services.
- [ ] Apply budget alerts at 50%, 80% and 100% and proactive restrictions based on the stricter of current usage, conservative projected spend and remaining cost reservations. At the initial 80% threshold, or earlier if anticipated costs would consume remaining discretionary capacity, automatically pause new invites/registration and expensive optional operations. Reserve the remaining capacity for committed charges, account-security communications, privacy/deletion handling and essential recovery. Pause further discretionary usage and alert the operator if metrics or available budget cannot be verified, and test provider-enforced caps where offered.
- [ ] Implement server-enforced and auditable emergency controls for the D-22 keys: `REGISTRATION`, `INVITES`, `UPLOADS` and `EXPORTS` in V1.0, plus `SEARCH`, `NOTIFICATIONS_STREAM` and `ANALYTICS` in V2.0, each also pausable by an `EMERGENCY_PAUSE_<KEY>` deployment flag. Enforce flags in the service/API path and show understandable temporary-unavailability feedback.
- [ ] Allow essential security and account controls to continue within reserved capacity. If a necessary processing service is unavailable, retain authorized requests for safe retry and use a documented operator recovery procedure. Test that direct API requests cannot bypass emergency restrictions and test the restoration of normal service.
- [ ] Document the operator procedure for responding to abusive usage or potential budget overrun, including provider alerts, pausing expensive operations, inspecting metrics, and re-enabling services after review. Test the workflow in the controlled staging environment.

### Failure and emergency recovery policy

Sensitive operations require available, trustworthy authorization, privacy and resource-control state. Use a fail-safe response when those prerequisites cannot be verified. Keep liveness checks separate from readiness for member traffic, return sanitized temporary-unavailability responses, and preserve prior confirmed state and durable work for safe retry.

| Failure scenario | Required safe behavior and recovery verification |
| --- | --- |
| PostgreSQL unavailable or disconnected during an operation | Fail readiness and return a sanitized `503` for operations requiring session, authorization, lifecycle or quota checks. Pause dependent jobs and external publication/reservation work. Recover connectivity, check schema and state, resume durable tasks idempotently, and verify interrupted transactions and ambiguous retries leave consistent persisted state. |
| Privacy journal chain fails verification during restoration | Keep the restored instance behind the maintenance page. The owner may approve reopening in read-only mode with every session revoked, and members are asked to repeat any privacy action taken after the time covered by the last verified segment (D-10). |
| Transactional email provider unavailable | Keep verification/recovery token rules and MFA protection in force. Show safe, neutral delivery/retry feedback, retain authorized pending work, and retry/resend with fresh short-lived one-time tokens, appropriate invalidation of earlier tokens and existing limits. Essential account recovery follows the documented verified procedure. Re-test delivery, token expiry, duplicate requests and account status once the provider recovers. |
| Encryption key unavailable, rotated or compromised | Use purpose-specific, versioned protected keys. When a required key cannot be accessed or authentic decryption fails, deny the affected auth/MFA, export, decrypt or restore operation. Recover the authorized key through the selected secret/key management service. Rotate with controlled previous-key decrypt/re-encryption and protected recovery of backups still using that key. If the key is unrecoverable or compromised, apply the documented incident process, revoke affected sessions/tokens as necessary, and require verified factor re-enrollment or other authorized recovery for affected accounts. Verify recovery or document irrecoverable encrypted-data impact. |
| Administrative control panel or feature-control store unavailable | Provide an audited operator emergency path independent of the web UI, using restricted provider controls or a documented authenticated operational command. Enforce an ingress/deployment-level pause that takes precedence over application enable flags. Require operator authentication, appropriate MFA/permissions and provider-side audit evidence, reconciling administrative records when the application recovers. If needed, pause member ingress until authoritative policies and controls are available again. |
| Quota/billing telemetry or object storage unavailable | Deny new expensive work when shared reservations or conservative budget availability cannot be established. Keep uncommitted uploads/exports private and incomplete until safe retry or cleanup. Verify usage reconciliation, actual object references and required control state before re-enabling affected operations. |

Keep key identifiers and rotation/recovery procedures in the operations and recovery documentation. Restrict working and recovery key access to the appropriate operator/service identities. Test normal key rotation, old-backup decryption during the authorized retention window, and missing-key behavior in isolation. [OWASP Key Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html).

- [ ] Inject each failure into a disposable or restricted staged environment. Verify the actual denial/pending/temporary-unavailability behavior, absence of unauthorized state changes or disclosure, appropriate alerting, idempotent recovery and restoration of normal controls. Record the operator actions, expected and observed results, and recovery time. Include these checks for V1.0 and repeat the applicable scenarios in V2.0.

### Observability

- Emit structured JSON logs with severity, request ID, route, status, duration, and sanitized error context. Apply privacy-conscious actor identifiers only where required for operations.
- Add error reporting and monitoring for unexpected server and client failures, with personal-data scrubbing and release correlation.
- Record request rates, error rates, latency, database connection/pool health, storage/email failures, global usage and cost metrics, retention/export job progress, and rate-limit activity. Add notification connections and delivery lag with V2.0.
- Configure alerts for readiness failure, elevated unexpected 5xx rates, sustained latency, database capacity, repeated email or media failures, overdue data deletion, failed backups, and budget or usage thresholds.
- Apply the retention schedule to logs and monitoring artifacts. Restrict access to security/audit logs and review their redaction and integrity controls.
- Document a practical operator checklist for investigating an incident using the request ID, application version, logs, metrics, and database health.

### Backups, rollback and disaster recovery

- Configure WAL-G continuous archiving and daily base backups for point-in-time recovery (D-17). Establish encrypted, access-controlled logical backups using `pg_dump` as an additional documented recovery path. [PostgreSQL backup documentation](https://www.postgresql.org/docs/current/backup-dump.html).
- Enable suitable object-storage versioning or backups and preserve media references consistently with the database recovery point. Enforce the proposed 35-day rolling recovery retention. Record every privacy-relevant change as a privacy journal entry in the same transaction and ship the entries to the write-once journal bucket within seconds (D-10). A change and its journal entry commit together, so there is no pending state; an alert fires when shipping lags more than five minutes. Include the journal bucket in independent recovery checks.
- Define a proposed initial recovery point objective of at most one hour with point-in-time recovery and a recovery time objective of at most two hours for production configuration. Record the actual hosted demonstration recovery capability and revise these objectives to match verified provider configuration.
- Perform a restoration drill into an isolated database and storage target before V1.0. Include test accounts deleted or restricted after the selected backup was made, including block and moderation changes. Run the restore runbook: verify the stored journal chain, replay later privacy restrictions, deletions and resets, reconcile media versions and revoke recovered sessions and tokens. Test a tampered or missing segment and confirm the restored instance stays behind the maintenance page. Only authorize restoration promotion, with the owner's recorded sign-off, after integrity, journal coverage, restricted visibility, media references, account recovery and the core regression suite have been verified. Record backup age, restore duration and actual outcome. Repeat the drill and test multi-instance recovery in V2.0. [PostgreSQL pg_restore documentation](https://www.postgresql.org/docs/current/app-pgrestore.html).
- Use schema changes compatible with rolling application deployments where feasible. Rehearse rollback to the previous image with the correct schema version and document when recovery requires a data migration or verified restoration.

**V1.0 exit criteria:** A clean install and launch are reproducible in containers, the restricted staged demo has passed security and automated checks, HTTPS and health probes are verified, persistent data survives a restart, the approved cost worksheet and proactive restrictions are verified, invitations/quotas/emergency controls and monitoring work, and the dependency-outage, broken-journal-chain, key recovery, privacy-aware restoration and application rollback drills have been successfully rehearsed. Release review follows before opening the demo to invited users.

**V2.0 exit criteria:** Repeat the V1.0 controls against the advanced release, verify multi-instance workloads and notification recovery, and record refined monitoring, cost, load, restore and rollback results.

## 13. Phase 7 — Documentation, repository organization and release

Documentation will evolve during every phase. Complete the final release artifacts after the application behavior and deployment have been verified.

| Artifact | Content |
| --- | --- |
| `README.md` | Original project overview, product screenshot, functionality, architecture summary, technology stack, quick start, environment configuration, commands, test summary, and authorized demo link. |
| `docs/architecture.md` | Component/data-flow diagram, service/repository boundaries, session flow, notifications, entity relationships, and deployment topology. |
| `design/api/openapi.yaml` | Every REST endpoint, auth and CSRF policies, request/response schemas, field limits, pagination, errors and streaming details; generated by `design/api/build_openapi.py` and linted in CI. Add examples as endpoints are implemented. |
| `docs/security.md` | Security model, credential/session/MFA lifecycle, role matrix, validation, abuse controls, data handling, dependency policy, and verified security test summary. |
| `docs/security/threat-model.md` | Data flow and trust boundaries, threat/abuse scenarios, data classification, risk assessment, controls and verification status. |
| `docs/security/asvs-matrix.csv` | Versioned ASVS 5.0.0 applicability, requirements-to-tests mapping, expected and observed results, evidence, deviations and reviewer record. |
| `docs/privacy-and-retention.md` | Export, deactivation, deletion, member safety, data classification, retention schedules, media cleanup, restricted moderation evidence and recovery reconciliation. |
| `docs/database-migration.md` | SQLite baseline, private rehearsal with fresh credentials, PostgreSQL schema history, import and audit, legacy media migration, and fresh hosted dataset initialization. |
| `docs/testing.md` | Local and CI commands, required services/fixtures, test coverage by feature, concurrent PostgreSQL security matrix, actual outcomes, and known issues. |
| `docs/performance.md` | Reproducible seed workloads, environment, baseline, query plans, optimization changes, before/after measurements, and resulting targets. |
| `docs/deployment.md` | Docker setup, environment variables, build, migrations, initial admin provisioning, invitations, hosting/HTTPS configuration, health and monitoring. |
| `docs/operations.md` | Approved cost worksheet, budget target, provider fixed/variable charges and uncapped exposure, quotas, proactive spending restrictions, emergency controls, maintenance jobs and operator procedures. |
| `docs/recovery.md` | Backup/retention schedule, restore isolation and validation steps, privacy journal verification and replay, media consistency, dependency outage, key rotation/recovery, emergency fallback and rollback procedures, and drill results. |
| `docs/verification/` | Supported-stack feasibility proof, independent clean-checkout, ASVS, product, human usability, performance and deployment review reports for V1.0 and V2.0, discrepancies, retest evidence and explicit release decisions. |
| Release SBOM and license report | Package and deployed image inventory, vulnerability/secret scan evidence, license decisions, third-party notices and exact release image digest. |
| `design/DECISIONS.md` and `docs/decisions/` | The design decisions D-01 to D-32, and short records for any later architecture change. |
| `screenshots/` | Current desktop and mobile screenshots of key member and staff workflows, using synthetic data. |
| Demonstration guide | Release-specific walkthrough of verified features. V1.0 includes onboarding, creation, discovery, following, conversation, profile, account/safety controls, community statistics and moderation. V2.0 adds notifications, bookmarks and advanced analytics. |

The prototype's documentation provides starting context for the rewritten documentation and regression tests. Preserve useful technical explanations and replace stale setup, seeded login details and manual demonstration copy with verified product-oriented documentation.

### Git and release structure

- Establish a local Git repository with a complete ignore policy and a safe initial commit. Inspect tracked files for secrets, database data, unnecessary binaries, and sensitive screenshots.
- Make coherent commits per migration, security feature, tested domain feature, interface improvement, and operational change. Keep migration history and package lockfile under version control.
- Add a changelog and release notes describing behavioral and API changes, migration requirements, verification results, and any known constraints.
- Use meaningful `v1.0.0` and `v2.0.0` release tags after the corresponding acceptance checks and independent review pass. Publish source and a demo only to an authorized repository and hosting destination, with applicable asset and dependency licensing information.

## 14. Implementation order and release milestones

| Milestone | V1.0 work package | V2.0 extension | Required completion evidence |
| --- | --- | --- | --- |
| M0 — Baseline | Preserve private source/data, reproduce the original build, run the supported-stack feasibility proof, characterize original behavior and defects, establish test/Git foundation and threat model. | Use verified V1.0 as the new reference baseline. | Reproduced isolated baseline, passing integrated target-stack proof, safe test database, core scenarios and initial security scope. |
| M1 — Security | Credentials, sessions, MFA, recovery, authorization, validation, rate limits, supported packages and ASVS mapping. | Reassess added attack surfaces and dependency/security controls. | Green core security and regression suite, fresh hashed fixture credentials, safe API responses and traceable ASVS evidence. |
| M2 — Architecture | TypeScript, services, cursor API contracts, private PostgreSQL import rehearsal, fresh hosted data and object storage. | Incremental migrations/contracts for advanced slices. | Type/lint/build success, verified data transfer, paginated core APIs and PostgreSQL integration/security concurrency tests for converted services. |
| M3 — Product UX | Design system, responsive core views, accessible onboarding, themes and existing social journeys. | Extend original components through each advanced feature slice. | Device/browser matrix, accessibility report and verified core journeys. |
| M4 — Product functionality | Account lifecycle/export/deletion, retention, block/mute, reporting, essential staff moderation and the existing stats. | Post editing, bookmarks, community filters, advanced search, real-time notifications/preferences, advanced analytics and expanded moderation. | Slice-specific E2E and integration tests, concurrency, privacy and permission evidence. |
| M5 — Performance | Core workload baseline, validate implemented cursor behavior, indexes and measured optimization of bottlenecks. | Repeat core measures, optimize advanced features and verify greater concurrency/multi-instance scenarios. | Reproducible benchmark results and data integrity/authorization under load. |
| M6 — Deployment | Reproducible containers/CI, approved restricted hosting, invite/budget/usage controls, essential observability, backup and privacy-aware recovery. | Verify multi-instance operations, enhanced monitoring, recovery and advanced workload consumption. | Staged HTTPS smoke suite, fixed/variable cost worksheet, tested automatic restrictions, fault injection, key recovery, point-in-time restore with journal replay, rollback drill, operational evidence. |
| M7 — Release | V1.0 documentation, screenshots, versioned release candidate, independent review and human usability study, fixes/retests and authorized publication. | V2.0 documentation, repeated independent verification and targeted usability study. | Completed release-specific acceptance checklist, independent and usability reports, traceable SBOM/scan evidence, explicit release decision and authorized tag/publication. |

The detailed design (section 10) breaks these milestones into work packages WP0–WP22 with dependencies, deliverables, exit criteria and estimates (D-19, D-29): 100 ideal days for V1.0 and 30 for V2.0 for one developer, 120 and 36 with a 20% contingency. At about 20 focused hours a week, V1.0 takes roughly 48 weeks.

**Execution sequence**

1. Complete M0 → M1 → M2 → M3 → M4 (V1.0 scope).
2. Complete M5 → M6 → M7 for V1.0, including independent verification, human usability testing and the release decision, and release `v1.0.0` after acceptance.
3. Starting from that verified release, deliver V2.0 in individually complete feature slices, reapplying relevant M1–M3 security, architecture and UI checks as each slice is implemented.
4. Complete V2.0's M4–M7 verification, measured optimization, deployment drills, targeted human usability testing and independent review, then release `v2.0.0` after acceptance. Localization is outside V2.0 (D-31).

Regression tests, ASVS evidence, documentation, CI scaffolding, accessibility and cursor pagination begin early as corresponding features change. Each milestone closes with release-specific evidence before dependent work proceeds. The V1.0 release decision is based on the V1.0 checklist, so completed core work can ship independently of advanced feature delivery. Freeze this agreed scope at implementation start and defer additional major feature ideas to a later scope decision.

### Independent release verification

Arrange a separate reviewer for both release candidates. This may be an independent engineer or a dedicated review agent acting independently from the implementation work. Provide the exact candidate commit/image, authorized test repository and staged application access, documentation, sanitized evidence, synthetic accounts for each role, and the pinned ASVS matrix. The reviewer uses a fresh isolated checkout and reports findings, discrepancies and evidence without modifying the implementation.

| Independent check | Required result |
| --- | --- |
| Clean checkout and reproducibility | Independently install dependencies, configure documented environment values, start required services, apply migrations, initialize fresh synthetic data, build and run the application. Record command output, version and environment. |
| Test reproduction | Execute documented lint, type, unit, integration, E2E and relevant security suites, including controlled concurrent security cases on the final PostgreSQL implementation. Confirm original-feature regressions and release-specific acceptance tests. |
| Security and ASVS | Independently inspect authorization, credential/MFA/session lifecycle and recovery, data exposure, request validation, secret handling, dependency inventory/licenses/vulnerabilities, and actual deployment configuration. Validate applicability, test coverage and evidence for each ASVS row and explicitly record discrepancies and residual risks. |
| Privacy and member safety | Attempt unauthorized access to exports and private fields, inspect deactivation/deletion, retention and media cleanup, exercise block/mute routes and staff boundaries, and verify restore-time deletion reconciliation. |
| Performance | Reproduce the documented release benchmark with the pinned seed and recorded environment. Compare latency, throughput, payload and correctness results, and explain differences in conditions. Verify the advanced multi-instance scenarios for V2.0. |
| Deployed application and operations | Test the restricted HTTPS staging deployment, user journeys, accessible mobile and desktop use, invite/quota and proactive budget controls, health/monitoring, data persistence, and independently observe or reproduce safe dependency-outage, key recovery, journal replay, restore and rollback drills. |
| Human usability evidence | Verify independently observed task completion, difficulties, mistakes and retests from three to five authorized unfamiliar human participants for V1.0, with targeted follow-up for V2.0. |
| Release artifacts | Verify setup instructions, API documentation, screenshots, demo data, tag/commit correspondence, image digest, SBOM/license and scan reports, and public-facing content suitability. |

Produce `docs/verification/v1.0.0-review.md` and `docs/verification/v2.0.0-review.md` with reviewer identity/role, scope, commit/image digest, environment, date, commands, expected/observed results, ASVS matrix findings, benchmark values and reproducible discrepancies. The implementing party addresses release-blocking findings in a new candidate. The independent reviewer reruns affected checks and records the final disposition. A release receives verified status when its applicable verification evidence and release criteria are complete. Any unavailable or unresolved verification remains visibly pending.

### Release decision policy

Apply the following go/no-go policy independently to the exact V1.0 and V2.0 release candidates before creating the release tag or opening the verified demo. Classify findings by severity, actual affected functionality and impact on the deployed scope. The independent reviewer verifies the classification and evidence.

| Finding or verification state | Release decision |
| --- | --- |
| Unresolved applicable Critical finding, including security, privacy, data integrity, or critical product/operational failure | Automatic rejection. Correct the finding and independently verify the fix. |
| Unresolved applicable High-severity security finding, especially authentication, authorization, credentials/secrets, privacy, safety or data integrity, or a High-severity finding in an essential product or recovery function | Automatic rejection. Validate and remedy the applicable risk before release. |
| Failed essential regression or acceptance test | Automatic rejection. This includes core journeys, protected APIs, account/security/lifecycle controls, concurrent integrity and quota behavior, safe recovery, required build/migration/test checks, and the release-specific essential feature scope. |
| Missing required verification outcomes or applicable ASVS evidence, untriaged security findings, failed privacy-aware restore/recovery, unapproved spending exposure, inaccessible required emergency controls, or missing independent/human verification | Automatic rejection until the required evidence is complete and material defects are resolved. |
| Lower-severity finding outside the essential/blocking rules above | Release is possible only with a documented impact and reproduction, verified mitigations, remediation owner and deadline, independent reviewer concurrence, and explicit approval from the project owner for that exact candidate. |

Include a decision record with the candidate commit/image, classification, each open finding and its evidence, test status, recovery and budget evidence, reviewer results, any permitted lower-risk acceptance, and the owner's release approval. Automatic rejection conditions require a corrected candidate and affected checks to be rerun. Record pending or unmet applicable ASVS requirements honestly. An ASVS Level 2 claim requires independently verified satisfaction of every applicable Level 1 and Level 2 requirement in the declared scope, with reviewed inapplicability and permitted-control rationale as described in Section 6. Release acceptance of a lower-severity finding does not establish satisfaction of an unmet ASVS requirement.

The two release checklists below, CI results, independent review, human usability report and recorded decision together determine whether the candidate is eligible for publication.

### Owner decisions before the hosted release

- Confirm the working product's name and identity, and whether any member content should eventually be guest-visible.
- Choose the authorized repository, hosting and storage/email providers, region, actual budget and domain. Approve the fixed/variable cost worksheet, verified provider limits and remaining uncapped expense exposure. Local implementation and reproducible infrastructure can proceed independently of these choices.
- Approve the fresh synthetic dataset and controlled invitation audience for the hosted demonstration and any public images/source assets. The supplied legacy database is used privately for rehearsal.
- Review the design defaults for MFA and recovery (D-02, D-03, D-21), sessions (D-05), moderation, account lifecycle, retention and the restore window (D-10), and the treatment of legacy archives, before enabling real user access. Each default can be changed through the decision register.
- Name who signs off a restore (the owner, or an administrator acting for the owner) and who may approve read-only reopening after a failed journal verification (D-10).
- Arrange the independent reviewer and three to five authorized unfamiliar human usability testers. Authorize their limited test/staging access and any observation/recording arrangements.

## 15. Final definition of done

### V1.0 release gate — Secure professional application

- [ ] Reproduce the original build and core baseline in an isolated permitted environment and record the outcome before major upgrades.
- [ ] Complete the isolated supported-stack feasibility proof for production build, PostgreSQL connectivity/migrations, Argon2id, image processing, Docker execution and browser automation, and record passing integrated results before major implementation upgrades.
- [ ] Every baseline social feature in Section 5 passes its regression test in the browser and through the relevant API.
- [ ] The credential migration rehearsal invalidates old demo credentials and uses fresh Argon2id hashes. Active passwords are Argon2id hashes and session cookies have the required protections.
- [ ] Email verification, MFA and factor recovery, password reset, logout, expiry, session revocation, throttling, and account recovery pass success and failure tests.
- [ ] The complete endpoint permission matrix passes direct authorization tests. Protected operations resolve actor identity from the verified server session.
- [ ] The dedicated concurrent security matrix passes on the final PostgreSQL implementation, including block versus interaction, revocation versus sensitive operation, deletion versus upload/export, and simultaneous quota consumption across independent application processes.
- [ ] Public response schemas, logs, test artifacts, source files and published screenshots exclude private credentials and unauthorized personal data.
- [ ] Threat model, data classification and the applicable ASVS 5.0.0 verification matrix have requirement-linked implementation and test evidence. Release-blocking security findings are resolved and applicable deviations are documented and independently reviewed.
- [ ] Record an ASVS Level 2 achievement only with independently verified evidence of satisfaction for all applicable Level 1/2 requirements in the declared scope and reviewed applicability/allowed-control rationale. Otherwise report the actual verification status.
- [ ] All relevant dependencies are on maintained security-patched versions, release-blocking vulnerabilities are resolved, and the package/runtime SBOM, dependency and asset license review, secret scans and image scan are recorded.
- [ ] Strict TypeScript, lint, unit tests, integration tests, browser tests, security tests and the production build pass in CI.
- [ ] Clean PostgreSQL migrations work from an empty database, the private legacy-data rehearsal preserves verified records, relationships and media, and hosted demo accounts are freshly provisioned through controlled access.
- [ ] Uploads are validated server-side, use object storage, and pass ownership, persistence and failure-recovery tests.
- [ ] Original branding and accessible light/dark interfaces work on mobile, tablet and desktop with keyboard and screen-reader verification.
- [ ] The independent human usability study with three to five authorized unfamiliar testers records task completion, difficulties, mistakes, improvements and affected retests. Essential journey blockers and material security/privacy misunderstandings are resolved.
- [ ] Account data export, voluntary deactivation/reactivation, deletion/cancellation/finalization, media cleanup, retention expiration, and restore-time deletion reconciliation pass success, negative and failure-retry tests.
- [ ] Member block/mute controls, reporting, essential roles/moderation, and the eight original community metrics pass their end-to-end and visibility tests.
- [ ] Paginated core queries and optimization have measured results on a documented realistic workload. Response/browser performance, concurrency behavior, and any justified target changes are recorded.
- [ ] A reproducible Docker build runs against the intended PostgreSQL and storage configuration. The restricted demonstration environment works over HTTPS.
- [ ] The approved budget, fixed expenses, variable-resource maxima, provider-enforced limits and uncapped expense exposure are recorded. Proactive spending restrictions, invitations, per-user/global quotas, emergency controls, health checks, monitoring and alerting are successfully verified.
- [ ] Dependency-outage drills verify fail-safe database, email, encryption-key, administrative-control, quota and storage behavior. The broken-journal-chain restoration scenario keeps the restored instance behind the maintenance page until the owner decides (D-10). Key recovery/rotation, media reconciliation, persistence, safe backup restoration and application rollback are verified.
- [ ] The README, architecture and database diagrams, REST API documentation, test evidence, performance report, deployment/recovery guides, screenshots and demo walkthrough are current and sufficient for another developer.
- [ ] Independent clean-checkout, application-security, privacy/safety, performance and staged-deployment verification is complete. Findings and retests are documented against the candidate commit.
- [ ] The explicit release decision policy passes. Automatic rejection conditions are resolved and any permitted lower-severity accepted findings have independent reviewer concurrence, documented remediation and the owner's explicit approval for the candidate.
- [ ] Safe Git history, migrations, dependency lockfile, release record, `v1.0.0` tag and authorized publication are complete.

### V2.0 release gate — Advanced community platform and operational maturity

- [ ] Repeat and independently verify all applicable V1.0 gates against the new release.
- [ ] Post editing, bookmarks, advanced search, meaningful feed filters, real-time notifications and notification preferences, expanded moderation and genuine personal/community analytics pass their feature slice tests and end-to-end verification.
- [ ] V2.0 interactions respect block/mute and account/moderation visibility, field-level privacy, account lifecycle/retention, media access, report permissions and quota/emergency controls.
- [ ] The V1.0 benchmark comparison, advanced-feature load and multi-instance notification/reconnect tests have reproducible measured results.
- [ ] Enhanced observability, cost controls, multi-instance recovery and privacy-aware backup restoration/rollback are successfully rehearsed.
- [ ] Updated ASVS evidence, security and dependency checks, SBOM/license records, CI, documentation, screenshots, demonstration, targeted human usability testing and independent review pass for the V2.0 scope.
- [ ] The release-specific verification report, corrective/retest evidence, explicit release decision, exact candidate image, `v2.0.0` tag and authorized publication are complete.

Each release record will identify the exact commit and container image, dependency versions and SBOM, migration state, executed commands, test outcomes, ASVS applicability/results, measured performance, hosted smoke results, underlying budget and quota settings, backup/restore drill result, and independent findings and retests. Readiness claims for either release will be tied to that evidence.

