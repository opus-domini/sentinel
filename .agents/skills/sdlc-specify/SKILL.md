---
name: sdlc-specify
description: Produces a technical and functional specification grounded in evidence from the current repository and saves it to specs/{YYYY-MM}/{DD}-{slug}/spec.md. Use at the start of an initiative to align problem, scope, non-goals, requirements, BDD/EARS acceptance criteria, and risks before technical planning.
metadata:
  author: faber
  version: "1.4.0"
---

# SDLC Specify

Turn a problem statement, product demand, issue, or idea into a clear, verifiable, team-reviewable specification before writing code or a technical plan.

This skill is **read-only** over product code. It does not modify source code, does not edit `docs/`, and does not create a WBS implementation plan.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), and `specs/README.md` completely;
- write artifacts in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- audit current source code, tests, contracts, and `docs/` so the specification is grounded in repository reality (brownfield-first);
- explicitly classify the **proportionality track** (`fast`, `standard`, or `architectural`) and recommend simplifying when the problem does not warrant the full flow;
- separate **what and why** (this skill) from **step-by-step implementation design** (`sdlc-plan`);
- write testable acceptance criteria in **BDD (`Given/When/Then`)** or **EARS (`When <trigger>, the system shall <behavior>`)**;
- save `specs/{YYYY-MM}/{DD}-{slug}/spec.md` as plain text and Mermaid only (never commit binary media or HTML previews under `specs/`);
- when visual UX or flow inspection helps before Gate #1, optionally invoke `sdlc-preview` (isolated from `spec.md`) and sync accepted decisions back into `spec.md` before gate sign-off;
- do not modify product code or `docs/`;
- do not create commits, branches, or pushes.

## Mandatory Destination

```text
specs/{YYYY-MM}/{DD}-{slug}/spec.md
```

Resolution rules (per `specs/README.md`):

1. Use `YYYY-MM` and `DD-` in the local timezone when the initiative starts.
2. Reuse the initiative folder if `research.md` or another artifact from the same date already exists.
3. Use a short, descriptive `kebab-case` slug (3 to 6 words), avoiding generic names like `spec`, `feature`, or `improvement`.

## Required Workflow

1. **Understand the request:** extract the core problem, affected users/operators, expected value, constraints, and success criteria.
2. **Audit the current state:** check whether the repository has a baseline commit (`git rev-parse --verify HEAD`). If no commit exists yet, continue drafting `spec.md` (specification does not require a commit) and place a clear warning at the start of the final response asking the human to run `make tidy && make ci-fast` and create the baseline commit (`git add -A && git commit -m "chore: scaffold <name> with faber"`) before `sdlc-implement`. Inspect only the relevant packages, contracts, CLI/API surfaces, configs, and `docs/`. Treat source code as the source of truth when `docs/` diverges.
3. **Classify the track:**
   - `fast`: small fix or localized tweak; recommend direct execution when there is no architectural ambiguity.
   - `standard`: meaningful feature or change; follows `sdlc-specify` -> `sdlc-plan` -> `sdlc-implement` -> `sdlc-review` -> `sdlc-docs`. For small initiatives (1 to 2 milestones, no package boundary changes), prefer the 4-section **Compact Format** below.
   - `architectural`: cross-cutting impact, new storage/integration, or contract break; requires the 10-section **Full Format**, an ADR under `docs/adr/`, and optionally `sdlc-research`.
4. **Lock boundaries and criteria:** state scope, non-goals, functional requirements (`FR-01`, ...), non-functional requirements (`NFR-01`, ...), acceptance criteria (`AC-01`, ...), risks, and expected impacts on `docs/`.
5. **Resolve open questions:** never leave dangling questions; for each genuine ambiguity, state **Question**, **Impact**, and **Suggested default**.

## Full Format (Architectural or Complex Standard Track)

```markdown
# Specification: <short initiative name>

> Destination: `specs/{YYYY-MM}/{DD}-{slug}/spec.md`
> Track: `standard | architectural`
> Status: `in-review`

## 1. Summary and Problem

## 2. Current Context (Repository Evidence)

## 3. Goals

## 4. Out of Scope (Non-Goals)

## 5. Functional Requirements

- **FR-01:** ...

## 6. Non-Functional Requirements and Invariants

- **NFR-01:** ...

## 7. Acceptance Criteria (BDD / EARS)

### AC-01: <title>
- **Given** ...
- **When** ...
- **Then** ...

## 8. Expected Impacts (Architecture, Contracts, CLI/API, Docs)

## 9. Risks and Mitigations

## 10. Open Questions and Suggested Defaults
```

## Compact Format (Small Standard-Track Initiatives)

When the change is well bounded (1 to 2 milestones, no new package boundary or structural migration), use the lean 4-section format below while keeping the same testable rigor:

```markdown
# Specification: <short initiative name>

> Destination: `specs/{YYYY-MM}/{DD}-{slug}/spec.md`
> Track: `standard (compact)`
> Status: `in-review`

## 1. Problem and Scope (Including Out of Scope)

## 2. Requirements (FR / NFR)

- **FR-01:** ...
- **NFR-01:** ...

## 3. Acceptance Criteria (BDD / EARS)

### AC-01: <title>
- **Given** ...
- **When** ...
- **Then** ...

## 4. Impacts and Risks (Code, Docs, and Open Questions)
```

## Human Gate

After writing `spec.md`, reply concisely with the file path, selected track, core requirements, open questions (if any), and **wait for human validation before invoking `sdlc-plan`**.
