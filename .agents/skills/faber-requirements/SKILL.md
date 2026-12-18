---
name: faber-requirements
description: Writes the requirements of a spec, grounded in evidence from the current repository, in specs/{YYYY-MM}/{DD}-{slug}/requirements.md. Use at the start of a spec to align problem, scope, non-goals, requirements, testable acceptance criteria and risks before technical planning.
---

# Faber Requirements

Turn a problem statement, product demand, issue, or idea into clear, verifiable, team-reviewable requirements before writing code or a technical plan.

This skill is **read-only** over product code. It does not modify source code, does not edit `docs/`, and does not create an implementation plan.

## Choose the smallest useful record

Read the project instructions and `specs/README.md`. Inspect callers, behavior, tests, constraints, documentation and the cost of a wrong decision.

- A small local fix with clear acceptance can skip formal records.
- For a bounded feature, prefer `faber spec new <slug> --compact`. Omit `--compact` for complex standard work.
- For a cross-cutting change, new integration or incompatible contract use `faber spec new <slug> --track architectural`. Identify the decision that needs an ADR. Consider `faber-research` for contested assumptions.

`faber spec new` creates the spec once, together with the draft of its requirements. When the spec already exists, as it does after research, find it with `faber status` and complete the draft it already has. That draft uses the full template: set its `Track` line to `architectural` when the change calls for it. When the spec has no requirements at all, `faber requirements new <id>` adds the draft. Find earlier requirements with `faber requirements list` and read them with `faber requirements show <id>`. Keep the original start date and approved records intact.

## Make the behavior falsifiable

Complete only the requirements, in the language the draft names in its header line. Keep generated markers, numbered headings and stable ID prefixes. Explain who needs the change, the present failure, goals, exclusions, functional requirements, invariants, risks and documentation impact. Ground claims in code. Include a counterexample that distinguishes correct behavior from a plausible bug.

Give each requirement and criterion one top-level declaration. Use `- AC-01 (FR-01, NFR-01): Enforce the deadline` for a short title and the requirements it proves. Write the actual test below the title. See the examples in `specs/README.md`. Link a comparison as `[REF-01](research.md)` only when the source is registered. Check for requirements left without a testable criterion.

Leave `> Decision: PENDING` in place until the owner decides. Then name who decided what, when and for which scope. Keep decisions, open questions and amendments separate. A suggested default remains a proposal. Date each amendment, identify the changed IDs, rationale, authorizing person and impact on the plan, execution and review. Keep the previous decision readable. Once execution has started, use a new dated spec for a changed baseline.

Keep the structural keywords below in English in every language. Write the content in the record's language. Indent every body line by two spaces and keep each step on one line.

- For one behavior, write an optional `- Given ...` context, a `- When ...` action and a measurable `- Then ...` outcome. Use `- And ...` and `- But ...` to continue the current phase. For another action in the same flow, repeat When and Then.
- When contexts differ, name each case with `#### Scenario: Title`. When only values differ, use `#### Scenario Outline: Title` with `<name>` placeholders in the steps. Follow it with `##### Examples:` and a Markdown table. Use one column per placeholder and at least one complete data row. Keep blank lines around headings and tables.
  - Start parameter names with an ASCII letter or underscore. Continue with ASCII letters, digits, underscores or hyphens. In outline steps, `<` through the next `>` marks a parameter, even inside code. Put literal angle brackets in the table values.
  - Include a row for each required case. Keep all rows together and indent them like the steps. An HTML comment cannot fill a value or declare a parameter.
- For an invariant use `- Constraint: ...` alone or before the scenarios it governs. Use `- Note: ...` last for explanation only. A note cannot supply a missing outcome.
- Keep one AC ID across scenarios and examples that share one judgment. Split independent outcomes that could receive different review results.

Name the impact and suggested default of each unresolved question. Leave execution design for `faber-plan`.

## Ask for scope approval

Run `faber requirements check <id>`. If an optional `faber-preview` changes a decision, transfer it to Markdown and check again. Report the path, track, exclusions, criteria and remaining choices. Recover the owner's decision for this exact scope or request it before planning. A successful check only verifies structure. Never create branches, commits or pushes here.
