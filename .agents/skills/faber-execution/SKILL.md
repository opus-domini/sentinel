---
name: faber-execution
description: Executes an approved plan milestone by milestone on a dedicated branch. Records verified progress in specs/{YYYY-MM}/{DD}-{slug}/execution.md, reruns project checks after review fixes and requires explicit authorization for commits. Use for implementation and remediation.
---

# Faber Execution

Execute the approved `plan.md`. Keep the design stable. Record progress and verification in `execution.md` under the milestone they concern.

Before the first write under `.work/`, run `faber check` and stop if `work-gitignored` fails. `.work/notes/` belongs to the person: never read it as input or write to it.

## Ground rules

Follow the user's instructions first, then repository policy, then the approved plan and these defaults. Separate permission to implement from permission to commit, publish, install or change a running service.

When invoking this skill:

- read the project instructions and `specs/README.md` before editing code;
- follow the project's conventions for code, comments, user-facing text and commit messages, and write `execution.md` evidence in the language of the plan;
- check the current branch and `git status --short`; create or resume the branch the plan names (never discard, `reset`, or `stash` preexisting user changes);
- execute one milestone at a time in dependency order;
- honor all architectural boundaries declared by the project, style conventions, and public contracts;
- write behavioral tests alongside every change (see the rule below); never comment out, skip or weaken an assertion to make a build pass;
- mark `[x]` only after real evidence exists and was produced after the last edit;
- keep each milestone independently reviewable. Only commit when the user explicitly authorizes it, including review fixes;
- store logs, coverage profiles, scratch scripts and benchmarks in `.work/tmp/`, never at the repository root; never read `.work/tmp/previews/` as requirements or copy HTML or CSS from a preview into production code, and never stage secrets or unrelated files;
- never push, amend a closed milestone, open a PR or deploy without explicit instruction.

## Tests must be able to fail

- Write tests that prove observable invariants, contracts, error paths, negative cases, and real edge cases.
- Include adversarial inputs and edge cases for parsers and validators. Use the project’s own fuzzing or property-test tools when available.
- Never write test theater: tests that exist only to raise line coverage. That means no call whose result is discarded, no test that only reads a field back, and no mock that merely mirrors the implementation.

## When to use a `git worktree`

Work on the standard local branch when only one task is active. Create a worktree only when one of these four cases applies, as a sibling of the repository at `../.worktrees/<repo>/<slug>`, resolved from the repository root. Never create it inside the repository: it dirties the working tree and pollutes test discovery and linters. Remove it once the work is validated.

1. **Parallel execution:** multiple agents or independent workstreams editing the same repository concurrently.
2. **Baseline comparison:** side-by-side benchmarking or regression diagnosis against the default branch.
3. **Urgent hotfix or review with a dirty tree:** switching to another branch without disturbing work in progress.
4. **Clean verification:** building or auditing on a clean checkout without touching local state.

## Before the first edit

Use `faber execution list` to locate existing execution records. For formal work run `faber status <id>`, then read the plan and the requirements completely with `faber plan show <id>` and `faber requirements show <id>`. Read any existing execution with `faber execution show <id>`. Compare the plan, open items and prior scope to the actual checkout. An unfamiliar document requires human reading. Keep the fast track available for a bounded fix.

1. Recover the scope and design decisions from the existing conversation, PR or records. Compare the approved revision or identified working diff with current files, including additions. Reuse valid authority. A plan alone does not establish approval. If a required decision is missing, pause only the affected work and identify what remains undecided.
2. Verify the starting revision. In a new repository without a first commit, record the initial tree and follow local policy for work on an unborn branch. Never create a baseline commit without authorization.
3. Verify the target branch in the plan; if currently on the default branch and the plan requires a feature branch, create it before the first edit.
4. Resolve the commands in the plan against the project instructions, test runner and CI. Treat missing commands as verification gaps.
5. Check for drift. Keep the verified requirements and plan unchanged during execution. Record new observations separately. If behavior, ownership or a boundary changes materially, pause that work for the affected scope or design decision. Preserve unrelated progress.

For an approved plan, run `faber plan check <id>`. If execution is absent, run `faber execution new <id>` once. Check an existing record with `faber execution check <id>`. If the recorded digests differ from the requirements or plan, compare the revisions before proceeding. Never replace a history or edit a digest to bypass the check.

## Work one milestone at a time

For each milestone (`M01`, `M02`, ...):

1. **Implement tasks:** execute each task in order, keeping the codebase buildable and cohesive. Never put disposable scripts or ad-hoc benchmarks among the project's own scripts.
2. **Run validations:**
   - run the checks named in the plan. For a focused test, verify that a matching case passed. Zero matches, skips and successful runner startup do not establish a pass;
   - verify each acceptance scenario. When parsers or validators change, use the repository’s fuzz or property tests if present, otherwise identify the applicable check or record the gap.
3. **Close the milestone:**
   - inspect `git diff --check` and `git status --short`;
   - record the verified items and concise evidence as described below (if a validation fails or code is reverted, reopen the item);
   - run the project’s fast checks after the last edit. Capture the real exit status, tested revision or diff and any failures. Keep logs under `.work/tmp/`;
   - record the phase, tested revision (or explicitly identify an uncommitted diff), exact command, outcome and remaining conditions. CI requires evidence for that revision. Installation needs a running version check. For observation, record the window and qualifying workload;
   - when authorized, stage only the milestone's files including `execution.md` and commit them following the project's convention. Otherwise leave the work unstaged and continue once the needed checks pass. Keep later operational checks open.

## Record evidence after verification

Record with `faber execution record`, one action in one milestone or the final checks per call, naming only the items actually verified. `faber execution record --help` lists the flags and shows complete examples. Take the `execution.md` digest for `--expect` from `faber status <id>`. The tested revision identifies a distinct code snapshot.

Use `--dry-run` to inspect the edit. Use `--reopen` instead of `--done`, with the reason, when evidence is invalidated. Include a previously checked closure when reopening its work. Refresh status after a conflict. Never retry by substituting a fresh digest without inspecting the intervening changes. The CLI records a claim and never executes the supplied text.

For a validation, read the linked criteria in full. Check every assigned scenario, example and constraint. Identify any unverified cases in the evidence and keep the validation open until its checks pass.

The generated checklist links each short title to its plan section. Do not copy the implementation details into the execution record. Use a single event for items verified together in the same group. Write the outcome first. For complex results use separate paragraphs in `--evidence` for commands, observations and limits. Use the stable `EV-001` ID to refer to an event across edits. An Archived entry only preserves an earlier mark. It cannot serve as proof of a new run.

Keep the checklist and history together under each milestone. Use `--done FINAL01` for a verified final check. Use `--observe M01`, `--observe M01,M02` for one observation shared by two milestones, or `--observe FINAL` for a result without a change of state. Use `--correct EV-001` for a factual correction to an earlier event. Reopen invalidated work explicitly. Keep the original event intact. Run `faber execution check <id>` after recording and inspect the updated status.

## Session handoff

In the execution record, conversation or PR, identify the authorized scope and design revision, branch and current diff, checked commands and results, unresolved conditions and next permitted action. Keep private discussion out of public records. On resumption compare that record to the tree. Recheck evidence invalidated by edits.

## Fix review findings

When addressing findings, including those left open by an approval, follow these steps.

1. Read it completely with `faber review show <id>` and list all `BLOCKER` and `MAJOR` findings (`REV-*`).
2. Attach the relevant `--finding REV-001,REV-002` to each related event. Reopen only affected work and its marked closure criteria. Reopen any invalidated final checks in a separate call. Record a fresh result with the same finding IDs. An observation or a correction can also refer to a finding. Only the independent reviewer closes one.
3. Fix findings on the **same branch** without rewriting history (never run `git commit --amend` on already closed milestones).
4. Add or strengthen tests covering every fixed finding.
5. Repeat the failing check, the project’s fast checks and the integrated checks when the fixes are done.
6. If explicitly authorized, commit the fixes following the project's convention and name the findings each commit resolves, for example `fix(review): reject the inclusive cutoff (REV-001)`. Then hand back for another `faber-review` pass, which appends a new numbered evaluation to `review.md` and refreshes its Markdown index.

## Final integrated check

After closing the final milestone:

1. Re-read `plan.md` and `execution.md` to the end and verify implementation requirements. Report skipped or missing checks. Leave deployment and observation conditions unchecked until separately verified.
2. Run the integrated checks defined by the project and record the result.
3. Inspect `git diff --check` and `git status --short`. Verify authorized commits using `git log --oneline`.
4. Explicitly recommend the next step: run `faber-review` (ideally in a clean, independent context) and `faber-docs` if applicable.

## Final response

Summarize the branch, verified milestones, actual commands and outcomes, outstanding conditions, working tree state and publication status. Distinguish local evidence from remote CI, installation and a running service.
