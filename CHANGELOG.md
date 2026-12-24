# Changelog

All notable changes to Mingrove are recorded here, newest first. The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/); the version in `package.json` matches the latest release here (`npm run docs:check` compares them). Problems are numbered P-xxx in the [problem log](docs/problems/LOG.md) and decisions D-xx or I-xx in the [decision record](design/DECISIONS.md). The entries before 23 December 2026 were written that day from the commits and documents; nothing earlier than the design review was dated, so the original project has no date.

## [Unreleased]

The [principles](PRINCIPLES.md) applied to every part of the project (D-35).

### Added

- Moderation notices: members are emailed when staff hide or restore their post or reply, or suspend or reinstate their account, with the reason staff recorded and without naming the moderator or any reporter (D-36, P-024).
- `PRINCIPLES.md`: the owner's nine principles and the mechanisms that apply them to each part of the project.
- The [problem log](docs/problems/LOG.md): every problem since the design review, with its root cause, fix and guard; repeats are counted.
- This changelog.
- Measures counted from the repository, with budgets that fail CI and a history from the first commit (`npm run metrics`, [scorecard](docs/metrics/scorecard.md), D-35).
- Document checks in CI (`npm run docs:check`): decision fields and references, problem log fields, workflow branches, the architecture figure's counts and intervals against the code, retired colours and links between documents (P-021, P-023, P-027, P-035).
- Accessibility checks of every page layout in dark desktop, tablet and phone views (`tests/e2e/views.spec.ts`, P-018, P-019).
- A CI job that runs the README's Docker stack on arm64, as an Apple-silicon Mac does (D-38, P-026).
- A pull-request template that walks the problem loop, and a problem report form for GitHub issues.
- A dated [principles review](docs/review/principles-review-2026-12-23.md) that sizes every part of the project against its need.
- Decisions D-33 to D-43 (revision 4 of the decision record).
- The MIT licence (D-41).
- A captioned walkthrough in the README, recorded from the synthetic data by `npm run walkthrough`: every main feature, staff tools, both themes and a phone, with an original demo photo (`tests/e2e/fixtures/low-tide.jpg`).
- An end-to-end test that every page can be reached by following links (P-040).

### Changed

- Resolving or dismissing a report needs a note that says why (D-37, P-025; contract `1.0.0-design.4`).
- The contract calls `POST /api/auth/register` "Create an account" and says when an invitation is needed; it is now `1.0.0-design.5` (P-036).
- The README is written for readers of a personal project: an Engineering section links the evidence for security, tests, CI and performance, and the credits name the licence (D-41).
- Staff forms say who reads a reason: the member for hides and suspensions, the audit log for everything.
- Every decision records the alternatives that lost (**Why not**) and when to look again (**Revisit if**); entries without a **Why** got one.
- The status page lists every known limitation and open problem, and points to the scorecard instead of copying test counts.
- An incident now ends with a problem-log entry: root cause and guard.
- `npm run check` also runs the document check.
- Mingrove is a personal project from 23 December 2026; the README and the status page say so.
- The merged `implementation` branch was deleted; `main` is the only branch (D-34).
- The architecture figure shows member notices in the moderation module and the email service (D-36).
- The architecture figure looks like the interface: its colours come from the interface's tokens, its text is set in Instrument Sans and Bricolage Grotesque, and its cards, badges and chips are drawn like the interface's components (D-42).
- The public repository starts a fresh history on 23 December 2026; the development history before it stays private (D-40).
- The security policy points to GitHub's private vulnerability reporting and says that only `main` receives fixes (P-039).
- The public repository moved to a new `mingrove` on 24 December 2026: the same commits, files, messages and dates, each authored by the owner. The README's credits say how Claude Code was used, and the previous public repository stays private as `mingrove-old` (D-43).

### Removed

- The original prototype's notes and screenshots, its as-built design document, the archived design revision 1 and the scripts that characterised the prototype. They stay in the private development history (D-40).

### Fixed

- Members could not reach their own activity trends from the app; their profile now links to them (P-040).
- The audit log named each target's kind twice, as in "invite invite:…" (P-041).
- A unit test used the owner's real email address; tests now use reserved example domains only, and a check enforces it (P-038).
- The security policy promised fixes to a hosted release that does not exist and named no way to report privately (P-039).
- The favicon's mark used a colour retired with the redesign (P-028).
- The "Tidewater" decision (I-15) gave control-border contrast figures that mixed two surfaces (P-023).
- The README's Docker stack now runs on arm64 as well, proven by its new CI job (P-014, P-026).
- Image builds no longer log the OpenSSL warning that once announced a real failure, and fail if it returns (P-032).
- End-to-end sign-in follows the server, so a retry after an unconfirmed enrollment works, and enrollment avoids the last seconds of a code's 30-second step (P-033).
- A click on a Discover search result could be lost on a slow connection: the delayed address update cancelled the navigation (P-034).
- The original app's design document linked to 33 files the rebuild removed; the links now open the baseline commit (P-035).
- The staff invitations page scrolled sideways on phones: a hidden table label escaped its scroll region (P-031).
- The README called Mingrove invitation-based, although registration is open by default (P-030).
- The controls page, the contract, the provisioning command and the README still tied new accounts to invitations, or to the administrator's choice; pausing Registration stops every new account, invited or not (P-036).
- Activity trends explained their charts with internal event names, and "New followers" claimed more than it counts (P-037).
- The upgrade plan's starting colours read as current; they are marked as superseded.

## [2.0.0] - 2026-12-22

Mingrove V1.0 and V2.0, built from the design set and merged into `main` in pull request #1. V1.0 was not released on its own. The [status page](docs/progress/STATUS.md) maps each work package to its evidence. At that commit `package.json` still said 1.0.0; it says 2.0.0 from 23 December, so that the package version and this changelog agree.

### Added

- V1.0 (WP0–WP16): PostgreSQL 17 with Prisma 7; email verification, Argon2id passwords with breached-password screening, mandatory authenticator codes, recovery codes and lost-factor recovery; server-side sessions; the API of the OpenAPI contract with every response validated in tests; feeds, posts, replies, likes, follows, profiles and people search; private media with re-encoding; blocks and mutes; reports, moderation, suspension, roles, audit log, invitations and feature controls; account deactivation, deletion and ZIP exports; the privacy journal with hash-chained shipping and privacy-aware restore; community statistics; the legacy import; containers, CI, the ASVS 5.0 matrix and operations runbooks.
- V2.0 (WP17–WP22): post editing, bookmarks, notifications with live delivery over server-sent events, post search, personal and staff trends, and the in-review moderation state.
- The "Tidewater" visual design, built into the app in light and dark (I-15).
- The expanded architecture figure, as built.
- Performance evidence: every p95 target met at 25 and 50 virtual users.

### Changed

- Implementation findings I-01 to I-15 corrected or completed the design (decision record, revision 3).
- Mingrove has no hosted deployment; the reference deployment stays built and tested in CI (D-33).

### Fixed

- Problems P-002 to P-022, found while building, each with its guard ([problem log](docs/problems/LOG.md)). The fix for P-014 (building on Apple silicon) is unproven until the arm64 CI job passes.

### Security

- High-severity advisories in the Prisma CLI's dependencies patched with overrides (P-004).

## [Design revision 2] - 2026-12-21

### Changed

- Design revision 2 after the independent design review: decisions D-01 to D-32, the OpenAPI contract, the schemas and the validation harness (P-001). Revision 1 is kept in the private development history (D-40).

## [Design revision 1] - 2026-12-21

### Added

- The upgrade design, revision 1: roadmap, detailed design, existing-system design and schemas, reviewed the same day.

## [Prototype]

### Added

- The original prototype: a Next.js app with SQLite, a repository layer and a session kept in the browser; registration, sign-in, posts, comments, likes, follows, profiles and the statistics page. Its code and notes are kept in the private development history (D-40).
