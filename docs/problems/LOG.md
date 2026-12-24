# Problem log

Every problem found in Mingrove since the independent design review, with its root cause and the guard that keeps it from coming back ([PRINCIPLES.md](../../PRINCIPLES.md), "Problems: the loop"). Nothing is removed. A problem that comes back gets a new entry that names the earlier one, so repeats stay countable.

The entries for problems found before 23 December 2026 were written that day from the commits, the decision record and the review; each date is when the problem was found. Problems in the design canvas (an artifact outside this repository) before that day were fixed in its versions and not written down; from now on they are logged here too. The public repository's history starts on 23 December 2026, so commit hashes, CI runs and files named in entries before then refer to the private development history (D-40).

## How to add an entry

1. Take the next number. The title says what went wrong, not who did it: describe systems and steps (blameless, as in Google's SRE practice).
2. Fill every field. **Caught at** is one of: Design review, Local tests, CI, Review before merge, After merge. **Guard** starts with Automated (a test or check that fails if the mistake returns), Process (a step a person must take) or None. **Status** is Open or Closed with a date. **Repeat** is only for a problem seen before.
3. Close a problem only with a guard. Prefer an automated guard; a process guard says why automation doesn't fit.
4. Add the problem to the index and, if it changed the product, to `CHANGELOG.md`.

`npm run docs:check` (CI) enforces the fields and the numbering; `npm run metrics` counts open problems, guards, repeats and where problems were caught.

## Index

| ID | Problem | Caught at | Status |
| --- | --- | --- | --- |
| P-001 | The upgrade design (revision 1) left 28 problems and 21 decisions open | Design review | Closed |
| P-002 | The API contract rejected the responses it described | Local tests | Closed |
| P-003 | Pages answered any HTTP method | Review before merge | Closed |
| P-004 | High-severity advisories in the Prisma CLI's dependencies | CI | Closed |
| P-005 | The two migration paths never compared equal | CI | Closed |
| P-006 | The secret scan flagged two lines of prose | CI | Closed |
| P-007 | An end-to-end test failed on its retry | CI | Closed |
| P-008 | The migration image could not run its schema engine | CI | Closed |
| P-009 | The image job ran out of disk | CI | Closed |
| P-010 | Deactivating an account could land on the sign-in page | CI | Closed |
| P-011 | The lifecycle tests failed on their retry | CI | Closed |
| P-012 | The README's Docker commands had never been run | Review before merge | Closed |
| P-013 | Empty settings in a copied `.env` overrode the defaults | Review before merge | Closed |
| P-014 | The migration image refused to build on Apple silicon | Review before merge | Closed |
| P-015 | The local worker could never ship the privacy journal | CI | Closed |
| P-016 | Live notifications were held back by compression | Local tests | Closed |
| P-017 | Generated benchmark session tokens were committed | Review before merge | Closed |
| P-018 | Two accessibility failures only tablets and phones showed | Local tests | Closed |
| P-019 | The brand name disappeared on phones | Review before merge | Closed |
| P-020 | Interface text claimed more than the data supports | Review before merge | Closed |
| P-021 | The favicon kept the retired green | Review before merge | Closed |
| P-022 | The architecture figure had colliding labels and a wrong tag | Review before merge | Closed |
| P-023 | Facts copied into several documents drifted apart | After merge | Closed |
| P-024 | Members were not told when staff acted on their content or account | After merge | Closed |
| P-025 | Reports could be resolved or dismissed without a reason | After merge | Closed |
| P-026 | The arm64 stack, the way a Mac runs Mingrove, was never built | After merge | Closed |
| P-027 | No record of problems, rejected alternatives, changes or measures over time | After merge | Closed |
| P-028 | The favicon's mark still used a retired colour | After merge | Closed |
| P-029 | Three ASVS Level 2 requirements are not met by the reference deployment | Review before merge | Open |
| P-030 | The README still called Mingrove invitation-based | After merge | Closed |
| P-031 | The invitations page scrolled sideways on phones | After merge | Closed |
| P-032 | Every image build logged the OpenSSL warning that once announced a real failure | After merge | Closed |
| P-033 | A sign-in helper trusted its own notes over the server, so a retry failed | After merge | Closed |
| P-034 | A click on a Discover result could be lost on a slow connection | After merge | Closed |
| P-035 | The original app's design linked to 33 files the rebuild had removed | After merge | Closed |
| P-036 | The claim that new accounts need an invitation came back in other words | After merge | Closed |
| P-037 | Activity trends explained themselves with internal event names | After merge | Closed |
| P-038 | A unit test used the owner's real email address | After merge | Closed |
| P-039 | The security policy promised a hosted release and named no way to report privately | After merge | Closed |
| P-040 | Members could not reach their own activity trends | After merge | Closed |
| P-041 | The audit log named each target's kind twice | After merge | Closed |
| P-042 | Tests assumed that every id in a URL is a number | After merge | Closed |

## Entries

### P-001 — The upgrade design (revision 1) left 28 problems and 21 decisions open

- **Found:** 2026-12-21
- **Area:** Design
- **Caught at:** Design review
- **Symptom:** The independent review of revision 1 found no critical problems but 7 high (among them unspecified transaction isolation that let a follow survive a block, unlimited second-factor attempts, no lost-factor recovery, a privacy restore that could block service), 13 medium and 8 low, plus 21 open decisions. The review (not published), sections "High-priority findings" to "Missing design details".
- **Root cause:** The design was written and checked by reading, without experiments: isolation, clocks and media cleanup were only exposed by running them (review experiments E1–E5). Scope had no effort estimate, so heavy mechanisms went unchallenged.
- **Fix:** Design revision 2 (21 December): decisions D-01 to D-32, the OpenAPI contract and the validation harness. Revision 1 is archived in `design/archive/rev1-2026-12-21/` (in the private development history since 23 December, D-40).
- **Guard:** Automated: the validation harness (`design/validation`, checks 1–19) reproduces each experiment-backed finding; the implementation's tests cover the rest (ASVS matrix). Process: a design change updates `design/DECISIONS.md` with why, why not and when to revisit.
- **Status:** Closed 2026-12-21

### P-002 — The API contract rejected the responses it described

- **Found:** 2026-12-22
- **Area:** API contract
- **Caught at:** Local tests
- **Symptom:** Integration tests that validate every response failed on valid responses: `allOf` over closed objects rejected every instance, operations lacked `VALIDATION_ERROR`, "repeat returns the open item" answers had no `200`, and an empty search page matched two `oneOf` branches (I-01).
- **Root cause:** The revision-2 contract was generated and linted but never used to validate a real response. Why: the validation harness tested the database and services, not the HTTP contract. Why: contract tests were planned for implementation, not for the design.
- **Fix:** Contract revision 3 (`1.0.0-design.3`), commit 3bba9e2 and later; I-01.
- **Guard:** Automated: every integration-test response is validated against the contract (`tests/setup/contract.ts`); `npm run contract -- --check` in CI.
- **Status:** Closed 2026-12-22

### P-003 — Pages answered any HTTP method

- **Found:** 2026-12-22
- **Area:** Security
- **Caught at:** Review before merge
- **Symptom:** `PUT /login` returned the page and `TRACE` failed with 500 (I-09).
- **Root cause:** Next.js renders a page for any method, and nothing in the design or tests stated which methods pages accept.
- **Fix:** The page proxy answers 405 with `Allow: GET, HEAD`; I-09.
- **Guard:** Automated: `tests/e2e/auth.spec.ts` checks 405 for other methods on pages and API routes.
- **Status:** Closed 2026-12-22

### P-004 — High-severity advisories in the Prisma CLI's dependencies

- **Found:** 2026-12-22
- **Area:** Supply chain
- **Caught at:** CI
- **Symptom:** `npm audit` reported four high-severity findings, all in the Prisma 7.10.1 CLI's own dependencies (mysql2 GHSA-f763-mv98-7rv9, effect GHSA-7589-6fvf-x4pw).
- **Root cause:** A transitive dependency of a pinned tool, with no newer Prisma 7 release that fixes it.
- **Fix:** `package.json` overrides pin the patched versions (commit 5feb2f4); recorded in `SECURITY.md`.
- **Guard:** Automated: `npm audit` on every CI run (critical findings block; the full report is kept as release evidence); Trivy scans the image.
- **Status:** Closed 2026-12-22

### P-005 — The two migration paths never compared equal

- **Found:** 2026-12-22
- **Area:** CI
- **Caught at:** CI
- **Symptom:** The check that both migration paths build the same schema always failed.
- **Root cause:** `pg_dump` 17.6 and later writes `\restrict` and `\unrestrict` lines with a random key per dump (a security fix), so two dumps of identical schemas differ.
- **Fix:** The comparison filters those lines; the remaining 2,595 lines were already identical (commit 2b90563).
- **Guard:** Automated: the CI step itself; any other difference still fails it.
- **Status:** Closed 2026-12-22

### P-006 — The secret scan flagged two lines of prose

- **Found:** 2026-12-22
- **Area:** CI
- **Caught at:** CI
- **Symptom:** gitleaks failed the build on two lines of prose in the upgrade plan's data-model table, which describe how account tokens are stored. (On 23 December, quoting those words in this entry set the scan off again; the local scan caught it before the commit, so the entry describes them instead.)
- **Root cause:** A generic secret rule matches prose that resembles a key assignment.
- **Fix:** `.gitleaksignore` lists those two fingerprints only, and the scan prints redacted findings (commit 2b90563).
- **Guard:** Automated: the full-history secret scan runs on every CI run; any new finding fails it and must be reviewed.
- **Status:** Closed 2026-12-22

### P-007 — An end-to-end test failed on its retry

- **Found:** 2026-12-22
- **Area:** Tests
- **Caught at:** CI
- **Symptom:** The code-reuse test enrolled a member's authenticator; when CI retried it after an unrelated failure, enrollment had already happened and the test failed again.
- **Root cause:** The test assumed a fresh account, but the seeded accounts keep their state between attempts.
- **Fix:** The test signs in with `signIn`, which enrolls only when the member has not enrolled yet (commit 2b90563).
- **Guard:** Process: end-to-end tests start from whatever state a failed attempt left and use `signIn`; CI retries once, so a test that is not retry-safe fails visibly. The enrollment test in `auth.spec.ts` is the one deliberate exception. (23 December: this guard did not hold; see P-011 and P-033, which made it automated.)
- **Status:** Closed 2026-12-22

### P-008 — The migration image could not run its schema engine

- **Found:** 2026-12-22
- **Area:** Build
- **Caught at:** CI
- **Symptom:** The first CI build log showed Prisma selecting the OpenSSL 1.1 schema engine, which cannot load on Debian bookworm: `prisma migrate deploy` would have failed at the first release and in `docker compose up` (I-13).
- **Root cause:** The slim Node.js base image has no system OpenSSL, so Prisma could not detect a libssl version and fell back.
- **Fix:** The `migrate` target installs `openssl` and fails the build unless an OpenSSL 3 engine is selected (commit 4464916).
- **Guard:** Automated: the build-time engine check, and `scripts/ci/image-smoke.sh` starts all three images as production does on every CI run.
- **Status:** Closed 2026-12-22

### P-009 — The image job ran out of disk

- **Found:** 2026-12-22
- **Area:** CI
- **Caught at:** CI
- **Symptom:** The image job failed while exporting images for the SBOM scan.
- **Root cause:** A hosted runner has 14 GB of disk; three images were stored twice (in the build cache and as exported tarballs) next to preinstalled toolchains.
- **Fix:** The job removes unused toolchains and builds with the docker driver, so each image is stored once (commit 4464916).
- **Guard:** Automated: the job prints free disk before and after cleanup, and fails loudly if space runs out again.
- **Status:** Closed 2026-12-22

### P-010 — Deactivating an account could land on the sign-in page

- **Found:** 2026-12-22
- **Area:** Web client
- **Caught at:** CI
- **Symptom:** The deactivation test landed on `/login?next=/account/privacy` instead of the deactivation confirmation.
- **Root cause:** Two code paths decided where a member goes after deactivating: a request already in flight failed with 401, and the auth-error listener's redirect replaced `leave()`'s navigation.
- **Fix:** The listener stands down while `leave()` runs (commit a971522).
- **Guard:** Automated: an end-to-end test reproduces the race deterministically with route interception (it fails on the old code with the URL CI showed).
- **Status:** Closed 2026-12-22

### P-011 — The lifecycle tests failed on their retry

- **Found:** 2026-12-22
- **Area:** Tests
- **Caught at:** CI
- **Repeat:** Repeat of P-007 (second time)
- **Symptom:** After the race in P-010 failed a run, the retried lifecycle tests found the account already deactivated and failed again.
- **Root cause:** The rule from P-007 had been applied to one test, not to every test that changes an account's state. Why: the rule lived in a commit message and a code comment, not in a place every test author reads.
- **Fix:** Both lifecycle tests start from whatever state a failed attempt left (commit a971522).
- **Guard:** Process: the rule is now written in `TESTING.md` and the pull-request template asks for the guard; CI's single retry exposes any test that is not retry-safe. (23 December: the mistake came back a third time, P-033, which added an automated guard.)
- **Status:** Closed 2026-12-22

### P-012 — The README's Docker commands had never been run

- **Found:** 2026-12-22
- **Area:** Developer experience
- **Caught at:** Review before merge
- **Symptom:** With hosting dropped, the README's Docker commands became the way to run Mingrove, and they had never run end to end. `npm run env:keys >> .env` also appended npm's script banner to `.env`.
- **Root cause:** Documentation commands were written, not executed; nothing tied the README to a test.
- **Fix:** The README runs the key generator with `node` directly, and the stack starts detached (commit 4f316b2).
- **Guard:** Automated: `scripts/ci/local-stack.sh` extracts the README's commands, runs them exactly as written on a clean runner, then signs in, resets a password by email and checks journal shipping.
- **Status:** Closed 2026-12-22

### P-013 — Empty settings in a copied `.env` overrode the defaults

- **Found:** 2026-12-22
- **Area:** Configuration
- **Caught at:** Review before merge
- **Symptom:** A copied `.env.example` sets optional settings to empty strings, and `"" ?? fallback` keeps the empty value: the privacy journal would have signed uploads with an empty access key.
- **Root cause:** The configuration treated "set to empty" as a value. Docker Compose and copied examples produce empty strings, which unit tests had not tried.
- **Fix:** Empty values count as unset (commit 4f316b2).
- **Guard:** Automated: `tests/unit/config.test.ts` ("treats empty values as unset", "reports an empty required key as missing").
- **Status:** Closed 2026-12-22

### P-014 — The migration image refused to build on Apple silicon

- **Found:** 2026-12-22
- **Area:** Build
- **Caught at:** Review before merge
- **Symptom:** The engine check added for P-008 accepted only the x86-64 engine name, so `docker compose up --build` would fail on an Apple-silicon Mac.
- **Root cause:** The check was written for the CI architecture only. Why: every CI job runs on x86-64, so nothing exercised arm64.
- **Fix:** The check accepts any OpenSSL 3 build (commit 4f316b2). The fix was made by reading the code; it was not run on arm64 (see P-026).
- **Guard:** Automated: the CI job "Local Docker stack on arm64" builds and runs the stack on `ubuntu-24.04-arm` (added 23 December). Its first run (CI run 51238939285, commit ebc778f) built every image natively on aarch64 and passed every local-stack check.
- **Status:** Closed 2026-12-23

### P-015 — The local worker could never ship the privacy journal

- **Found:** 2026-12-22
- **Area:** Privacy
- **Caught at:** CI
- **Symptom:** On the local Docker stack the worker failed every 16 seconds with `InvalidRequest` (I-14).
- **Root cause:** The shipper always asked for object-lock retention, and the local SeaweedFS bucket has no object lock. The design assumed the hosted bucket everywhere.
- **Fix:** `JOURNAL_OBJECT_LOCK` decides whether uploads ask for retention; hosted environments refuse to start with it off (commit 9a79e11).
- **Guard:** Automated: unit test of the configuration rule, integration test of the retention request with the switch on and off, and the local-stack CI check that a journal segment reaches the bucket.
- **Status:** Closed 2026-12-22

### P-016 — Live notifications were held back by compression

- **Found:** 2026-12-22
- **Area:** Performance
- **Caught at:** Local tests
- **Symptom:** The notification-latency probe saw no events: `next start` compressed the server-sent event stream and held it until a buffer filled.
- **Root cause:** Streaming responses pass through the same compression as documents; nothing marked the stream as not to be transformed.
- **Fix:** The stream sends `Cache-Control: no-transform` and flushes each event; Caddy compresses only documents and JSON (commit b06345e).
- **Guard:** Automated: `tests/e2e/social.spec.ts` "live notifications reach the browser without buffering".
- **Status:** Closed 2026-12-22

### P-017 — Generated benchmark session tokens were committed

- **Found:** 2026-12-22
- **Area:** Repository hygiene
- **Caught at:** Review before merge
- **Symptom:** A generated file with session tokens for the disposable local benchmark database was in the repository.
- **Root cause:** The seed wrote its output inside the repository, and the path was not ignored.
- **Fix:** The file is git-ignored and untracked (commit 4791a37). The tokens were for a throwaway local database.
- **Guard:** Automated: `.gitignore` covers the path, and the full-history secret scan runs on every CI run.
- **Status:** Closed 2026-12-22

### P-018 — Two accessibility failures only tablets and phones showed

- **Found:** 2026-12-22
- **Area:** Accessibility
- **Caught at:** Local tests
- **Symptom:** On a 1024-pixel tablet the icon-rail brand link had no accessible name (its label was `display: none`), and on a phone the scrollable audit table could not take keyboard focus.
- **Root cause:** CI ran axe only on light desktop pages and one phone page. The sweep that found these was a one-off script outside the repository, so CI could not repeat it.
- **Fix:** Icon-rail labels are visually hidden instead of removed; table regions are focusable and named (commit 46194e0).
- **Guard:** Automated: `tests/e2e/views.spec.ts` runs axe on every page layout in dark desktop, tablet and phone views (added 23 December).
- **Status:** Closed 2026-12-23

### P-019 — The brand name disappeared on phones

- **Found:** 2026-12-22
- **Area:** Interface
- **Caught at:** Review before merge
- **Symptom:** The phone header showed the logo without "Mingrove".
- **Root cause:** A `.brand span` rule meant for the icon rail was not scoped to it.
- **Fix:** The rule is scoped to `.shell-nav` (commit 46194e0).
- **Guard:** Automated: `tests/e2e/views.spec.ts` checks that the phone header shows the brand name (added 23 December).
- **Status:** Closed 2026-12-23

### P-020 — Interface text claimed more than the data supports

- **Found:** 2026-12-22
- **Area:** Interface copy
- **Caught at:** Review before merge
- **Symptom:** The rail said "Community this week" over all-time statistics, and the sign-in panel said "Invitation-based" while registration is open.
- **Root cause:** Copy came from the design canvas, where it described an intended product, and was not checked against the API (D-12) or the configuration.
- **Fix:** "Community", and copy that matches open registration (commit 46194e0).
- **Guard:** Process: the pull-request template asks whether any text claims something the data, API or configuration does not guarantee. A test cannot judge what a sentence promises. (23 December: this guard did not hold; see P-030, P-036 and P-037. P-036 added an automated check for the invitation claim.)
- **Status:** Closed 2026-12-22

### P-021 — The favicon kept the retired green

- **Found:** 2026-12-22
- **Area:** Visual design
- **Caught at:** Review before merge
- **Symptom:** After the Tidewater redesign the browser tab still showed the old green tile.
- **Root cause:** The favicon carries colours as literals, outside the CSS tokens that the redesign replaced.
- **Fix:** The tile uses the Tidewater green (commit 2154ee9). The mark's light colour was missed; see P-028.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` fails if a retired colour appears in styles, components, pages, `public/` or the architecture figure (added 23 December).
- **Status:** Closed 2026-12-23

### P-022 — The architecture figure had colliding labels and a wrong tag

- **Found:** 2026-12-22
- **Area:** Architecture figure
- **Caught at:** Review before merge
- **Symptom:** A sub-label crossed the HTTPS and SSE arrows, the migrate card overlapped the NOTIFY label, and observability was tagged HOSTED although logs and health checks run locally too.
- **Root cause:** The pipeline's overlap warnings cover boxes, not text over arrows; the tag was applied by section, not per element.
- **Fix:** Labels split and shortened; the tag removed from observability (commit c34b065).
- **Guard:** Process: `python3 render.py preview` is reviewed before committing the figure, and the layout JSON must equal the source build. Automated checks of text over arrows would cost more than the figure.
- **Status:** Closed 2026-12-22

### P-023 — Facts copied into several documents drifted apart

- **Found:** 2026-12-22
- **Area:** Documentation
- **Caught at:** After merge
- **Symptom:** Five times in two days: the CI trigger still listed the merged `implementation` branch; the status page named it; the decision record said "I-01 to I-14" after I-15 existed; I-15 gave control-border contrast figures that differ from D-27; and the architecture figure states counts and intervals (tables, error codes, worker timings) that nothing compared with the code.
- **Root cause:** The same fact is typed into several files by hand, and no check ties the copies to the source of truth. Why: each document was correct when written, and updating the others depended on remembering them.
- **Fix:** Each copy corrected (commit 7186b3f and the principles commit of 23 December).
- **Guard:** Automated: `scripts/ci/docs-check.mjs` in CI compares decision ID ranges, decision and problem references in code and documents, workflow branches, and the figure's counts and intervals with the code.
- **Status:** Closed 2026-12-23

### P-024 — Members were not told when staff acted on their content or account

- **Found:** 2026-12-23
- **Area:** Product (transparency)
- **Caught at:** After merge
- **Symptom:** A hidden post or reply simply disappeared for its author, and a suspended member saw no reason. Staff had to give a reason, but only staff could read it.
- **Root cause:** The moderation design treated the reason as internal audit evidence; notice to the affected member (the Santa Clara Principles' "Notice") was never a requirement, and D-31 ruled out appeals without saying anything about notice.
- **Fix:** Moderation notices by email with the recorded reason (D-36).
- **Guard:** Automated: `tests/integration/moderation.test.ts` "moderation notices (D-36)" and the template tests in `tests/unit/email-and-routing.test.ts`.
- **Status:** Closed 2026-12-23

### P-025 — Reports could be resolved or dismissed without a reason

- **Found:** 2026-12-23
- **Area:** Product (decisions)
- **Caught at:** After merge
- **Symptom:** The report review accepted "resolved" or "dismissed" with no note, although MINGROVE section 6.4 says the queue records the reason. Every other staff decision required one.
- **Root cause:** The contract made `resolutionNote` optional with no minimum, so the design's sentence was never encoded; no test asked for it.
- **Fix:** A note is required to resolve or dismiss, in the contract and the API (D-37).
- **Guard:** Automated: integration test "needs a note to resolve or dismiss" and the staff end-to-end test.
- **Status:** Closed 2026-12-23

### P-026 — The arm64 stack, the way a Mac runs Mingrove, was never built

- **Found:** 2026-12-23
- **Area:** Build
- **Caught at:** After merge
- **Symptom:** Without hosting, Mingrove runs as the README's Docker stack, which an Apple-silicon Mac builds for linux/arm64. CI built and ran it only on x86-64, so the P-014 fix and every native module (sharp, Argon2, the Prisma engine, Next.js SWC) were unproven there.
- **Root cause:** CI was planned for a hosted x86-64 server (D-17). When the owner decided against hosting, the main platform changed but the test platforms did not.
- **Fix:** A CI job runs the local-stack test on a native arm64 runner (D-38).
- **Guard:** Automated: the CI job "Local Docker stack on arm64". First run: CI run 51238939285 (commit ebc778f), Docker 28.0.4 on linux/arm64; the app became ready, a seeded member signed in, a reset email arrived and reset the password, the worker shipped the journal, media round-tripped through SeaweedFS, and nothing logged an error.
- **Status:** Closed 2026-12-23

### P-027 — No record of problems, rejected alternatives, changes or measures over time

- **Found:** 2026-12-23
- **Area:** Way of working
- **Caught at:** After merge
- **Symptom:** Problems lived in commit messages and decision entries; decisions recorded why, but not which alternatives lost or when to look again; there was no changelog; measures existed only as one-off reports. P-011 shows the cost: a lesson that lived in a commit message was learned twice.
- **Root cause:** The documents were written to specify and to report status, not to learn from.
- **Fix:** `PRINCIPLES.md`, this log, **Why not** and **Revisit if** on every decision, `CHANGELOG.md`, and measures with budgets and history (D-35).
- **Guard:** Automated: `scripts/ci/docs-check.mjs` requires the decision fields, the log's fields and numbering and a dated changelog; `scripts/metrics/collect.mjs --check` enforces the budgets in CI.
- **Status:** Closed 2026-12-23

### P-028 — The favicon's mark still used a retired colour

- **Found:** 2026-12-23
- **Area:** Visual design
- **Caught at:** After merge
- **Repeat:** Repeat of P-021 (second time)
- **Symptom:** The retired-colour check found `#E8F2ED`, the revision-1 dark-theme text colour, in the favicon's mark.
- **Root cause:** The P-021 fix changed the colour that was visibly wrong and did not search the file for the others; there was no check to search for it.
- **Fix:** The mark uses the Tidewater panel text colour `#E6EFEA`.
- **Guard:** Automated: the retired-colour check in `scripts/ci/docs-check.mjs`, which found it.
- **Status:** Closed 2026-12-23

### P-029 — Three ASVS Level 2 requirements are not met by the reference deployment

- **Found:** 2026-12-22
- **Area:** Security
- **Caught at:** Review before merge
- **Symptom:** ASVS 5.4.3 (antivirus scanning of uploads) and 12.3.1 and 12.3.3 (TLS on the internal hops of the single-VM deployment) fail (I-12).
- **Root cause:** The reference deployment trades them for simplicity: images are re-encoded instead of scanned, and the internal hops stay on one host's private network.
- **Fix:** None yet: each needs an owner decision (implement, or accept the risk, which rules out a Level 2 claim). With no hosted deployment (D-33) nothing is claimed.
- **Guard:** Automated: the three rows stay Fail in `docs/security/asvs-matrix.csv`, and the metrics budget allows no new failure.
- **Status:** Open; decide before any hosted deployment

### P-030 — The README still called Mingrove invitation-based

- **Found:** 2026-12-23
- **Area:** Documentation
- **Caught at:** After merge
- **Repeat:** Repeat of P-020 (second time)
- **Symptom:** The README's first sentence called Mingrove "a small, invitation-based social network", although registration is open unless `DEMO_INVITES_REQUIRED` is set. P-020 had fixed the same claim on the sign-in panel.
- **Root cause:** P-020 was fixed where it was seen, without searching for the same claim elsewhere. Its guard was a process question in a template that did not exist yet.
- **Fix:** The README says registration is open or by invitation, as the administrator chooses. D-05's risk analysis, which assumed an invited audience, now notes the difference.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` fails if the README or any page calls Mingrove invitation-only while open registration is the default. Process: when fixing a wrong claim, search the repository for every copy of it (pull-request template, "Problem"). (23 December: the phrase check and the search both missed other wordings; P-036 replaced the check.)
- **Status:** Closed 2026-12-23

### P-031 — The invitations page scrolled sideways on phones

- **Found:** 2026-12-23
- **Area:** Interface
- **Caught at:** After merge
- **Symptom:** On a 390-pixel phone the staff invitations page was 414 pixels wide, so the whole page moved sideways. Found by the new views test on its first local run, in the same change that added it.
- **Root cause:** The table's "Actions" header is a visually hidden label, which is absolutely positioned. The table's scroll region was not a containing block, so the label was placed against the page instead of the region, at the far end of the scrolled columns, and widened the page. Why it lasted: the only page-width check ran on one member page (`mobile.spec.ts`), never on staff pages at phone size.
- **Fix:** Scroll regions (`.table-wrap` and `.tabs`) are containing blocks (`position: relative`), so anything absolutely positioned inside them stays inside.
- **Guard:** Automated: `tests/e2e/views.spec.ts` checks that no page layout is wider than the viewport in dark desktop, tablet and phone views.
- **Status:** Closed 2026-12-23

### P-032 — Every image build logged the OpenSSL warning that once announced a real failure

- **Found:** 2026-12-23
- **Area:** Build
- **Caught at:** After merge
- **Symptom:** Reading the first arm64 build log showed `prisma generate` warning "failed to detect the libssl/openssl version" in the build stage, and the x86-64 image job logged it too, on every build. It was harmless there, but it is the same warning that announced P-008, so a real recurrence would have looked routine.
- **Root cause:** The build stage runs `prisma generate` on the slim base image, which has no OpenSSL. The fix for P-008 installed OpenSSL only in the migration stage, where the failure was, and the warning in the build stage was tolerated as noise.
- **Fix:** The build stage installs OpenSSL before generating the client.
- **Guard:** Automated: the image build fails if `prisma generate` prints that warning again (`Dockerfile`, build stage); both the x86-64 image job and the arm64 job build it, and both passed with it in CI run 51240464681 (commit 792ba5c).
- **Status:** Closed 2026-12-23

### P-033 — A sign-in helper trusted its own notes over the server, so a retry failed

- **Found:** 2026-12-23
- **Area:** Tests
- **Caught at:** After merge
- **Repeat:** Repeat of P-007 (third time)
- **Symptom:** In CI run 51240464681 on `main`, the profile test's first sign-in enrolled an authenticator and the code was refused ("That email and password, or code, did not match"). Its retry then waited 90 seconds for the code page, while the server was still asking for enrollment.
- **Root cause:** Two causes. The enrollment helper typed a code without looking at how much of its 30-second step was left; D-21 accepts only the current step, so a code typed in the last moment can arrive in the next step and be refused. And `signIn` chose between enrolling and entering a code by the secrets file, which the failed enrollment had already written, instead of by what the server asked for. Why it came back after P-007 and P-011: both were fixed test by test, and the rule lived in prose (`TESTING.md`); the shared helper was never made to follow the server.
- **Fix:** `signIn` follows the page the server shows (enrollment or code); enrollment waits for a fresh step when fewer than five seconds remain.
- **Guard:** Automated: `tests/e2e/auth.spec.ts` "signing in follows the server when an earlier attempt left enrollment unfinished" leaves an enrollment unconfirmed, as a failed attempt does, and signs in again. With the old helper it times out on the code page (checked on 23 December); with the new one it passes.
- **Status:** Closed 2026-12-23

### P-034 — A click on a Discover result could be lost on a slow connection

- **Found:** 2026-12-23
- **Area:** Web client
- **Caught at:** After merge
- **Symptom:** In CI run 51243539469 the profile test clicked "Fatima Z." on `/users?q=fatima` and stayed there for 90 seconds; its retry passed. Locally, with the profile's data delayed by 600 ms, 10 clicks out of 10 were lost.
- **Root cause:** Discover updates the address 300 ms after the search box changes, and it also did so on first load, when nothing had changed. When a member clicked a result inside that window and the profile was slow to load, the address update replaced the route on the way and cancelled the navigation. Locally the profile usually loaded before the timer, so it only showed on a slower machine.
- **Fix:** The address is updated only when the search changed, and a pending update is dropped when the member navigates away (`pages/users.tsx`). With the same 600 ms delay, 0 clicks out of 10 were lost, and 0 out of 5 at 1.5 seconds.
- **Guard:** Automated: `tests/e2e/social.spec.ts` "follow, mute and block from a profile" delays the profile's data by 800 ms before clicking, so the race happens on every run.
- **Status:** Closed 2026-12-23

### P-035 — The original app's design linked to 33 files the rebuild had removed

- **Found:** 2026-12-23
- **Area:** Documentation
- **Caught at:** After merge
- **Symptom:** A link check over the documents found 33 broken links, all in `EXISTING_SYSTEM_DETAILED_DESIGN.md`: it links to the original app's source files and screenshots, which the rebuild replaced or moved.
- **Root cause:** A document that describes history linked to live paths, and nothing checked links when files were removed.
- **Fix:** The links open the same files in the baseline commit `d792d63` on GitHub, and the document says so. (23 December: the document and that commit are now in the private development history, D-40.)
- **Guard:** Automated: `scripts/ci/docs-check.mjs` checks every relative link in the documents, except archived snapshots.
- **Status:** Closed 2026-12-23

### P-036 — The claim that new accounts need an invitation came back in other words

- **Found:** 2026-12-23
- **Area:** Interface copy
- **Caught at:** After merge
- **Repeat:** Repeat of P-020 (third time)
- **Symptom:** While checking the README, four more places tied account creation to invitations, although registration is open unless the operator sets `DEMO_INVITES_REQUIRED`. The controls page described Registration as "New accounts from invitations."; the contract's summary of `POST /api/auth/register` was "Register with an invitation"; `admin:provision` told an operator to register "through the normal invitation flow"; and the README sentence written for P-030 said the administrator chooses, although only the operator's setting does (the controls page can only pause registration). D-22 described the `REGISTRATION` key as "invite redemption", but it pauses every new account.
- **Root cause:** This copy dates from the plan for a hosted demo, where every account was to come from an invitation, and was never checked against the configuration, where open registration is the default. P-030's search and its check looked for the phrases already seen ("invitation-based", "invitation-only"), so the same claim in other words passed, and the check read only the README and the pages, not the contract, command output or other documents. The P-030 fix also named the wrong role.
- **Fix:** The controls page says "New accounts, invited or not."; the contract says "Create an account" and when an invitation is needed (revision `1.0.0-design.5`); the provisioning message lists the real steps; the README says registration is open, or invitation-only when the operator sets `DEMO_INVITES_REQUIRED`; D-22 has a dated note. A new integration test shows that pausing registration refuses open and invited sign-ups alike.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` reads every sentence of the text written for readers (documentation, pages and components, emails, the provisioning command and the contract source) and fails on any sentence that mentions invitations next to account creation unless a person has checked it against the configuration and listed it; it also fails if the default of `DEMO_INVITES_REQUIRED` changes, so the list is checked again. It catches all five wordings seen so far (checked on 23 December by putting each one back). `tests/integration/moderation.test.ts` "stops every new account while registration is paused, invited or not" backs the controls page.
- **Status:** Closed 2026-12-23

### P-037 — Activity trends explained themselves with internal event names

- **Found:** 2026-12-23
- **Area:** Interface copy
- **Caught at:** After merge
- **Repeat:** Repeat of P-020 (fourth time), in part: one definition claimed more than its query counts.
- **Symptom:** Under each chart on "Your activity", the definition ended with an event name, for example "Posts you published (POST_CREATED).", and staff analytics showed "(ACCOUNT_VERIFIED)" and "(D-31)". Neither members nor staff know these names. "New followers" also claimed every new follower, while the query counts only follows from members the viewer can see.
- **Root cause:** The definitions sit next to the SQL in `lib/server/analytics/service.ts`, are written in the code's vocabulary, and reach the pages unchanged through the API. Reviews of the trends pages looked at the layout and the numbers, not at the words under the charts.
- **Fix:** Plain-language definitions that say what each query counts, including "from members you can see" for new follows; the decision reference moved to a code comment.
- **Guard:** Automated: `tests/integration/v2.test.ts` (member trends) and `tests/integration/moderation.test.ts` "explains every trend in plain language" (staff trends) fail if a definition contains an upper-case identifier or a decision ID. Both failed against the old text (checked on 23 December). Whether a definition matches its query stays a review question (P-020).
- **Status:** Closed 2026-12-23

### P-038 — A unit test used the owner's real email address

- **Found:** 2026-12-23
- **Area:** Privacy
- **Caught at:** After merge
- **Symptom:** A check of the whole history before publishing found the owner's real email address in `tests/unit/mfa-and-passwords.test.ts`: the password-screening tests used it for their example member, and one test password contained its first part. The owner had asked for isolated synthetic data. The last commit of 23 December before that check (`a2c13de`) was also made under the owner's name and personal address instead of the project's commit identity.
- **Root cause:** The test needed a realistic member, and the owner's address was at hand when it was written; nothing checked tests and examples for real people's data, although the rule had been stated. For the commit, the configured identity was overridden by hand.
- **Fix:** The test uses `palm4417@example.test`. The public history starts after the fix, so neither the address nor that commit is in it (D-40); the private history keeps both.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` fails on any email address in the repository's text files outside the reserved example domains (example.com, .net and .org, and the .example, .test, .invalid, .localhost and .local names). It caught a real address put back into a scratch copy (checked on 23 December). Process: commits use the repository's configured identity, never one set for a single commit.
- **Status:** Closed 2026-12-23

### P-039 — The security policy promised a hosted release and named no way to report privately

- **Found:** 2026-12-23
- **Area:** Documentation
- **Caught at:** After merge
- **Repeat:** Repeat of P-020 (fifth time)
- **Symptom:** Before publishing, `SECURITY.md` said that "the current hosted release" receives fixes, although there is no hosted deployment (D-33), and asked for private reports to the owner without saying how to reach him. Four of the five operations runbooks also read as if the reference deployment were running; only `deploy.md` said it was reference only.
- **Root cause:** The policy was written for the planned hosted demo. When D-33 dropped hosting, the documents were searched for "hosted deployment", so "hosted release" was missed: the same phrase search that failed in P-030 and P-036. The reporting channel was left for the owner to fill in, and nothing asked whether it existed.
- **Fix:** The policy sends reports to GitHub's private vulnerability reporting and says that only `main` receives fixes; each runbook opens with a reference-only note.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` checks every sentence about hosting in the top-level documents against D-33 with the reviewed-sentence method of P-036 (one helper now serves both topics), and fails if a runbook lacks its reference-only note. Both failed in a scratch copy with the old text (checked on 23 December). Process: after publishing, the owner confirms that the reporting channel works.
- **Status:** Closed 2026-12-23

### P-040 — Members could not reach their own activity trends

- **Found:** 2026-12-23
- **Area:** Interface
- **Caught at:** After merge
- **Symptom:** While planning the README walkthrough, no link in the app led to "Your activity" (`/analytics/me`), the V2 trends page for members. It worked and was tested, but members could open it only by typing its address.
- **Root cause:** The design's page inventory listed the route without saying where members enter it, and every test opened it by address: the accessibility and view checks walk a list of URLs, so nothing ever followed a link to it. Staff analytics did not have the problem because the staff navigation lists its pages.
- **Fix:** A member's own profile links to "Your activity", next to "Edit profile".
- **Guard:** Automated: `tests/e2e/reachability.spec.ts` follows links from the home page as an administrator and fails if any page in `pages/` cannot be reached that way, apart from the sign-in steps, error pages and redirects it lists. Against the build without the link it failed and named only `/analytics/me` (checked on 23 December).
- **Status:** Closed 2026-12-23

### P-041 — The audit log named each target's kind twice

- **Found:** 2026-12-24
- **Area:** Interface
- **Caught at:** After merge
- **Symptom:** Reviewing the frames of the longer README walkthrough, the audit log's Target column read "post post:9a59…" and "invite invite:09ea…": the kind, then a reference that already starts with it.
- **Root cause:** Audit references are typed by design (`post:…`, `user:…`, `invite:…`, `feature:…`), and the page printed the kind in front of them as well. The tests of the audit page checked its actions and its accessibility, not the text of a target.
- **Fix:** The page shows the reference alone.
- **Guard:** Automated: the staff end-to-end test "administrators issue invitations and see the audit trail" fails if a target cell starts with a word that the reference repeats. It failed on the old page with "invite invite:…" (checked on 24 December).
- **Status:** Closed 2026-12-24

### P-042 — Tests assumed that every id in a URL is a number

- **Found:** 2026-12-24
- **Area:** Tests
- **Caught at:** After merge
- **Repeat:** Repeat of P-007 (fourth time), in part: a test that passed or failed by chance.
- **Symptom:** A recording of the longer walkthrough waited ten minutes and failed on `waitForURL(/\/admin\/reports\/\d+/)`. Report ids are UUIDs; earlier runs passed only because those ids happened to start with a digit. The reachability test (P-040), already merged, grouped pages by `\d+` ids too, so it did not limit report pages as its comment says.
- **Root cause:** Posts and profiles have numeric ids, and the tests assumed every page did; nothing in the tests named the id format, so each test wrote its own guess.
- **Fix:** `URL_ID` in `tests/e2e/helpers.ts` matches both numbers and UUIDs, and every URL wait and the reachability test use it.
- **Guard:** Automated: `scripts/ci/docs-check.mjs` fails if an end-to-end spec waits for a URL with `\d`; it flags the old pattern and passes the new one (checked on 24 December).
- **Status:** Closed 2026-12-24
