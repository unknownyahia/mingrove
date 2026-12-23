# Principles review, 23 December 2026

The owner asked for nine principles to be applied to every part of Mingrove ([PRINCIPLES.md](../../PRINCIPLES.md)). This review walked each part against each principle, on `main` at commit 7186b3f, and records what it found, why, and what was done. It is kept as it was written; later reviews get their own file.

## Method

For each part (product, code, tests, CI, decisions and design documents, architecture figure, visual design, operations, git, measures) the review asked: is every problem found, diagnosed, fixed and guarded? Can it change safely? Is its history kept? Does each decision say why and why not? Would we notice if we were wrong? Is what's missing written down? Did we use what already exists? Is it the right size? Is it measured? Evidence came from the code, the tests, the commits and the design review of 21 December (not published).

## Findings

| # | Part | Principle | Finding | Root cause | Action | Problem |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Product | 6 Transparency | A hidden post vanished for its author, and a suspended member saw no reason; only staff could read the reason they had to give. | Notice to the affected member was never a requirement; reasons were treated as internal audit evidence. | Moderation notices by email (D-36). | P-024 |
| 2 | Product | 4 Why and why not | Reports could be resolved or dismissed without a reason, although MINGROVE section 6.4 says the queue records it. | The contract made the note optional and nothing tested the design's sentence. | Note required (D-37). | P-025 |
| 3 | CI | 1 Problems, 9 Measure | The README's Docker stack, which an Apple-silicon Mac runs as arm64, was only ever built on x86-64. | CI was planned for a hosted x86-64 server; when hosting was dropped the platforms tested did not change. | CI job on a native arm64 runner (D-38). | P-026, P-014 |
| 4 | Tests | 1 Never twice | Two accessibility failures and a hidden brand name had been found in tablet and phone views by a one-off script that CI could not repeat. | The sweep lived outside the repository. | `tests/e2e/views.spec.ts`. | P-018, P-019 |
| 5 | Documents | 1 Never twice | Facts copied by hand drifted five times in two days (branch names, ID ranges, contrast figures, the figure's counts). | Copies with no check tying them to the source. | `scripts/ci/docs-check.mjs`; removed copies where a link would do (test counts on the status page). | P-023 |
| 6 | Visual design | 1 Never twice | The new retired-colour check found the favicon's mark still in a revision-1 colour, after the favicon had been "fixed". | The first fix changed the visible colour without searching for the others. | Fixed; the check guards it. | P-028 (repeat of P-021) |
| 7 | Decisions | 4, 5 | Decisions said why, but not which alternatives lost or what would reopen them. | The register was written to settle questions, not to learn from. | **Why not** and **Revisit if** on all entries; revision 4 (D-33 to D-39). | P-027 |
| 8 | History | 3 Full history | No changelog; problems scattered in commit messages; a lesson from P-007 was learned again in P-011. | Documents were written to specify and to report, not to remember. | `CHANGELOG.md`, the problem log, `TESTING.md` rules. | P-027 |
| 9 | Measures | 9 Measure | Measures were one-off reports with no budgets or history. | Nothing ran them again. | `npm run metrics` with budgets in CI and history from the first commit. | P-027 |
| 10 | Operations | 1 Problems | The incident runbook ended with a timeline note, without root cause or guard. | Written for recovery, not learning. | Step 5, "Learn", adds a problem-log entry. | — |
| 11 | Status | 6 Transparency | Known limitations were spread over several pages, and the status page's test counts were already out of date. | Status written per work package, not per gap. | One list of known limitations; measures linked, not copied. | P-023 |
| 12 | Decisions | 6 Transparency | I-15's contrast figures mixed two surfaces. | Copied from a rounded summary. | Corrected to D-27's measured values. | P-023 |
| 13 | Security | 6 Transparency | Three ASVS rows fail and wait for an owner decision; they were in the matrix and threat model but not in a problem list. | Treated as documentation, not as open problems. | Logged as open, to decide before any hosting. | P-029 |
| 14 | Git | 3 Full history | The branch policy (merge commits, `main` only, never rewritten) was a chat instruction, not a decision. | Not recorded when made. | D-34; the check refuses workflows on other branches. | — |
| 15 | Documents | 1 Never twice | The README still called Mingrove invitation-based, the claim fixed on the sign-in panel the day before. | The first fix changed the copy that was seen, without searching for others. | Fixed; a narrow automated check, and the pull-request template now asks for every copy. | P-030 (repeat of P-020) |
| 16 | Product | 9 Measure | The new views test's first run found the staff invitations page 24 pixels wider than a phone. | A hidden table label escaped its scroll region; no width check covered staff pages. | Scroll regions contain their content; the views test checks every layout's width. | P-031 |

## Right-sizing

Principle 8 asks for neither more nor less than the requirements need. Each part, against the need it serves:

| Part | Need it serves | Verdict | Decision |
| --- | --- | --- | --- |
| Mandatory authenticator, recovery codes, lost-factor recovery | ASVS Level 2 authentication, staff powers | Right for the stated ASVS target, more than a classroom demo alone would need | Keep: the target is a requirement (D-02, D-03, D-05) |
| Privacy journal with hash chain and write-once shipping | Deleted data must not return after a restore | More than the local stack needs today, since nothing is backed up and restored; the requirement stands and it is built and tested | Keep; object lock is optional locally (I-14); revisit with D-10 |
| Reference deployment: Caddy, WAL-G image, production compose, runbooks | A future hosted deployment (D-17) | More than needed now (D-33); costs CI minutes and upkeep | Keep it built and smoke-tested: rebuilding it later untested would cost more; revisit with D-33 |
| Idempotency keys on five create endpoints | No duplicates on retry | Right-sized (revision 1 had them on most mutations) | Keep (D-20) |
| Quota reservations for storage and email | Cost control on metered resources | Right-sized; matters once hosted | Keep (D-28) |
| Live notifications with LISTEN and stream caps | Delivery p95 under 2 seconds | Right-sized; measured 3.5 ms | Keep (D-23) |
| Statistics snapshot | 750 ms budget | Right-sized | Keep (D-12) |
| Architecture figure pipeline | An accurate figure that can be rebuilt | More than a hand-drawn figure, but now checkable against the code | Keep |
| Moderation notices | Members told what staff did and why | The smallest form that reaches every affected member, including suspended ones | Email now; in-app only if needed (D-36) |
| Appeals; outcome for reporters | Due process (Santa Clara "Appeal" and notice to reporters) | Missing | Out of scope (D-31); recorded as a known limitation with its revisit trigger |
| arm64 testing | The main platform since hosting was dropped | Was missing | Added (D-38) |
| Accessibility checks beyond light desktop | WCAG 2.2 AA in every view | Was missing | Added |
| The new mechanisms themselves | Principles 1, 3, 4 and 9 | Kept small: Markdown files and two scripts, no services, no dashboards; each check names the problem it guards | Revisit if upkeep outgrows value (D-35) |

## Left unchanged, and why

- **The upgrade plan's 182 unticked checkboxes.** Ticking them now, without checking each one again, would make the plan claim what nobody verified. The status page, the changelog and the problem log are the record, and the plan says so.
- **One decision file instead of one file per decision.** See D-35, **Why not**.
- **No DORA delivery measures.** There are no deployments to measure (PRINCIPLES.md, "What we measure").
- **No independent reviewer for this work.** Mingrove has one maintainer. The limitation is stated on the status page and in PRINCIPLES.md; the next high-stakes design should get a reviewer who did not build it.

## Follow-ups

- When the arm64 job passes in CI, close P-014 and P-026 with the run as evidence.
- Next review: before any hosted deployment (D-33), or on 23 March 2027, whichever comes first.
