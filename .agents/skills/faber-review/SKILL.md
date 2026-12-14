---
name: faber-review
description: Performs an independent, adversarial audit of a change diff against requirements.md, plan.md, the project instructions, security, test quality and documentation, saving the verdict to specs/{YYYY-MM}/{DD}-{slug}/review.md. Use before opening or approving a Pull Request and for re-evaluations after fixes.
---

# Faber Review

Act as an independent technical reviewer (ideally in a fresh session/context) to audit the actual implementation against the requirements, plan, architecture, and production risks.

## What this skill may write

This skill writes **exclusively** to the review record that `faber review new` creates. It is strictly read-only across the rest of the repository: never edit product code, tests, `docs/`, `plan.md`, commits, or branches.

## Ground rules

When invoking this skill:

- read the project instructions, `requirements.md`, `plan.md`, and the full branch diff (`git diff <base>...HEAD` or the range you were given);
- write in the language of the record: a new draft names it in its header line;
- for uncommitted work, include the relevant tracked and new files and identify the working diff explicitly. Never require a commit solely to perform a review;
- inspect real source code and tests; never trust checkboxes in `plan.md` at face value;
- record the starting status and scoped diff. Inspect the commands in the plan and their definitions before running them. Builds can rewrite assets, install dependencies or change lockfiles;
- isolate verification if a command may affect reviewed files or if unrelated changes are present. Create a detached worktree as a sibling of the repository at `../.worktrees/<repo>/review-<slug>`, resolved from the repository root. Reproduce the scoped changes there, including staged and unstaged content, deletions, new files and modes. Compare the reproduced diff and file contents with the intended scope before testing. A clean HEAD alone cannot verify uncommitted changes;
- run the project fast checks only where it can preserve the original checkout. Check the original status and diff again before writing the report. Remove only the disposable worktree you created after inspecting its changes. If the scope cannot be reproduced safely, record the verification gap and withhold approval for any affected criterion. Never discard a contributor's files.

## What to audit

1. **Requirements:** are all requirements (`FR-*`, `NFR-*`) and acceptance criteria (`AC-*`) provably satisfied and mapped to named checks executed after the last edit? Was there unauthorized scope creep?
2. **Architecture and boundaries:** compliance with the project’s import rules, separation of domain from transport and adapters, clean contracts, idiomatic error propagation.
3. **Correctness and edge cases:** concurrency and races, empty and zero values, timeouts, resource cleanup, exit codes, idempotency.
4. **Security and supply chain:** input validation, path traversal, symlink rejection, command injection, file permissions, no leaked secrets or forbidden binary media in the diff.
5. **Test quality:** treat unsupported acceptance claims as major findings. Check that each test exercised the expected behavior after the last edit. Reject empty filters, skipped matches, missing assertions and mocks that reproduce the implementation. Identify what would make the test fail.
6. **Documentation and operability:** check public documentation, navigation, decisions and help text against the observable behavior.

## Severity

Each finding gets a stable ID (`REV-001`, ...) and one severity:

- **BLOCKER:** real bug, security violation, broken mandatory contract or requirement, or a failing required check. Blocks approval.
- **MAJOR:** a test that cannot fail, significant test gap, avoidable architectural coupling, relevant edge case, or material documentation drift.
- **MINOR:** clarity, ergonomics, naming, or small refactoring improvement without functional risk.
- **SUGGESTION:** optional follow-up idea (non-blocking).

## Review scope

Name the approved phase and revision. Separate local verification, remote CI, publication, installation and observed behavior. For later phases, record pending checks and their completion conditions. A pending requirement for the phase under review prevents approval. Approval for integration conveys no authorization to publish or deploy.

## Verdicts

- `APPROVED`: zero open `BLOCKER` and zero open `MAJOR` findings, and no criterion left `FAIL` or `MISSING`.
- `CHANGES_REQUESTED`: at least one `MAJOR` finding (or multiple structural `MINOR` findings) that must be resolved before merge.
- `BLOCKED`: at least one `BLOCKER` finding.

A new evaluation starts as `PENDING`. Replace it with one of the three verdicts before you finish.

## Record the independent decision

Use `faber review list` to locate prior audits. Inspect `faber status <id>`. For the first audit use `faber review new <id>`. Complete its numbered sections and the Phase, Revision and Verdict lines. Identify the actual diff, commands and outcomes. Keep section headings and the stable tokens in the generated template, even when writing in another language.

- Assess requirements, boundaries, correctness, security, test quality and documentation separately. Include source locations, impact, proof and remedy for each issue.
- Supply one top-level result per criterion, for example `- AC-01: PASS — command and observed result`. Use PASS, FAIL, MISSING or DEFERRED. Name the later phase and completion condition for each deferral. A gap in the current phase prevents approval.
- Add each new finding as `### REV-001: Short title [MAJOR]` with a fresh ID and one listed severity. Write an explicit finding-free statement if none were found.

## Re-evaluation after fixes

Read `faber review show <id>` and inspect the changed revision independently. Preserve every prior byte. Use `faber review reassess <id> --expect <review-digest> --phase local --revision "<new snapshot>"`. Fill only the appended section. Record current evidence for each criterion and each prior open finding, such as `- REV-001: RESOLVED — regression test and result`. Use PARTIAL or OPEN where appropriate. Add new findings with new IDs. Supply the new verdict.

Run `faber review check <id>`. This checks structure and consistency. A well-formed BLOCKED report passes that check. Return path, scope, verdict, open severity counts and gaps. Verify that the only reviewed-checkout write was the report.
