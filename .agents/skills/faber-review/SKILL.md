---
name: faber-review
description: Performs an independent, adversarial audit of a change diff against requirements.md, plan.md, execution.md, the project instructions, security, test quality and documentation, saving the verdict to specs/{YYYY-MM}/{DD}-{slug}/review.md. Use before opening or approving a Pull Request and for re-evaluations after fixes.
---

# Faber Review

Try to prove that the change does not do what it says. Work in a fresh session whenever you can.

`<root>` is the adopted project directory and `<id>` is the dated ID of the spec. Pass each one as a single argument.

## What you write

You write only `review.md`, and only through `faber review record`. Its first section is computed and its evaluations are history, so never edit that file. You change nothing else: no code, test, documentation, plan, branch or commit.

The verdict is yours. Neither an approved plan, a passing check nor the author of the change can give it, and an approval gives nobody permission to publish.

- `approved`: no open `blocker` or `major` finding, and no criterion that failed or has no proof.
- `changes requested`: an open `major` finding, or at least two `minor` ones.
- `blocked`: an open `blocker` finding.

Each finding has one severity, which never changes.

- **blocker:** a real bug, a security hole, a broken contract or requirement, or a required check that fails.
- **major:** a test that cannot fail, a claim without proof, a relevant edge case, coupling that could be avoided, or documentation that says something else.
- **minor:** clarity, naming or ergonomics without a functional risk.
- **suggestion:** an idea for later.

## Before you write

1. Keep the value of `project` from `faber -C "<root>" status <id> --summary --json` before you read anything else. It names the revision, the content of the project and the last evidence. The evaluation covers exactly that.
2. Read the project instructions, `specs/README.md`, the requirements, the plan, the execution and the whole diff, with the files that are not committed. Check who approved the scope and the plan.
3. If there is no review yet, `faber -C "<root>" review new <id>` starts one. That freezes the requirements and the plan, so confirm with the owner that this is the moment.
4. If there is one, read `faber -C "<root>" review show <id>`. `--index` says where each finding and criterion stands, and `--item` shows everything that was said about one.

Checks can write files. Look at the definition of a command before you run it. If it can touch what you review, or if the tree holds unrelated changes, work in a disposable `git worktree` beside the repository, in `../.worktrees/<repo>/review-<slug>`. Reproduce the uncommitted files there and compare them before you test. Run `faber -C "<root>" work prepare` in that checkout before the first write under `.work/`. If you cannot reproduce the change safely, say so in a `limit` and do not pass the criteria that depend on it.

### What to look for

1. **Requirements.** Is each criterion satisfied, with every scenario and example, by a check that ran after the last edit? Did the change do something that nobody asked for? Is each risk met as the plan says?
2. **Boundaries.** Do the imports, the layers, the contracts and the errors follow the rules of the project?
3. **Correctness.** Try races, empty and zero values, timeouts, cleanup, exit codes and repeated calls.
4. **Security.** Try inputs, paths, symlinks, commands, permissions and secrets in the diff.
5. **Tests.** For each one, say what would make it fail. Reject an empty filter, a skipped match, a missing assertion and a mock that repeats the code.
6. **Documentation.** Does it say what the product does now?

A mark in the execution is a claim. Read the evidence and its limits, and run the check yourself.

## Write

Finish the audit first. One command records a whole evaluation. Supply one JSON array on stdin. `title` says the result in one line that a person understands without the rest. Each other operation is one line or one passage.

```json
[
  {"op": "title", "text": "A request at the deadline is still accepted"},
  {"op": "verdict", "text": "blocked"},
  {"op": "limit", "text": "One time zone. The two callers were read and not run."},
  {"op": "finding", "ids": ["REV-001"], "severity": "blocker", "title": "The deadline itself is accepted", "where": "`expiry.sh:3`", "text": "A request at noon returns 0. AC-01 asks for a refusal at the deadline.", "fix": "Refuse when the hour is equal, and test noon."},
  {"op": "fail", "ids": ["AC-01"], "findings": ["REV-001"], "text": "The request at noon was accepted. EV-001 tested 11:59 and 12:01 only."},
  {"op": "pass", "ids": ["AC-02"], "text": "A hold from the day before expired."},
  {"op": "checks", "text": "I ran `sh expiry-check.sh` at 11:59, 12:00 and 12:01, and read the diff of `expiry.sh`."}
]
```

| Operation | When |
| --- | --- |
| `limit` | Something that you did not check, one operation for each: a platform, a scenario, a missing tool, an open finding that you did not look at. A reader sees the limits beside the verdict, so an approval without them claims that you checked everything. |
| `finding` | A new problem. Take the next number from `next_finding`. Give the place, the proof with its effect, and the repair. |
| `resolve`, `partial`, `open` | You checked an earlier finding. Say what you ran or read, and name the entry of the repair. |
| `pass` | You checked the whole criterion now. |
| `carry` | It passed before and nothing that it depends on changed. Say what you compared. |
| `fail`, `missing` | A case failed, or nothing proves it. Name the case, and the open finding that says what to repair. |
| `defer` | It belongs to a later phase. Name the phase and what completes it. |
| `text` | Context that a reader needs before the findings. Most evaluations need none. |
| `checks` | The commands that you ran, their results and what would have made them fail. |

Every criterion needs one result. Group criteria on one line only when the same sentence is true for each of them. Write `EV-003`, `EVAL-001` or `REV-002` in plain words, and Faber links them.

Take `<review>` from `records.review.digest` in the summary, and `<project>` from the value that you kept. Preview the evaluation, read its warnings, and record the same input.

```text
faber -C "<root>" review record <id> --expect <review> --read "<project>" --input - --dry-run --json
faber -C "<root>" review record <id> --expect <review> --read "<project>" --input - --json
```

- **A refusal** says which claim cannot stand. Correct the claim, never the evidence.
- **A project that changed** while you read is outside this evaluation. Check the difference and take the new value, or publish what you read with a `limit` that names the change.
- **A stale digest** means that someone else wrote first and nothing of yours was recorded. Read their evaluation before you decide what yours still adds.
- **A lost reply**: send the same call again. Faber refuses it if the first one was recorded.

### Evaluate a repair

Start from the open findings and the evidence recorded since. Verify each repair yourself. Carry a criterion for what you compared, never because the last verdict was good. If a resolved problem is back, or a severity was wrong, raise a new finding that names the old one.

```json
[
  {"op": "title", "text": "Noon is refused, and the reply still calls the hold valid"},
  {"op": "verdict", "text": "changes requested"},
  {"op": "text", "text": "The repair changed `expiry.sh` alone, so the callers were not read again."},
  {"op": "resolve", "ids": ["REV-001"], "text": "I ran `sh expiry-check.sh` at noon and it refused the hold. EV-004 is the repair."},
  {"op": "finding", "ids": ["REV-002"], "severity": "major", "title": "The reply contradicts the refusal", "where": "`expiry.sh:9`", "text": "The refused hold gets the text of a valid one.", "fix": "Say that the hold expired, and test the text."},
  {"op": "missing", "ids": ["AC-01"], "findings": ["REV-002"], "text": "No check reads the reply."},
  {"op": "carry", "ids": ["AC-02"], "text": "`git diff` since EVAL-001 does not touch the comparison of days."},
  {"op": "checks", "text": "I ran `sh expiry-check.sh` at 11:59, 12:00 and 12:01, and read the reply of each request."}
]
```

## Check and hand over

Run `faber -C "<root>" review check <id>`. It reads the structure and not your judgment, so a review that blocks the change passes it. Verify that the report is the only file that you changed in the reviewed checkout, and remove the worktree that you created.

Report the path, the scope, the verdict, its limits, the open findings by severity and what nobody verified.
