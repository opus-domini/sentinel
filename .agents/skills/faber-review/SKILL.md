---
name: faber-review
description: Performs an independent, adversarial audit of a change diff against requirements.md, plan.md, execution.md, the project instructions, security, test quality and documentation, saving the verdict to specs/{YYYY-MM}/{DD}-{slug}/review.md. Use before opening or approving a Pull Request and for re-evaluations after fixes.
---

# Faber Review

Act as an independent technical reviewer (ideally in a fresh session/context) to audit the actual implementation against the requirements, plan, architecture, and production risks.

## Check support before opening the project

Run `faber version --json` alone first. Check each needed command in `capabilities`. For focused reads and authoring, require protocol 1 in `authoring.limits.version` and the requested role, command, subject, action, phase, selector, relations and fields in `authoring.operations`. A guarded edit needs both `review edit` and `review reconcile`, plus the focused reads below. If support is missing or uncertain, report the gap and stop before project access, including help and read-only probes. Never substitute a direct edit after a refusal. Inspect `generated` for additional effects to grant separately. Keep those effects out of the operation array.

For each authorized change, check the exact row in `authoring.operations`. Use the reviewed `review edit` workflow below for `default: true`. A row with `default: false` needs explicit opt-in for that operation on this task. Check the entire batch before preparing it. If any operation lacks authority or required opt-in, stop without publishing a subset. List each link on its operation's grant and grant each generated effect separately. Permission to set `next` grants no verdict. A capability, passing check or approved plan gives no independent review authority.

## What this skill may write

This skill writes **exclusively** to the review record. It is strictly read-only across the rest of the repository: never edit product code, tests, `docs/`, `plan.md`, commits, or branches.

Check the `Status` of the requirements separately from that of the plan. Follow declared questions to their effective decisions and verify authority, delegation limits and outstanding amendments. A suggestion, an observation or a resolved finding supplies no approval by itself. Preserve the dates of change and confirmation.

Use the adopted project directory for `<root>` and the resolved dated spec ID for `<id>`. Substitute each placeholder as one argument.

## Inspect a review

For a lookup, choose the narrowest relevant command. Discover rounds with the index, inspect a known evaluation directly or select one result, finding, decision or named field in that evaluation.

```text
faber -C "<root>" review show <id> --index --json
faber -C "<root>" review show <id> --round <round> --json
faber -C "<root>" review show <id> --round <round> --item <subject> --json
```

Check the path, digest and selected ID. Use `latest_complete` for the last completed verdict and its open findings. A selected `recorded` round may be older. A proposal in `pending` cannot resolve a finding. If the record is unavailable or invalid, report the diagnostic and withhold conclusions. `review show --index` only reads. The separate `review index` command rewrites the Markdown index.

## Ground rules for an independent audit

When conducting an independent audit, follow these steps.

- read the project instructions, `requirements.md`, `plan.md`, `execution.md` when present, and the full branch diff (`git diff <base>...HEAD` or the range you were given);
- write in the language of the record: the first line of a new draft names it;
- for uncommitted work, include the relevant tracked and new files and identify the working diff explicitly. Never require a commit solely to perform a review;
- inspect real source code and tests; compare declarations in the plan with `faber -C "<root>" execution check <id>`, event IDs and actual results. A marked item alone proves no outcome;
- record the starting status and scoped diff. Inspect the commands in the plan and their definitions before running them. Builds can rewrite assets, install dependencies or change lockfiles;
- isolate verification if a command may affect reviewed files or if unrelated changes are present. Create a detached worktree as a sibling of the repository at `../.worktrees/<repo>/review-<slug>`, resolved from the repository root. Reproduce the scoped changes there, including staged and unstaged content, deletions, new files and modes. Compare the reproduced diff and file contents with the intended scope before testing. A clean HEAD alone cannot verify uncommitted changes;
- before running checks that write under `.work/`, use the disposable verification checkout as `<root>`. Require `work-gitignored` to pass in `faber -C "<root>" check --json`. Inspect `faber -C "<root>" work prepare --dry-run --json`. If preparation is needed and permitted there, run `faber -C "<root>" work prepare --json`. On refusal, missing authority or unclaimed files, stop those checks and report the gap. Never change ignore rules or prepare the original checkout during a review;
- run the project fast checks only where they preserve the original checkout. Return to the reviewed project for review commands. Check the original status and diff again before writing the report. Remove only the disposable worktree you created after inspecting its changes. If the scope cannot be reproduced safely, record the verification gap and withhold approval for any affected criterion. Never discard a contributor's files.

## What to audit

Follow declared goals and non-goals to check scope. For each risk, compare the safeguard with the actual rule, the example with the validation and the outcome with the reviewed revision. Report uncovered cases. A passing criterion alone cannot establish that a risk has disappeared or that anyone accepted it. Check the original decision, authority and date.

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

A new evaluation starts as `PENDING`. Supply one verdict only after independently assessing the whole round. Report any incomplete draft separately.

## Record the independent decision

Locate prior audits with `faber -C "<root>" review list`. Inspect `faber -C "<root>" status <id> --summary --json`, including diagnostics, `latest_complete` and `pending`.

- Absent record — opening a review closes scope and design edits, approvals and research edits immediately. A review of pending requirements is possible. Confirm this is the intended point to freeze them and creation is authorized. Run `faber -C "<root>" review new <id> --json` once. Set the actual phase and revision of `## EVAL-001`.
- Existing record — read `faber -C "<root>" review show <id>`. Resume a pending round only for the same scope, phase and snapshot. Stop on an unrelated draft or unexplained inconsistency. For a new round after a complete evaluation, follow the re-evaluation procedure below.

For a limited edit, change only the requested fields in the pending round. For example, a request to update `next` alone preserves every other field and the pending verdict. For a full audit, fill all five sections and verify the Date, Phase, Revision and Verdict lines. Identify the actual diff, commands and outcomes. Preserve generated headings and stable tokens in every language.

- Assess requirements, boundaries, correctness, security, test quality and documentation separately. Include source locations, impact, proof and remedy for each issue.
- Judge the whole AC, including shared constraints, every scenario and each example row. Name the specific case behind a gap or failure in the explanation. Supply one top-level result per criterion, for example `- AC-01: PASS — command and observed result`. Use PASS, FAIL, MISSING or DEFERRED. Name the later phase and completion condition for each deferral. A gap in the current phase prevents approval.
- Add each new finding as `#### REV-001: Short title [MAJOR]` with a fresh ID and one listed severity. Write an explicit finding-free statement if none were found.

## Re-evaluation after fixes

Inspect the changed revision independently. Preserve prior rounds byte for byte. Take `<review>` from `records.review.digest` in the summary. Use the actual phase and commit or identified working diff. Verify that the proposed round has a new phase and revision pair before appending.

```text
faber -C "<root>" review reassess <id> --expect <review> --phase <phase> --revision "<snapshot>" --dry-run --json
faber -C "<root>" review reassess <id> --expect <review> --phase <phase> --revision "<snapshot>" --json
```

On conflict or a lost reply, confirm termination and inspect the actual round, digest and index. Do not repeat a creation, reassessment or index refresh automatically. Fill only the newly appended round. Record current evidence for each criterion and each prior open finding, such as `- REV-001: RESOLVED — regression test and result`. Use PARTIAL or OPEN where appropriate. Give new findings fresh IDs and supply the new verdict.

For each AC, distinguish a new verification from reused evidence. Send IDs in `sources`, for example `["EV-003","EVAL-001"]`. Faber renders `[EV-003](execution.md#ev-003)` and `[EVAL-001](#eval-001)`. Keep those generated links out of `evidence` and `text`. Explain which behavior, inputs and revision were checked and why the proof still applies. Use one common verification description in section 2 when several results share it. Never inherit a pass from the last verdict. An archived mark alone cannot establish what ran. For DEFERRED give the owner, later phase and completion condition. Link each finding decision to the repair event when available. Only the reviewer may resolve a finding.

The reviewed `review edit` workflow generates the index when required. If a person edited the Markdown directly and authorized an index refresh, rerun `faber -C "<root>" status <id> --summary --json`. Verify the edited record before using its new digest in `faber -C "<root>" review index <id> --expect <current-review> --json`. Check the latest complete and pending links and the newest-first table in Markdown. Run `faber -C "<root>" review check <id>`. This checks structure and consistency. A well-formed BLOCKED report passes that check. Return path, scope, verdict, open severity counts and gaps. Verify that the only reviewed-checkout write was the report.

## Guarded review edits

Use the `review` role only as the independent reviewer. A role string cannot establish independence. Keep the complete proposal, reference and receipt outside the reviewed checkout. Do not create helper files, archives or scripts there.

### Select the pending field

Consult `faber -C "<root>" review edit --help`. Read the index, the last pending round and each affected field as above. Only that pending round is editable. Check the dated ID, matching digests, eligibility, reasons, line range, incoming links, citations and exact `value` in `pending.fields`. Stop on ambiguity, a different snapshot, an unsupported format or an unexpected destination.

### Fix the scope before the operation

Record the origin without private details, role, exact destination, required effects, permitted additional effects if any, and exclusions. Give every grant the same `round` selector. For example, this narrow scope permits one result in an existing draft.

```json
{"origin":"Independent boundary review","role":"review","destination":"specs/<id>/review.md","required":[{"op":"set-result","target":"AC-01","selector":{"round":"EVAL-002"},"links":[{"relation":"Cites","id":"EV-004"}]}],"exclude":["create","complete"]}
```

Send one nonempty JSON array on stdin. Include `round` in each operation. Except for `add-finding`, supply `old` exactly as read, including `""` for a template slot. Each action below needs its own authority. Change each existing field at most once per batch.

```json
[{"op":"set-result","round":"EVAL-002","id":"AC-01","old":"","status":"PASS","evidence":"The regression check now rejects a request at noon.","sources":["EV-004"]}]
```

| Operation | Grant target | Input and limits |
| --- | --- | --- |
| `set-field` | `date`, `phase`, `revision` | Give `field` and single-line `text` for the actual snapshot. Use YYYY-MM-DD for the date. |
| `set-field` | `summary`, `verification`, `findings`, `next` | Give `field` and narrative `text`. Empty text clears that field. Preserve headings and generated content. |
| `set-result` | AC ID | Give `id`, `status` and single-line `evidence` for that criterion. |
| `set-decision` | Prior open REV ID | Give `id`, `status` and single-line `evidence` for that finding. Only a complete assessment can resolve it. |
| `add-finding` | `REV` | Give `title`, `severity` and `evidence`. Omit `old`. Inspect the allocated ID. |
| `set-finding` | New REV ID in this draft | Give `id`, `title`, `severity` and complete `evidence`. Keep the ID. Preserve title and severity if `incoming` or the batch itself links to the full heading. An ID-only reference allows a heading change. |
| `withdraw-finding` | New REV ID in this draft | Give `id` only with the round and exact old value. Grant `Uncites` for each removed source and require a second `retire` grant on that ID. Preserve referenced findings, including Markdown links to their headings. Withdrawal corrects a pending draft. Only the independent reviewer can make that decision. A request from the implementer cannot supply it. |
| `complete` | EVAL ID | Read `verdict` as the selected `<subject>` and copy its exact `value` into `old`. Use `""` for an empty slot. A handwritten verdict can already have a value while the round is pending. Grant `index` on the same round. Give `verdict` only when all sections, results, decisions and evidence support it. |

For evidence or narrative, supply optional `sources` as an ordered list of distinct recorded event IDs or earlier complete evaluation IDs. Authorize removed citations with `Uncites` first, then every requested source with `Cites`.

With a current index, pending results, finding decisions and finding edits leave it unchanged. Omit `index` from both `required` and `permitted` for those edits. The open count appears only on completion. Grant `index` once on the evaluation ID with the same round selector for completion or a change to the displayed date, phase or revision. If the index is already stale, verify the snapshot and obtain authority for the repair. Use `permitted` only for explicitly authorized optional effects. Never include the generated index or reservations in the operation array.

### Inspect, publish once and reconcile

Pass `<scope>` as one JSON argument and the operation array as stdin. The dry run writes nothing.

```text
faber -C "<root>" review edit <id> --input - --scope "<scope>" --dry-run --json
```

Compare paths, round, subjects, old values, evidence, links, generated IDs, index and every changed byte with the original request. Stop if meaning, authority, dependencies or effects differ, even if the scope matches. Retain the returned `review` reference independently. Submit the complete unchanged JSON response on stdin to a single foreground writer.

```text
faber -C "<root>" review edit <id> --from - --review <reference> --json
```

Keep the writer exit separately. Reconcile each attempt, even with a complete receipt. Check `permissions_match` on every saved file. Pass the **entire** writer JSON with `"type":"receipt"` as `--receipt`, including a partial result. The `review` field must match your reference. A dry run or a usage error before dispatch gives no writer status. If the writer rejects a stale proposal, reconcile with its observed exit and report the missing receipt. An error envelope is not a receipt. Reconcile the original proposal through stdin with the same reference. For `<exit>` use the observed writer code. If the supervisor confirms this writer ended but its code was lost, use `terminated`. Use `unknown` while it could still publish. Neither word proves success. A transport code, matching bytes or a free lock cannot establish termination. Choose the second form only if the receipt is missing.

```text
faber -C "<root>" review reconcile <id> --from - --review <reference> --writer-status <exit> --receipt "<receipt>" --json
faber -C "<root>" review reconcile <id> --from - --review <reference> --writer-status <exit> --json
```

If the proposal was lost, give empty stdin and report which checks are unavailable. Read `evidence_limit` even on exit 1. Reconciliation repeats the writer status you supplied. Report its source, receipt, actual files, each effect and link, changed dependencies and current structural check separately. For stale proposals report only the observed `error.field` and `error.changed` when present. Never infer authorship from matching bytes.

Verify withdrawals against the same evaluation and retired ID. A draft can retain every requested edit while reconciliation exits 1 for an incomplete check. Keep peer changes and stop on a lost reply, changed dependencies, missing proof or mixed effects. Never replay. Wait for termination and obtain a decision before a separate repair proposal.

The guarded completion publishes the verdict and index together. Inspect the saved round, latest complete verdict, open findings and earlier rounds. Run the review check. Preserve any remaining draft and report its gaps.
