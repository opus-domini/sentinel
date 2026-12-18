# specs/

Each directory here is a spec: one change, from the first question to the last review. Its versioned records are the requirements (`requirements.md`), comparative research (`research.md`), the implementation plan (`plan.md`), execution and evidence (`execution.md`) and the independent review verdicts (`review.md`).

They live beside the code, so decisions, acceptance criteria and verification evidence are reviewed in pull requests instead of vanishing in chat transcripts.

To read a spec in a browser, run `faber ui <id-or-slug>` and open the printed address. Append `/plan` to follow the milestones. Every page reads the records as they are on disk, and the server stops with Ctrl+C.

## Structure

```text
specs/{YYYY-MM}/{DD}-{slug}/
  requirements.md   # Problem, scope, non-goals, requirements and acceptance criteria
  research.md       # (Optional) Formal comparison with external references (.work/refs/)
  plan.md           # Technical design, milestone items, validation and final check IDs
  execution.md      # Progress, evidence and corrections grouped by milestone
  review.md         # Independent diff audit against requirements, plan and architecture
```

- `{YYYY-MM}`: month when the spec started (local timezone).
- `{DD}`: starting day prefix for chronological ordering.
- `{slug}`: short, stable `kebab-case` slug (3 to 6 words, e.g. `expire-stale-reservations`, `rate-limit-login-attempts`).

## Recover the session

Run `faber status` to list the specs and `faber status <id>` to see where one stands. `faber <command> --help` explains every command. Check the actual working tree and the authorized scope before acting.

Markdown is authoritative. Keep generated markers and numbered headings. Preserve stable ID prefixes, track, review fields and verdict tokens in every language. A check validates structure only. An earlier format requires an explicit conversion. Changing a marker alone loses the contract.

## Acceptance criteria

An acceptance criterion has a short title and links to its requirements. The indented body describes the behavior. Write the title and steps in the language of the record and keep the keywords as shown. Use two spaces of indentation and one line per step.

```markdown
- AC-01 (FR-01): Reject a late booking
  - Given a reservation expires at noon
  - And its row is still present
  - When I try to pay at noon
  - Then checkout refuses the payment
  - But the seat count stays unchanged

- AC-02 (FR-01, NFR-01): Apply the same cutoff in the API
  - Constraint: Read the clock once per request.

  #### Scenario Outline: Check the deadline

  - Given a reservation expires at noon
  - When I call the API at `<time>`
  - Then the decision is `<decision>`

  ##### Examples:

  | time     | decision |
  | -------- | -------- |
  | 11:59:59 | accept   |
  | 12:00:00 | reject   |

- AC-03 (NFR-02): Bound response time
  - Constraint: Each response takes at most 50 ms on the test machine.
```

Start with `Given` when the context matters. Follow `When` with `Then`. Use `And` or `But` to continue the same phase. Repeat `When` and `Then` when a new action has its own outcome. For several independent contexts under one AC, start each with `#### Scenario: Title` or `#### Scenario Outline: Title`. Only an outline takes examples.

Write `Constraint:` for a measurable invariant. Place it alone or before all the scenarios it governs. An optional `- Note: ...` at the end explains a decision. Keep a single AC ID for the whole behavior. Every example and shared constraint contributes to its review result.

In outline steps, `<` through the next `>` marks a parameter, even inside a code span. Write `<decision>` in the step and `decision` in the table header. Put literal values such as HTML tags or `2 < 3` in the table cells. Keep HTML comments outside parameter names. A parameter inside a comment cannot supply a column. Ordinary scenarios treat angle brackets as text.

Keep the outer pipes of the table and put at least three dashes in each separator cell. Column names are distinct and match the placeholders exactly. Start a name with an ASCII letter or underscore and continue with letters, digits, underscores or hyphens. Each row supplies one nonempty value per column. Use plain text values without pipe characters. Separate headings and tables with blank lines. An HTML comment alone leaves a step, constraint or value incomplete.

Keep every row in the two-space indented table. Use one row for each required case, such as each viewport or each side of a deadline. Put expected messages in `Then`. A note only explains a decision.

## Rules

1. **Record the decision.** Keep proposed defaults, owner decisions and dated amendments separate. Link each criterion to the requirements it tests. Cite registered research with `[REF-01](research.md)`.
2. **Keep the plan stable.** Group each milestone into tasks, validations and closure criteria. Give each item a short first line. Indent the details below it. Group final checks by phase.
3. **Record what ran.** After approval use `faber execution new <id>`. Each checkbox links back to the plan. Record outcomes under the affected milestone or final checks with `faber execution record`. Keep earlier events intact. Use `--finding REV-001` on a reopening and its new result. Only the reviewer resolves a finding.
4. **Keep one review history.** Each evaluation has five sections. Use `faber review reassess` to add a pending round after a fix. Explain every AC result and earlier open finding, citing events when applicable. Preserve prior evaluations. After editing the draft run `faber review index <id> --expect <review-digest>` and `faber review check <id>`. The generated Markdown index links to complete and pending rounds.
5. **Strict separation from `docs/`:** living documentation (current architecture, guides, CLI/API reference, and permanent ADRs) lives exclusively under `docs/`. When a spec changes behavior or architecture, permanent knowledge is distilled into `docs/` via `faber-docs`; code, `README.md`, and `docs/` never depend on `specs/`.
6. **Text and versionable diagrams only (no binary media or HTML previews):** `specs/` accepts text only (Markdown, Mermaid, contract snippets). Binary media and HTML previews (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.webm`, `.mp4`, `.pdf`, `.html`, `.htm`) are forbidden under `specs/` and blocked by `specs-no-binaries` in `faber check`. Durable documentation images live in `docs/assets/<topic>/`, and disposable visual previews live in `.work/tmp/previews/<slug>/<view>.html` (never linked from `specs/`; accepted visual decisions must be written back into `requirements.md` or `plan.md`).
7. **No secrets or sensitive data:** everything in `specs/` enters Git history; never include tokens, passwords, private internal URLs, or customer payloads.
8. **Local workspace:** Keep references in `.work/refs/`. Only `.work/tmp/` is disposable. The entire workspace is gitignored. Run `faber work prepare` on a fresh checkout to prepare local directories. Preserve the local cleanup marker. Never include personal notes in skill inputs or versioned records.
9. **Language:** a new draft names its language in its header line. Write the record in it, and keep an existing record in the language it already uses.
10. **Preserve history.** Convert the structure explicitly when adopting a new format. Preserve scope, dates, IDs, results and decisions. Distinguish an archived checkbox from a new verification. Never invent missing proof or a date.

## One word per record

Each record has one word. It names the skill that writes the record, the command that acts on it and the file itself:

| Record | Skill | Command | File |
|---|---|---|---|
| Requirements | [`faber-requirements`](../.agents/skills/faber-requirements/SKILL.md) | `faber requirements` | `requirements.md` |
| Research | [`faber-research`](../.agents/skills/faber-research/SKILL.md) | `faber research` | `research.md` |
| Plan | [`faber-plan`](../.agents/skills/faber-plan/SKILL.md) | `faber plan` | `plan.md` |
| Execution | [`faber-execution`](../.agents/skills/faber-execution/SKILL.md) | `faber execution` | `execution.md` |
| Review | [`faber-review`](../.agents/skills/faber-review/SKILL.md) | `faber review` | `review.md` |

`faber spec new <slug>` creates the spec, once, with the draft of its requirements. The other records join it later, each with its own `new`.

This `README.md` defines **where records live and how they are organized**. The skills in `.agents/skills/` define the content and quality of each one. Four more skills work around the records:

- [`faber-execution`](../.agents/skills/faber-execution/SKILL.md) -> milestone execution and `execution.md` updates
- [`faber-docs`](../.agents/skills/faber-docs/SKILL.md) -> living documentation and the project’s architecture decision catalog
- [`faber-preview`](../.agents/skills/faber-preview/SKILL.md) -> *(optional)* read a spec in the interface of `faber ui`, or compare separate design mockups in `.work/tmp/previews/`
- [`faber-challenge`](../.agents/skills/faber-challenge/SKILL.md) -> *(optional)* adversarial review of a decision, summarized in its record
