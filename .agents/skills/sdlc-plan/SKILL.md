---
name: sdlc-plan
description: Transforms a specification (spec.md), research note, issue, or technical context into an incremental implementation plan with verifiable WBS milestones and saves it to specs/{YYYY-MM}/{DD}-{slug}/plan.md. Use before implementing any feature or structural refactor.
metadata:
  author: faber
  version: "1.4.0"
---

# SDLC Plan

Turn `spec.md` (and current repository context) into a complete, traceable, directly executable implementation plan without reopening foundational decisions.

This skill **plans only**. It does not implement code or create commits during the same invocation.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, and existing initiative artifacts (`spec.md`, `research.md`) completely;
- write artifacts in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- audit actual source code, interfaces, callers, `depguard` rules, tests, `Makefile`, and `docs/` before citing paths or commands;
- lock architectural decisions wherever evidence supports it, and flag when the change requires a new ADR under `docs/adr/`;
- convert current limitations into explicit enabling prerequisites rather than quietly shrinking the target state;
- save the plan to `specs/{YYYY-MM}/{DD}-{slug}/plan.md` as plain text and Mermaid only (no binary media or HTML previews);
- on `architectural` or One-Way Door decisions, optionally invoke `sdlc-challenge` before locking Section 2 and distill its Decision Block into Section 2;
- when visual validation of layout, flows, or architecture helps before Gate #2, optionally invoke `sdlc-preview` and sync accepted changes back into `plan.md` before gate sign-off;
- do not implement code, edit `docs/`, or create commits or branches during this invocation.

## Default Execution Policy (Team-Ready)

Unless the user explicitly records an exception in the plan, every generated plan must require during `sdlc-implement`:

- **Dedicated feature branch** (`feat/<slug>`, `fix/<slug>`, or `refactor/<slug>`) branched from `main`;
- **1 local Conventional Commit per validated milestone** (never bundle multiple milestones into one commit);
- **`make ci-fast`** when closing each milestone (saving logs under `.work/tmp/logs/ci-fast.log`);
- **`make ci-full`** at final integrated closeout;
- **No `push` or PR creation** without explicit user authorization;
- **Named Go tests** executed via `scripts/go-test-nonempty.sh <TestName> -run '^<TestName>$' <package>` (empty test filters are forbidden);
- **High-signal tests (Anti-Test-Theater):** include contract tests, negative proofs, edge cases, and `Fuzz*` targets for parsers or validators, avoiding hollow tests written only to inflate coverage.

## Milestone WBS Convention

Use stable IDs only inside milestones (`M01`, `M02`, ...) so closeout stays compact with zero duplicate checklists:

- `M01.TASK01`, `M01.TASK02`, ...: small, objective implementation, test, and documentation tasks (no sub-tasks);
- `M01.VAL01 (AC-01)`, `M01.VAL02`, ...: milestone-specific validations (named tests, BDD/EARS scenarios, negative proofs, or fuzz checks). Every behavioral validation that proves an acceptance criterion must cite its `AC-*` ID and named test via `scripts/go-test-nonempty.sh`;
- `M01.CLOSE01`, `M01.CLOSE02`: single milestone closeout gate covering diff hygiene, `plan.md` updates, `make ci-fast`, `docs/`, and local commit without duplicating `DOD` blocks.

Rules:
- every milestone must compile, pass tests without breaking `depguard`, and be independently committable;
- every `AC-*` in `spec.md` must appear in at least one `VALxx` across the milestones and in the `AC Coverage` summary table below;
- never renumber existing IDs when revising a plan;
- the final integrated validation section uses plain checkboxes without IDs;
- declare `docs/` and `docs/adr/` impact explicitly in every milestone (or state `Docs update: not applicable in this milestone.`).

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
- [ ] M01.VAL01 (AC-01): Run `scripts/go-test-nonempty.sh <TestName> -run '^<TestName>$' <package>`.
- [ ] M01.VAL02: Given ..., when ..., then ...

#### Milestone Closeout
- [ ] M01.CLOSE01: Review `git diff --check`, record evidence in this `plan.md`, and verify `make ci-fast` passes after the last edit.
- [ ] M01.CLOSE02: Update `docs/` (or confirm `Docs update: not applicable in this milestone.`) and create 1 local Conventional Commit on the initiative branch.

#### Suggested Commit
```text
<type>(<scope>): <message>
```

## 6. Final Integrated Validation

- [ ] All milestones closed with 1 local commit each on the initiative branch.
- [ ] Verify adherence to every acceptance criterion (`AC-*`) in `spec.md`.
- [ ] Run `make ci-full` on the integrated final state and record the outcome.
- [ ] Confirm zero temporary files, `.work/` artifacts, binary media in `specs/`, or secrets in the diff.
- [ ] Confirm no `push` occurred without explicit authorization.

## 7. AC Coverage

| AC | Milestone | Test |
| --- | --- | --- |
| AC-01 | M01 | `Test<Behavior>` (`<package>`) |
```

## Human Gate

After writing `plan.md`, deliver a concise summary covering milestones, locked decisions, risks, and planned validations, and **wait for human approval before starting `sdlc-implement`**.
