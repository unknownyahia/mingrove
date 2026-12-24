# How we work on Mingrove

These are the owner's nine principles, given on 23 December 2026, and what each one means for every part of Mingrove: the product, the code, the tests, CI, the design documents and decisions, the architecture figure, the visual design, operations, git and the measures. Decision D-35 adopted them. They change like everything else here: see [Changing these principles](#changing-these-principles).

## The nine principles

| # | In the owner's words | What it means here |
| --- | --- | --- |
| 1 | **Problems: the loop, and never the same mistake twice.** "Mistakes can happen, but the most important is we make the steps: identify and don't tolerate problems, diagnose problems to get at root causes, design plans to get around them, push designs through to results." | Every problem, in anything, goes through the loop below and into the [problem log](docs/problems/LOG.md). It is closed only with a **guard**: a test or check that fails if the same mistake returns, or, where a machine cannot judge, a named process step. A repeat gets its own entry that names the first, so repeats are counted, not hidden. |
| 2 | **Evolution.** "Everything should have the ability to evolve, because nothing is constant." | Changes are small and reversible where possible. Every decision says when to look at it again (**Revisit if**). Automated checks (fitness functions) make change safe: if a change breaks a property we rely on, CI says so. The data model, API, features and these principles all have a way to change. |
| 3 | **Full history.** "We need the full history of everything so we really learn from mistakes and keep evolving." | Nothing that teaches us is deleted: the git history (merge commits, no squashing or rewriting of `main`), the [changelog](CHANGELOG.md), the [decision record](design/DECISIONS.md) with superseded entries kept, the problem log, the archived design revisions, and the [measures over time](docs/metrics/scorecard.md). The history before 23 December 2026 is complete in a private repository, because the public one starts fresh (D-40). One limit, decided in D-39: members' own content and personal data are kept only as long as they choose; history is about our work, not their lives. |
| 4 | **Every decision with its why and its why not.** | Every decision in [design/DECISIONS.md](design/DECISIONS.md) states the decision, **Why**, **Why not** (the alternatives and why they lost) and **Revisit if**. In the product, every staff decision carries a reason (D-37). |
| 5 | **Open-mindedness.** "Keep learning and never be biased to something." | Each decision names its strongest rejected alternative; each pull request states the strongest case against itself; "Revisit if" says in advance what evidence would change our mind. High-stakes designs get a reviewer who did not build them, as the design did on 21 December. |
| 6 | **Radical transparency.** | What is wrong or missing is written where people look: the [status page](docs/progress/STATUS.md) lists known limitations and open problems; the ASVS matrix shows its Fail and Pending rows; measures show bad numbers as plainly as good ones. In the product, members are told what staff did to their content or account and why (D-36). |
| 7 | **Learn from what already exists.** "Papers, code, anything. This can save so much time." | Before building, look for a standard, a library, a paper or earlier code that solves it, and name it in the decision (its **Why not** says why we did not simply use it, when we did not). Mingrove leans on OWASP ASVS 5.0, WCAG 2.2, RFC 6238, the Santa Clara Principles, MADR, Google's SRE practice, Keep a Changelog and DORA. |
| 8 | **No overengineering, and no underengineering.** | Build what a stated requirement needs, and all of it. The [principles review](docs/review/principles-review-2026-12-23.md) sizes every part against its need; new mechanisms cite the requirement they serve. Leaving out something a requirement needs is the same failure as adding something none does. |
| 9 | **Measure performance objectively.** | Measures are counted from the repository by `npm run metrics`, so anyone gets the same numbers for any commit. Budgets in [docs/metrics/budgets.json](docs/metrics/budgets.json) fail CI when broken; changing a budget needs a reason. Load tests record p95 against targets. History is kept in [docs/metrics/history.jsonl](docs/metrics/history.jsonl). |

## The loop for every change

The same five steps apply to a bug, a feature, a document, a design or a process (after Ray Dalio's five-step process):

1. **Goal.** What should be true when this is done, and which requirement or problem asks for it.
2. **Identify.** What stands in the way. Look for problems rather than wait for them: tests, reviews, measures, members' reports.
3. **Diagnose.** Ask why until the answer is something we can change (the root cause), not the first thing that looks wrong. Describe systems and steps, never people (blameless, as in Google's SRE postmortems).
4. **Design.** List the options, including an existing solution; pick one; record why and why not, and when to revisit. Right-size it (principle 8).
5. **Do, then guard and record.** Push the design through to a result, add the guard, then record it: problem log entry closed with its guard, decision entry, changelog line, measures still within budget.

The [pull-request template](.github/pull_request_template.md) asks for each step, and CI checks what a machine can check: the decision fields, the problem log's fields and numbering, the changelog's order, facts copied between documents, and the budgets.

## Each part of the project

| Part | How the principles apply | Where |
| --- | --- | --- |
| Product | Every staff action needs a reason, and the member it affects is told it (D-36, D-37). Errors show a reference code that finds the request in the logs. Feeds are newest first, with no engagement ranking. Members can export everything, including hidden posts with their state. | `lib/server/moderation/`, [MINGROVE section 6.4](MINGROVE_DETAILED_DESIGN.md) |
| Code | A fix comes with a test that failed before it. New behaviour cites its decision (`D-xx`) or problem (`P-xxx`) in a comment where the reason is not obvious; CI checks that every cited ID exists. | `npm run docs:check` |
| Tests | Every problem's guard is a test where possible. End-to-end tests survive their own retry (P-007, P-011). Accessibility is checked in every view, not only light desktop (P-018). | [TESTING.md](TESTING.md) |
| CI | Runs every guard on every push: types, lint, contract, unit, integration, end-to-end with axe, document checks, budgets, images, the README stack on x86-64 and on arm64 (P-026). | [.github/workflows/ci.yml](.github/workflows/ci.yml) |
| Decisions and design documents | Why, why not and revisit-if on every decision; superseded material archived, not deleted; a design change updates the decision record and the affected documents together. | [design/DECISIONS.md](design/DECISIONS.md), [design/superseded/](design/superseded/) |
| Architecture figure | Generated from source; its counts and intervals are checked against the code (P-023); "as built", with the hosted parts tagged; drawn with the interface's colour tokens and typefaces (D-42). | [design/architecture/](design/architecture/README.md) |
| Visual design | Tokens in one place; retired colours fail CI (P-021, P-028); contrast figures measured, not estimated; the design canvas keeps its versions. | `styles/globals.css`, D-27, I-15 |
| Operations | An incident ends with a problem-log entry: root cause and guard, not only a timeline. Runbooks for a hosted deployment are kept, marked "reference only" (D-33). | [docs/operations/incident.md](docs/operations/incident.md) |
| Git and releases | `main` is the only branch and has the latest work (D-34). Merge commits keep the history of a branch; nothing on `main` is rewritten. The public repository starts fresh on 23 December 2026 and the earlier history stays private and unchanged (D-40). On 24 December it moved to a new repository in which the owner is the author of every commit, and the previous one stays private and unchanged (D-43). Each notable change gets a changelog line. | [CHANGELOG.md](CHANGELOG.md) |
| Measures | Counted from the repository, budgeted, recorded at each milestone, never edited by hand. | [docs/metrics/](docs/metrics/scorecard.md) |

## What we measure, and why these

- **Quality signals:** test cases per suite, ASVS requirements by status, accessibility violations (must be zero; the suite fails otherwise).
- **The learning record:** problems logged, open, guarded automatically or by process, repeats, and where each was caught (design review, local tests, CI, review before merge, after merge). Fewer problems caught after merge, and no repeats, is the goal.
- **Cost to the user:** first-load JavaScript per page, and p95 latency per operation against its target.
- **Cost to us:** code size and runtime dependencies.

DORA's delivery measures (deployment frequency, lead time, change fail rate, time to restore, rework) assume deployments; Mingrove has none (D-33). "Caught after merge" stands in for change failures until there is a deployment to measure. We do not build dashboards: the table in each CI run and the [scorecard](docs/metrics/scorecard.md) are enough for one maintainer, and Thoughtworks' Technology Radar gives the same advice about these measures: use them to reflect and learn rather than to build complex dashboards.

## Where this falls short

Written down so that nobody mistakes the principles for their results:

- Mingrove has one maintainer. Apart from the design review of 21 December, nobody independent has reviewed the work; the pull-request template's "strongest case against" is a weak substitute.
- Process guards depend on someone following them, and they are counted separately so their share stays visible. The retry rule for end-to-end tests was a process guard twice (P-007, P-011) and the mistake came back a third time (P-033) before an automated test replaced it. P-020 and P-022 still rely on people. An automated guard can be too narrow as well: the first check for the claim that accounts need an invitation looked for phrases, and the claim came back in other words (P-030, P-036). Its replacement flags every sentence on the subject until a person has checked it.
- There are no members yet, so the measures describe the software, not whether it serves people. The usability session in [TESTING.md](TESTING.md) is the first outside evidence still to be gathered.
- Members can learn why staff acted (D-36) but cannot appeal (D-31).

## Changing these principles

The principles evolve like the rest. To change one, add a dated row below saying what changed and why, update the affected parts in the same commit, and record it in the changelog. Disagreeing with a principle is welcome: write the case, and the owner decides.

| Date | Change | Why |
| --- | --- | --- |
| 2026-12-23 | Adopted the nine principles and their mechanisms (D-35) | The owner's direction; the [principles review](docs/review/principles-review-2026-12-23.md) applied them to every part of the project |

## Sources

- Ray Dalio, *Principles: Life and Work* (2017): the five-step process (goals, problems, diagnosis, design, doing). <https://www.principles.com>
- Markdown Any Decision Records (MADR): considered options with their pros and cons. <https://adr.github.io/madr/>
- Google, *Site Reliability Engineering*, chapter 15, and *The Site Reliability Workbook*, chapter 10: blameless postmortems and preventive action items. <https://sre.google/sre-book/postmortem-culture/>
- Neal Ford, Rebecca Parsons, Patrick Kua and Pramod Sadalage, *Building Evolutionary Architectures*: fitness functions. <https://www.oreilly.com/library/view/building-evolutionary-architectures/9781492097532/ch02.html>
- DORA software delivery performance measures <https://dora.dev/guides/dora-metrics/>, and the Thoughtworks Technology Radar entry on them <https://www.thoughtworks.com/radar/techniques/four-key-metrics>.
- Keep a Changelog 1.1.0. <https://keepachangelog.com/en/1.1.0/>
- The Santa Clara Principles on Transparency and Accountability in Content Moderation (Numbers, Notice, Appeal). <https://santaclaraprinciples.org>
- OWASP Application Security Verification Standard 5.0; W3C WCAG 2.2.
