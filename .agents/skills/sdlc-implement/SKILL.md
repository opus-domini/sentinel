---
name: sdlc-implement
description: Executes an approved specs/{YYYY-MM}/{DD}-{slug}/plan.md milestone by milestone on a dedicated branch, requiring real evidence for every checkbox, CI gates, post-review remediation, and exactly one local Conventional Commit per validated milestone. Use when a plan is approved for implementation or when remediating findings from review.md.
metadata:
  author: faber
  version: "1.4.1"
---

# SDLC Implement

Execute an approved `plan.md` as a living checklist and delivery contract. Never treat the plan as a loose suggestion, and never check off an item without verifiable evidence.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, `plan.md`, and the referenced `spec.md` completely before editing code;
- write code, comments, CLI/API copy, and Conventional Commits in English (`en`), and write `plan.md` evidence updates in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- check the current branch and `git status --short`; create or resume the branch specified in the plan (never discard, `reset`, or `stash` preexisting user changes);
- execute one milestone at a time in dependency order;
- honor all architectural boundaries (`depguard` in `.golangci.yml`), style conventions, and public contracts;
- write high-signal behavioral tests alongside every change (Anti-Test-Theater rule below); never comment out, `.Skip`, or weaken assertions to force green builds;
- mark `[x]` only after real evidence exists and was produced after the last edit;
- create exactly 1 local Conventional Commit at the close of each fully validated milestone;
- store all local test results (`test-results/`), coverage profiles, logs, temporary scripts, benchmarks, previews, and scratch outputs exclusively under `.work/tmp/` (`.work/tmp/logs/`, `.work/tmp/bench/`, `.work/tmp/previews/`, `.work/tmp/coverage.out`), never at repository root; never read `.work/tmp/previews/` as requirements or copy prototype HTML/CSS into production code, and never stage `.work/`, secrets, binary media or HTML previews in `specs/`, or unrelated files;
- never run `push`, `amend` on a closed milestone, PR creation, or deployment without explicit instruction.

## Anti-Test-Theater Rule

- Write tests that prove observable invariants, contracts, error paths, negative cases, and real edge cases.
- Place a `// AC-xx: <short title>` comment directly above each test function or `t.Run` subtest that proves an acceptance criterion from `spec.md`.
- For parsers, normalizers, validators, and security-sensitive paths, add native Go `Fuzz*` targets with a clean seed corpus.
- Never write hollow tests solely to raise line coverage: no `_ = fn()`, no getter/setter-only tests, and no mocks that merely mirror the implementation.

## Using `git worktree` (4-Trigger Rule)

Work on the standard local branch when only one task is active. Create a sibling worktree outside the repository root at `../.worktrees/<repo>/<slug>` (**never** inside the repo root, to prevent dirty working trees, accidental `go test ./...` traversal, or linter noise) only when one of these 4 triggers applies:

1. **Parallel execution:** multiple agents or independent workstreams editing the same repository concurrently.
2. **Active baseline comparison:** side-by-side A/B benchmarking or regression diagnosis against `main`.
3. **Urgent hotfix or review with a dirty tree:** switching to another branch without disturbing work in progress.
4. **Clean isolated verification:** building or auditing on a clean checkout without touching local state.

Safe creation and cleanup example:

```bash
git worktree add ../.worktrees/<repo>/<slug> -b <branch> main
# ... validated work ...
git worktree remove ../.worktrees/<repo>/<slug>
```

## Required Preflight

1. Resolve `plan.md` and read it to EOF.
2. Verify that a baseline commit exists (`git rev-parse --verify HEAD`, and `git rev-parse --verify main` when branching from `main`). If the repository has no commits yet (for example, a freshly scaffolded repo before its baseline commit), **stop immediately without creating a branch or editing files** and ask the human to run `make tidy && make ci-fast` and commit the baseline first. Never auto-commit the scaffold on the human's behalf.
3. Verify the target branch in the plan; if currently on `main` and the plan requires a feature branch, create it before the first edit.
4. Confirm real `Makefile` targets and verify `scripts/go-test-nonempty.sh` exists.
5. Check for factual drift between the plan and current code; if found, update the plan description while preserving WBS IDs and recording the technical reason.

## Milestone-by-Milestone Execution

For each milestone (`M01`, `M02`, ...):

1. **Implement tasks:** execute each task in order, keeping the codebase compilable and cohesive. Disposable scripts or ad-hoc benchmarks belong in `.work/tmp/bench/` (never at repo root or under `scripts/`).
2. **Run validations:**
   - execute each named test via `scripts/go-test-nonempty.sh <TestName> -run '^<TestName>$' <package>` and record the command output as concise evidence in `plan.md`;
   - verify BDD/EARS scenarios and run `make fuzz` whenever parsers or validators change.
3. **Close the milestone:**
   - inspect `git diff --check` and `git status --short`;
   - update checkboxes and concise evidence in `plan.md` (if a validation fails or code is reverted, uncheck back to `[ ]`);
   - run `make ci-fast` after the last edit, capturing the real exit code without masking it behind a pipe (`mkdir -p .work/tmp/logs && make ci-fast > .work/tmp/logs/ci-fast.log 2>&1; echo EXIT=$?`);
   - include the updated `plan.md` in the milestone commit (since `specs/` is versioned);
   - run explicit `git add` only for the milestone's files and create the local Conventional Commit;
   - start the next milestone only after the commit is confirmed.

## Post-Review Remediation Flow

When `specs/{YYYY-MM}/{DD}-{slug}/review.md` returns `CHANGES_REQUESTED` or `BLOCKED`:

1. Read `review.md` completely and list all `BLOCKER` and `MAJOR` findings (`REV-*`).
2. Fix findings on the **same initiative branch** without rewriting history (never run `git commit --amend` on already closed milestones).
3. Add or strengthen tests covering every fixed finding.
4. Run `make ci-fast` (and `make ci-full` when remediation completes), saving logs to `.work/tmp/logs/ci-fast.log`.
5. Create semantic commit(s) matching `fix(review): <short summary> (REV-001, ...)` and hand back for another `sdlc-review` pass (which appends `## Re-evaluation` to `review.md`).

## Final Integrated Audit

After closing the final milestone:

1. Re-read `plan.md` to EOF and verify no unchecked `[ ]` items, stray `TODO`s, or skipped tests remain.
2. Run `make ci-full` over the integrated final state and record the result.
3. Check `git log --oneline` (one coherent commit per milestone plus any `fix(review):` commits) and a clean `git status --short`.
4. Explicitly recommend the next step: run `sdlc-review` (ideally in a clean, independent context) and `sdlc-docs` if applicable.

## Final Response

Deliver a concise, verifiable summary listing: branch, completed milestones, local commit hashes, `make ci-fast`/`make ci-full` outcomes, final working tree status, and explicit confirmation that no `push` occurred.
