---
name: sdlc-plan
description: Plans an approved specification as incremental, verifiable milestones in specs/{YYYY-MM}/{DD}-{slug}/plan.md. Use for standard and architectural changes after scope approval.
metadata:
  author: faber
  version: "1.8.0"
---

# SDLC Plan

Turn `spec.md` (and current repository context) into a complete, traceable, directly executable implementation plan without reopening foundational decisions.

This skill **plans only**. It does not implement code or create commits during the same invocation.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, and existing initiative artifacts (`spec.md`, `research.md`) completely;
- write artifacts in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- recover the human scope decision from the conversation, PR or an existing record. Check it covers the actual spec revision or identified working diff. An issue alone may justify a fast fix. If scope is missing or materially different, pause the affected planning and identify the decision needed. Reuse valid authorization without asking again.
- audit actual source code, interfaces, callers, `depguard` rules, tests, `Makefile`, and `docs/` before citing paths or commands;
- lock architectural decisions wherever evidence supports it, and flag when the change requires a new ADR in the directory marked `<!-- adr -->` in `docs/_sidebar.md`;
- convert current limitations into explicit enabling prerequisites rather than quietly shrinking the target state;
- save the plan to `specs/{YYYY-MM}/{DD}-{slug}/plan.md` as plain text and Mermaid only (no binary media or HTML previews);
- on `architectural` or One-Way Door decisions, optionally invoke `sdlc-challenge` before locking Section 2 and distill its Decision Block into Section 2;
- when visual validation of layout, flows, or architecture helps before Gate #2, optionally invoke `sdlc-preview` and sync accepted changes back into `plan.md` before gate sign-off;
- do not implement code, edit `docs/`, or create commits or branches during this invocation.

## Default Execution Policy (Team-Ready)

Follow the user's instructions and repository policy before applying these defaults. Check which Make targets exist. Name the real command or record a missing prerequisite. Approval to implement does not authorize commits, publication or deployment.

For each acceptance criterion identify the phase that can prove it. Distinguish local checks, remote CI, publication, installation and observation when applicable. For a time window, specify the start event, workload, success threshold and observation period. Keep those checks open until the evidence exists.

Default execution policy:

- **Dedicated feature branch** (`feat/<slug>`, `fix/<slug>`, or `refactor/<slug>`) branched from the default branch;
- **One coherent diff per milestone**. Create a local Conventional Commit only with explicit user authorization;
- **`make ci-fast`** when closing each milestone (saving logs under `.work/tmp/logs/ci-fast.log`);
- **`make ci-full`** at final integrated closeout;
- **No `push` or PR creation** without explicit user authorization;
- **Named Go tests** executed via `scripts/go-test-nonempty.sh <TestName> -count=1 -run '^<TestName>$' <package>` (empty test filters are forbidden);
- **High-signal tests (Anti-Test-Theater):** include contract tests, negative proofs, edge cases, and `Fuzz*` targets for parsers or validators, avoiding hollow tests written only to inflate coverage.

## Milestone WBS Convention

Use stable IDs only inside milestones (`M01`, `M02`, ...) so closeout stays compact with zero duplicate checklists:

- `M01.TASK01`, `M01.TASK02`, ...: small, objective implementation, test, and documentation tasks (no sub-tasks);
- `M01.VAL01 (AC-01)`, `M01.VAL02`, ...: milestone-specific validations (named tests, BDD/EARS scenarios, negative proofs, or fuzz checks);
- `M01.CLOSE01`, `M01.CLOSE02`: single milestone closeout gate covering diff hygiene, `plan.md` updates, `make ci-fast`, `docs/`, and Git status without duplicating `DOD` blocks.

Rules:
- every milestone must compile, pass tests without breaking `depguard`, and be independently committable;
- every `AC-*` in `spec.md` must be cited by at least one `VALxx (AC-xx)` that names the check proving it: a named Go test run via `scripts/go-test-nonempty.sh`, or the exact test or gate command for non-Go surfaces (for example web tests or `make` gates);
- never renumber existing IDs when revising a plan;
- the final integrated validation section uses plain checkboxes without IDs;
- declare the impact on `docs/` and ADRs explicitly in every milestone (or state `Docs update: not applicable in this milestone.`).

## Required Format

```markdown
# Implementation Plan: <short initiative name>

> Destination: `specs/{YYYY-MM}/{DD}-{slug}/plan.md`
> Reference spec: `specs/{YYYY-MM}/{DD}-{slug}/spec.md`
> Target branch: `feat/<slug>`

## 1. Executive Summary and Target State

## 2. Architectural Decisions and Boundaries

## 3. Impact on `docs/` and ADRs

## 4. Execution Strategy and Ordering

## 5. Implementation Milestones

### M01: <milestone name>

#### Objective

#### Tasks
- [ ] M01.TASK01: ...

#### Validations
- [ ] M01.VAL01 (AC-01): Run `scripts/go-test-nonempty.sh <TestName> -count=1 -run '^<TestName>$' <package>`.
- [ ] M01.VAL02: Given ..., when ..., then ...

#### Milestone Closeout
- [ ] M01.CLOSE01: Review `git diff --check`, record evidence in this `plan.md`, and verify `make ci-fast` passes after the last edit.
- [ ] M01.CLOSE02: Update `docs/` (or confirm `Docs update: not applicable in this milestone.`) and record Git status. Commit only if explicitly authorized.

#### Suggested Commit
```text
<type>(<scope>): <message>
```

## 6. Final Integrated Validation

- [ ] All implementation milestones verified. Record pending operational checks separately.
- [ ] Verify adherence to every acceptance criterion (`AC-*`) in `spec.md`.
- [ ] Run `make ci-full` on the integrated final state and record the outcome.
- [ ] Confirm zero temporary files, `.work/` artifacts, binary media in `specs/`, or secrets in the diff.
- [ ] Confirm no `push` occurred without explicit authorization.
```

## Human Gate

After writing `plan.md`, summarize milestones, decisions, risks and validations. Identify the reviewed revision or scoped diff in the existing conversation or PR. Wait for human design approval before implementation unless that authorization already covers the proposed plan. Do not treat file existence as approval. Include the next permitted action and any outstanding permissions in the handoff.
