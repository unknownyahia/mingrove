## What and why

<!-- The problem or goal in one or two sentences. Name the problem-log entry (P-xxx) or decision (D-xx) it serves. -->

## The loop (PRINCIPLES.md)

- [ ] **Problem.** What was wrong or missing, and how it showed up. For a wrong fact or claim: every copy of it in the repository was found and fixed.
- [ ] **Root cause.** Why it happened: keep asking why until the answer is something we can change. "New work" is fine.
- [ ] **Design.** The options considered and why the others lost. A decision others need is in `design/DECISIONS.md` with **Why not** and **Revisit if**.
- [ ] **Learned from what exists.** The library, standard, paper or earlier code checked first:
- [ ] **Right-sized.** Nothing that no requirement asks for; nothing left out that one does.
- [ ] **True to the data.** No interface text or document claims more than the data, API or configuration guarantees.
- [ ] **Guard.** The test or check that fails if this mistake comes back (or why a process step has to do):
- [ ] **History.** `CHANGELOG.md` [Unreleased] updated; problem-log entry added or closed with its guard.
- [ ] **Measured.** CI green, budgets included; any budget change in `docs/metrics/budgets.json` says why.

## The strongest case against this change

<!-- Write the best argument for not doing this, or for doing it differently, and why it doesn't win. -->
