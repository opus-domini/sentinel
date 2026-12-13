---
name: faber-specify
description: Produces a technical and functional specification grounded in evidence from the current repository and saves it to specs/{YYYY-MM}/{DD}-{slug}/spec.md. Use at the start of an initiative to align problem, scope, non-goals, requirements, testable acceptance criteria and risks before technical planning.
---

# Faber Specify

Turn a problem statement, product demand, issue, or idea into a clear, verifiable, team-reviewable specification before writing code or a technical plan.

This skill is **read-only** over product code. It does not modify source code, does not edit `docs/`, and does not create an implementation plan.

## Choose the smallest useful record

Read the project instructions and `specs/README.md`. Inspect callers, behavior, tests, constraints, documentation and the cost of a wrong decision.

- A small local fix with clear acceptance can skip formal records.
- A bounded feature can use `faber spec new <slug> --compact`. Omit `--compact` for complex standard work.
- For a cross-cutting change, new integration or incompatible contract use `faber spec new <slug> --track architectural`. Identify the decision that needs an ADR. Consider `faber-research` for contested assumptions.

Use `faber spec list` for specifications or `faber status` to include research-only work. A unique slug keeps its original date. For a precise handoff use `faber spec new <id>` with the exact research ID. Read an existing specification with `faber spec show <id>`. Keep the original start date and approved records intact.

## Make the behavior falsifiable

Complete only the requested specification, in the language its draft names in the header line. Keep generated markers, numbered headings and stable ID prefixes. Explain who needs the change, the present failure, goals, exclusions, functional requirements, invariants, risks and documentation impact. Ground claims in code. Include a counterexample that distinguishes correct behavior from a plausible bug.

Write one top-level declaration per requirement or criterion. Express acceptance as Given/When/Then or a trigger and measurable outcome. Name the impact and suggested default of each unresolved question. Leave execution design for `faber-plan`.

## Ask for scope approval

Run `faber spec check <id>`. If an optional `faber-preview` changes a decision, transfer it to Markdown and check again. Report the path, track, exclusions, criteria and remaining choices. Recover the owner's decision for this exact scope or request it before planning. A successful check only verifies structure. Never create branches, commits or pushes here.
