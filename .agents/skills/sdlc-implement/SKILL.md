---
name: sdlc-implement
description: Executes an approved specs/{YYYY-MM}/{DD}-{slug}/plan.md milestone by milestone on a dedicated branch, requiring real evidence for every checkbox, CI gates, post-review remediation, and explicit authorization for Git writes. Use when a plan is approved for implementation or when remediating findings from review.md.
metadata:
  author: faber
  version: "1.7.0"
---

# SDLC Implement

Execute an approved `plan.md` as a living checklist and delivery contract. Never treat the plan as a loose suggestion, and never check off an item without verifiable evidence.

## Execution Contract

Follow the user's instructions first, then repository policy, then the approved plan and these defaults. Separate permission to implement from permission to commit, publish, install or change a running service.

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, `plan.md`, and the referenced `spec.md` completely before editing code;
- write code, comments, CLI/API copy, and Conventional Commits in English (`en`), and write `plan.md` evidence updates in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- check the current branch and `git status --short`; create or resume the branch specified in the plan (never discard, `reset`, or `stash` preexisting user changes);
- execute one milestone at a time in dependency order;
- honor all architectural boundaries (`depguard` in `.golangci.yml`), style conventions, and public contracts;
- write high-signal behavioral tests alongside every change (Anti-Test-Theater rule below); never comment out, `.Skip`, or weaken assertions to force green builds;
- mark `[x]` only after real evidence exists and was produced after the last edit;
- keep each milestone independently reviewable. Only commit when the user explicitly authorizes it, including review fixes;
- store logs, coverage profiles, scratch scripts, benchmarks, and previews in gitignored `.work/tmp/`, never at the repository root; never read `.work/tmp/previews/` as requirements or copy prototype HTML/CSS into production code, and never stage `.work/`, secrets, binary media or HTML previews in `specs/`, or unrelated files;
- never run `push`, `amend` on a closed milestone, PR creation, or deployment without explicit instruction.

## Anti-Test-Theater Rule

- Write tests that prove observable invariants, contracts, error paths, negative cases, and real edge cases.
- For parsers, normalizers, validators, and security-sensitive paths, add native Go `Fuzz*` targets with a clean seed corpus.
- Never write hollow tests solely to raise line coverage: no `_ = fn()`, no getter/setter-only tests, and no mocks that merely mirror the implementation.

## Using `git worktree` (4-Trigger Rule)

Work on the standard local branch when only one task is active. Create a sibling worktree outside the repository root at `../.worktrees/<repo>/<slug>` (**never** inside the repo root, to prevent dirty working trees, accidental `go test ./...` traversal, or linter noise) only when one of these 4 triggers applies:

1. **Parallel execution:** multiple agents or independent workstreams editing the same repository concurrently.
2. **Active baseline comparison:** side-by-side A/B benchmarking or regression diagnosis against the default branch.
3. **Urgent hotfix or review with a dirty tree:** switching to another branch without disturbing work in progress.
4. **Clean isolated verification:** building or auditing on a clean checkout without touching local state.

Safe creation and cleanup example:

```bash
git worktree add ../.worktrees/<repo>/<slug> -b <branch> <base>
# ... validated work ...
git worktree remove ../.worktrees/<repo>/<slug>
```

## Required Preflight

1. Read `plan.md` to EOF. Recover the scope and design decisions from the existing conversation, PR or records. Compare the approved revision or identified working diff with current files, including additions. Reuse valid authority. A plan alone does not establish approval. If a required decision is missing, pause only the affected work and identify what remains undecided.
2. If `git rev-parse --verify HEAD` fails (no baseline commit yet), **stop before creating a branch or editing files** and ask the human to get `make ci-fast` green and create the baseline commit; never create it yourself.
3. Verify the target branch in the plan; if currently on the default branch and the plan requires a feature branch, create it before the first edit.
4. Confirm real `Makefile` targets and verify `scripts/go-test-nonempty.sh` exists.
5. Check for drift. Correct incidental facts in the plan with a reason and stable IDs. If behavior, ownership or a boundary changes materially, pause that work for the affected scope or design decision. Preserve unrelated progress.

## Milestone-by-Milestone Execution

For each milestone (`M01`, `M02`, ...):

1. **Implement tasks:** execute each task in order, keeping the codebase compilable and cohesive. Never put disposable scripts or ad-hoc benchmarks under `scripts/`.
2. **Run validations:**
   - execute each named Go test via `scripts/go-test-nonempty.sh <TestName> -count=1 -run '^<TestName>$' <package>`, and any other check with the exact command its `VALxx` names;
   - verify BDD/EARS scenarios. When parsers or validators change, use the repository’s fuzz target if present, otherwise identify the applicable check or record the gap.
3. **Close the milestone:**
   - inspect `git diff --check` and `git status --short`;
   - update checkboxes and concise evidence in `plan.md` (if a validation fails or code is reverted, uncheck back to `[ ]`);
   - run `make ci-fast` after the last edit, capturing the real exit code without masking it behind a pipe (`mkdir -p .work/tmp/logs && make ci-fast > .work/tmp/logs/ci-fast.log 2>&1`);
   - record the phase, tested revision (or explicitly identify an uncommitted diff), exact command, outcome and remaining conditions. CI requires evidence for that revision. Installation needs a running version check. For observation, record the window and qualifying workload.
   - when authorized, stage only the milestone's files including `plan.md` and create a Conventional Commit. Otherwise leave the work unstaged and continue once the needed checks pass. Keep later operational checks open.

## Session handoff

In the existing plan, conversation or PR, identify the authorized scope and design revision, branch and current diff, checked commands and results, unresolved conditions and next permitted action. Preserve private discussion outside public artifacts. On resumption compare that record to the tree. Recheck evidence invalidated by edits.

## Post-Review Remediation Flow

When `specs/{YYYY-MM}/{DD}-{slug}/review.md` returns `CHANGES_REQUESTED` or `BLOCKED`:

1. Read `review.md` completely and list all `BLOCKER` and `MAJOR` findings (`REV-*`).
2. Fix findings on the **same initiative branch** without rewriting history (never run `git commit --amend` on already closed milestones).
3. Add or strengthen tests covering every fixed finding.
4. Run `make ci-fast` (and `make ci-full` when remediation completes), saving logs to `.work/tmp/logs/ci-fast.log`.
5. If explicitly authorized, create semantic commits matching `fix(review): <short summary> (REV-001, ...)` then hand back for another `sdlc-review` pass (which appends `## Re-evaluation` to `review.md`).

## Final Integrated Audit

After closing the final milestone:

1. Re-read `plan.md` to EOF and verify implementation requirements. Report skipped or missing checks. Leave deployment and observation conditions unchecked until separately verified.
2. Run `make ci-full` over the integrated final state and record the result.
3. Inspect `git diff --check` and `git status --short`. Verify authorized commits using `git log --oneline`.
4. Explicitly recommend the next step: run `sdlc-review` (ideally in a clean, independent context) and `sdlc-docs` if applicable.

## Final Response

Deliver a concise, verifiable summary listing: branch, completed milestones, authorized commit hashes if any, outstanding operational conditions, `make ci-fast`/`make ci-full` outcomes, final working tree status, and actual publication status. Only report a push if authorized and verified.
