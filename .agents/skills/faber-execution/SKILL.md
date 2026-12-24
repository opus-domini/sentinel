---
name: faber-execution
description: Executes an approved plan milestone by milestone on a dedicated branch. Records verified progress in specs/{YYYY-MM}/{DD}-{slug}/execution.md, reruns project checks after review fixes and requires explicit authorization for commits. Use for implementation and remediation.
---

# Faber Execution

Carry out the approved plan, and record what the checks proved.

`<root>` is the adopted project directory and `<id>` is the dated ID of the spec. Pass each one as a single argument.

## What you write

You write the code, the tests and the documentation that the plan names. In the spec you write only `execution.md`, and only through `faber execution record`. Its first section is computed and its entries are history, so never edit that file. The requirements and the plan are frozen.

- **Permission to implement is not permission to publish.** Commit, push, open a pull request, release or change a running service only when the owner said so.
- **Record a result only after the check ran on the last edit.** A later edit makes the result old.
- **A test must be able to fail.** Prove a behavior, an error, a boundary or an invariant. Leave out a test that discards its result, reads a field back or repeats the implementation in a mock. Never skip or weaken an assertion to make a build pass.
- **A finding is closed by the reviewer.** You record the repair.

## Before you write

1. Read the project instructions and `specs/README.md`.
2. Read `faber -C "<root>" status <id> --summary --json`. Both approvals must be `approved`. If one is not, stop and tell the owner what waits for them.
3. Read `faber -C "<root>" requirements show <id>` and `faber -C "<root>" plan show <id>` completely, and `faber -C "<root>" execution show <id>` if there is an execution. When you resume, compare the last entries with the tree. An edit since then can make a result old.
4. Look at the branch and at `git status --short`. Create or resume the branch that the plan names. Never discard, reset or stash a change that you did not make.
5. Resolve each command of the plan against the project. Tell the owner about one that does not exist.
6. If there is no execution yet, run `faber -C "<root>" execution new <id>`. From then on a change of scope or design is a new spec that links this one.

Work in the present checkout. Create a `git worktree` only for parallel work, to compare with another revision, for a hotfix over a dirty tree, or to verify on a clean one. Put it beside the repository in `../.worktrees/<repo>/<slug>`, and remove it when you finish.

Run `faber -C "<root>" work prepare` before the first write under `.work/`. Logs, profiles and scratch files go to `.work/tmp/`. Never read or write `.work/notes/`.

## Write

Take one milestone at a time, in order.

1. Do its tasks, with the tests that cover them.
2. Run its validations. Read each criterion with all its scenarios, examples and constraints. A filter that matched nothing, a skipped test and a runner that only started prove nothing.
3. Run the project's fast checks after the last edit, and read `git diff --check` and `git status --short`.
4. Record the result.
5. If you may commit, commit the files of the milestone together with `execution.md`.

If the behavior, a boundary or the scope would have to change, stop that part and ask the owner.

### Record a result

Record when a milestone reaches a result, not after each command. One entry covers what you verified together. Supply one JSON array on stdin. `title` says the result in one line that a person understands without the rest. Each other operation is one line of the entry.

```json
[
  {"op": "title", "text": "The deadline itself is refused"},
  {"op": "done", "ids": ["M01.TASK01"]},
  {"op": "pass", "ids": ["M01.VAL01"], "text": "`sh expiry-check.sh`: 3 passed, and 1 failed with `-le` as expected."},
  {"op": "limit", "ids": ["M01.VAL01"], "text": "one time zone. The two callers were not run."}
]
```

| Operation | When |
| --- | --- |
| `done` | Tasks are finished. A text is optional, because the checks prove them. |
| `pass`, `fail` | A check ran. Give the command and the figure that decides it, and where it ran if that was not this checkout. A check that already holds can pass again after a later edit. |
| `reopen` | A mark no longer holds. Give the cause. Faber reopens the closure of the milestone and the final checks with it. |
| `limit`, `lift` | What the evidence does not cover stays in view until an entry lifts it. |
| `observe` | A fact worth keeping that changes no mark. |
| `correct` | An earlier entry says something wrong. Name it in `entries`. |
| `text` | A cause, a table or an output that no line can hold. Most entries need none. |

Put the ID of a finding, such as `REV-001`, in `findings` on each line that it explains. Quote only the output that proves the result.

Take `<exec>` from `records.execution.digest` in the summary. Preview the entry, compare it with what you saw, and record the same input.

```text
faber -C "<root>" execution record <id> --expect <exec> --input - --dry-run --json
faber -C "<root>" execution record <id> --expect <exec> --input - --json
```

- **A warning** names an earlier milestone that is still open. Close it first, or tell the owner why the order changed.
- **A stale digest** means that someone else wrote first and nothing of yours was recorded. Read the new entries, leave out what they already say and preview the rest. Stop if one contradicts your result.
- **A lost reply**: send the same call again. Faber refuses it if the first one was recorded.

### Repair the findings of a review

1. Read `faber -C "<root>" review show <id>`. The open findings are in `latest_evaluation.open_findings` of the summary. Start with the blockers and the major ones.
2. Reopen only the affected items, with the finding on the line that gives the cause.
3. Repair on the same branch without rewriting history. Add a test that fails without the repair.
4. Repeat the failed check and the fast checks, and record them with the same finding.
5. If you may commit, name the findings in the message, such as `fix(review): refuse the exact deadline (REV-001)`.

## Check and hand over

After the last milestone, run the final checks and record them. Leave open what needs a published or installed result. Then run `faber -C "<root>" execution check <id>` and read `faber -C "<root>" status <id>`.

Report the branch, the milestones that are closed, the commands with their results, what stays open, the state of the tree and what was published. Keep apart what you saw on this machine, in remote CI and in a running service. Recommend `faber-review` in a fresh session, and `faber-docs` if the documentation has to follow.
