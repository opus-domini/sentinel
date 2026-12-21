---
name: faber-execution
description: Executes an approved plan milestone by milestone on a dedicated branch. Records verified progress in specs/{YYYY-MM}/{DD}-{slug}/execution.md, reruns project checks after review fixes and requires explicit authorization for commits. Use for implementation and remediation.
---

# Faber Execution

Execute the approved `plan.md`. Keep the design stable. Record progress and verification in `execution.md` under the milestone they concern.

## Check support before opening the project

Run `faber version --json` alone first. Confirm every needed command in `capabilities`. For focused reads and authoring, require protocol 1 in `authoring.limits.version` and the matching role, command, subject, action, selector, fields and phase in `authoring.operations`. Stop before project access if support is missing or unclear. Name the missing capability. Help text and a version number cannot establish support.

Use the established execution commands below. Each operation has its own default. A new operation with `default: false` requires an explicit request for that operation. A passing check cannot supply owner acceptance, authorize execution or approve a change in another record.

| Command | Subject and action | Boundary |
| --- | --- | --- |
| `execution new` | Start the approved execution | Separate authority to create a missing record. Check approval of the exact scope and plan, including amendments. |
| `execution record` | `item` / `done` or `reopen` | In the pinned execution, select open or completed items respectively within one group. |
| `execution record` | `group` / `observe` | Select known milestones or FINAL. Preserve all marks. |
| `execution record` | `EV` / `correct` | Name a prior event and the correction. Keep every prior event. |

A stale digest, changed pin, missing event, unknown finding or invalid transition requires inspection. Never change a baseline, generated index or checkboxes by hand. An executor may cite a finding and cannot resolve it.

Before writing under `.work/`, confirm `work-gitignored` passes in `faber -C "<root>" check --json`. Inspect `faber -C "<root>" work prepare --dry-run --json`. An empty `prepared` list on success means ready. If paths are missing, run `faber -C "<root>" work prepare --json` only for authorized paths. Stop workspace writes on failure or missing authority. Leave existing files and ignore rules intact. Never read or write `.work/notes/`. Read-only analysis can continue in memory.

Use the adopted project directory for `<root>` and the resolved dated spec ID for `<id>`. Substitute each placeholder as one argument.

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

Use `faber -C "<root>" execution list` to locate existing execution records. For formal work run `faber -C "<root>" status <id> --summary --json`, then read the plan and the requirements completely with `faber -C "<root>" plan show <id>` and `faber -C "<root>" requirements show <id>`. Read any existing execution with `faber -C "<root>" execution show <id>`. Compare the plan, open items and prior scope to the actual checkout. An unfamiliar document requires human reading. Keep the fast track available for a bounded fix.

1. Recover the scope and design decisions from the existing conversation, PR or records. Compare the approved revision or identified working diff with current files, including additions. Reuse valid authority. A plan alone does not establish approval. If a required decision is missing, pause only the affected work and identify what remains undecided.
2. Verify the starting revision. In a new repository without a first commit, record the initial tree and follow local policy for work on an unborn branch. Never create a baseline commit without authorization.
3. Verify the target branch in the plan; if currently on the default branch and the plan requires a feature branch, create it before the first edit.
4. Resolve the commands in the plan against the project instructions, test runner and CI. Treat missing commands as verification gaps.
5. Check for drift. Keep the verified requirements and plan unchanged during execution. Record new observations separately. If behavior, ownership or a boundary changes materially, pause that work for the affected scope or design decision. Preserve unrelated progress.

Before starting or resuming formal execution, run `faber -C "<root>" requirements show <id> --index --json` and `faber -C "<root>" plan show <id> --index --json`. Match the index operations under the `requirements` and `plan` roles respectively. Keep the execution role. Check both `approval.state` values for `approved` and the plan’s `approval.requirements` against the current requirements `digest`. The draft identified by `approval.reviewed` predates approval. Preserve historical records that lack a verifiable approval. Report the gap before acting on them.

For an approved plan, run `faber -C "<root>" plan check <id>`. If execution is absent and creation is authorized, run `faber -C "<root>" execution new <id> --json` once. Check an existing record with `faber -C "<root>" execution check <id>`. Check each requirement and plan pin against the approved revision. Stop on a mismatch. Once execution starts, a scope or design change requires a linked dated spec, even before the first event. Never replace a history or edit a digest to bypass the check.

## Work one milestone at a time

For each milestone (`M01`, `M02`, ...):

1. **Implement tasks:** execute each task in order, keeping the codebase buildable and cohesive. Never put disposable scripts or ad-hoc benchmarks among the project's own scripts.
2. **Run validations:**
   - run the checks named in the plan. For a focused test, verify that a matching case passed. Zero matches, skips and successful runner startup do not establish a pass;
   - verify each acceptance scenario. When parsers or validators change, use the repository’s fuzz or property tests if present, otherwise identify the applicable check or record the gap.
3. **Close the milestone:**
   - inspect `git diff --check` and `git status --short`;
   - run the project’s fast checks after the last edit. Capture the real exit status, tested revision or diff and any failures. Keep logs under `.work/tmp/`;
   - record the verified items and concise evidence as described below (if a validation fails or code is reverted, reopen the item);
   - record the phase, tested revision (or explicitly identify an uncommitted diff), exact command, outcome and remaining conditions. CI requires evidence for that revision. Installation needs a running version check. For observation, record the window and qualifying workload;
   - when authorized, stage only the milestone's files including `execution.md` and commit them following the project's convention. Otherwise leave the work unstaged and continue once the needed checks pass. Keep later operational checks open.

At creation, `execution.md` pins the complete requirements and plan, including all decisions. Preserve both from the first byte. For a later fact that changes no rule, record a scoped observation naming the choice, date and source. A changed baseline requires a linked dated spec. A mark or a resolved finding cannot confirm an amendment.

## Record evidence after verification

Read each linked criterion, including all scenarios, examples and constraints. Keep unverified cases open. Use one action per call. Group items verified together in one milestone. Record final checks separately.

Before each pair, take `<exec>` from `records.execution.digest` in `faber -C "<root>" status <id> --summary --json`. Use the actual phase and tested commit or identified working diff for `<snapshot>`. Write the outcome first in `<result>`, including the exact checks and limits. Faber records this text without executing it.

Inspect the first command's proposed changes. Run the second only for the same verified result and unchanged arguments. Keep the actual writer exit separate from its reply. After a conflict or lost reply, wait for confirmed termination. Read the current record and compare the event IDs, text, group, marks, finding links and pins with the proposal. State which changes survive. Matching evidence cannot identify the writer. Preserve concurrent work and stop on uncertainty. Never replay with a fresh digest.

**Complete verified work.** Use comma-separated item IDs for `<items>` or a separate call for final IDs such as `FINAL01`.

```text
faber -C "<root>" execution record <id> --done <items> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --dry-run --json
faber -C "<root>" execution record <id> --done <items> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --json
```

**Reopen invalidated work.** Include affected marked closures in `<reopen>`. Give the reason and comma-separated review IDs in `<findings>`. Omit the entire finding option when unrelated to review.

```text
faber -C "<root>" execution record <id> --reopen <reopen> --finding <findings> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --dry-run --json
faber -C "<root>" execution record <id> --reopen <reopen> --finding <findings> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --json
```

**Verify a repair.** Repeat failed checks. Use the repaired snapshot, fresh evidence and the same finding IDs.

```text
faber -C "<root>" execution record <id> --done <repaired> --finding <findings> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --dry-run --json
faber -C "<root>" execution record <id> --done <repaired> --finding <findings> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --json
```

**Observe without changing marks.** Scope `<group>` to `M01`, a shared observation such as `M01,M02` or `FINAL`.

```text
faber -C "<root>" execution record <id> --observe <group> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --dry-run --json
faber -C "<root>" execution record <id> --observe <group> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --json
```

**Correct a fact.** Cite the original event such as `EV-001`. Keep its text intact. A correction leaves marks unchanged.

```text
faber -C "<root>" execution record <id> --correct <event-id> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --dry-run --json
faber -C "<root>" execution record <id> --correct <event-id> --expect <exec> --phase <phase> --revision "<snapshot>" --evidence "<result>" --json
```

After each write run `faber -C "<root>" execution check <id>` and inspect the updated status and event, including the generated ID, affected group, original correction target, current marks and finding links. An archived mark or a structural check alone cannot prove a result.

## Session handoff

In the execution record, conversation or PR, identify the authorized scope and design revision, branch and current diff, checked commands and results, unresolved conditions and next permitted action. Keep private discussion out of public records. On resumption compare that record to the tree. Recheck evidence invalidated by edits.

## Fix review findings

When addressing findings, including those left open by an approval, follow these steps.

1. Read `faber -C "<root>" review show <id>` in full. Compare `latest_complete.open_findings` in `faber -C "<root>" status <id> --summary --json` with the recorded decisions. Prioritize open blockers and major findings within the authorized scope. A resolved ID or a finding only in a pending round cannot authorize remediation. Stop on inconsistent records.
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
