# specs/

Each directory here is a spec: one change, from the first question to the last review. Its versioned records are the requirements (`requirements.md`), comparative research (`research.md`), the implementation plan (`plan.md`) and the independent review verdicts (`review.md`).

They live beside the code, so decisions, acceptance criteria and verification evidence are reviewed in pull requests instead of vanishing in chat transcripts.

To read a spec in a browser, run `faber ui <id-or-slug>` and open the printed address. Append `/plan` to follow the milestones. Every page reads the records as they are on disk, and the server stops with Ctrl+C.

## Structure

```text
specs/{YYYY-MM}/{DD}-{slug}/
  requirements.md   # Problem, scope, non-goals, requirements and acceptance criteria
  research.md       # (Optional) Formal comparison with external references (.work/refs/)
  plan.md           # Technical design, milestones, validations and living checklist
  review.md         # Independent diff audit against requirements, plan and architecture
```

- `{YYYY-MM}`: month when the spec started (local timezone).
- `{DD}`: starting day prefix for chronological ordering.
- `{slug}`: short, stable `kebab-case` slug (3 to 6 words, e.g. `expire-stale-reservations`, `rate-limit-login-attempts`).

## Recover the session

Run `faber status` to list the specs and `faber status <id>` to see where one stands. `faber <command> --help` explains every command. Check the actual working tree and the authorized scope before acting.

Markdown is authoritative. Keep generated markers and numbered headings. Preserve stable ID prefixes, track, review fields and verdict tokens in every language. A check validates structure only. Read historical files directly and leave their format intact.

## Rules

1. **Point-in-time records and one living checklist:** `requirements.md`, `research.md`, and `review.md` capture the state when authored (with dated `## Re-evaluation` sections appended to `review.md` after fixes). A major change of direction creates a new dated spec that references the prior one. The controlled exception is `plan.md`, whose checkboxes are updated during milestone execution as proof of verified evidence.
2. **Strict separation from `docs/`:** living documentation (current architecture, guides, CLI/API reference, and permanent ADRs) lives exclusively under `docs/`. When a spec changes behavior or architecture, permanent knowledge is distilled into `docs/` via `faber-docs`; code, `README.md`, and `docs/` never depend on `specs/`.
3. **Text and versionable diagrams only (no binary media or HTML previews):** `specs/` accepts text only (Markdown, Mermaid, contract snippets). Binary media and HTML previews (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.webm`, `.mp4`, `.pdf`, `.html`, `.htm`) are forbidden under `specs/` and blocked by `specs-no-binaries` in `faber check`. Durable documentation images live in `docs/assets/<topic>/`, and disposable visual previews live in `.work/tmp/previews/<slug>/<view>.html` (never linked from `specs/`; accepted visual decisions must be written back into `requirements.md` or `plan.md`).
4. **No secrets or sensitive data:** everything in `specs/` enters Git history; never include tokens, passwords, private internal URLs, or customer payloads.
5. **Local workspace:** Keep references in `.work/refs/`. Only `.work/tmp/` is disposable. The entire workspace is gitignored. Run `faber work prepare` on a fresh checkout to prepare local directories. Preserve the local cleanup marker. Never include personal notes in skill inputs or versioned records.
6. **Language:** a new draft names its language in its header line. Write the record in it, and keep an existing record in the language it already uses.
7. **Continuity without rewriting history:** a new convention applies to new work. Past specs keep their place, their decisions, their results and their dates. Renaming a record so that the CLI still reads it changes its file name and its marker. A team that also carries a renamed term through older records changes names only, and adds a dated note to the header of each record it touches.

## One word per record

Each record has one word. It names the skill that writes the record, the command that acts on it and the file itself:

| Record | Skill | Command | File |
|---|---|---|---|
| Requirements | [`faber-requirements`](../.agents/skills/faber-requirements/SKILL.md) | `faber requirements` | `requirements.md` |
| Research | [`faber-research`](../.agents/skills/faber-research/SKILL.md) | `faber research` | `research.md` |
| Plan | [`faber-plan`](../.agents/skills/faber-plan/SKILL.md) | `faber plan` | `plan.md` |
| Review | [`faber-review`](../.agents/skills/faber-review/SKILL.md) | `faber review` | `review.md` |

`faber spec new <slug>` creates the spec, once, with the draft of its requirements. The other records join it later, each with its own `new`.

This `README.md` defines **where records live and how they are organized**. The skills in `.agents/skills/` define the content and quality of each one. Four more skills work around the records:

- [`faber-implement`](../.agents/skills/faber-implement/SKILL.md) -> milestone execution and `plan.md` updates
- [`faber-docs`](../.agents/skills/faber-docs/SKILL.md) -> living documentation and the project’s architecture decision catalog
- [`faber-preview`](../.agents/skills/faber-preview/SKILL.md) -> *(optional)* read a spec in the interface of `faber ui`, or compare separate design mockups in `.work/tmp/previews/`
- [`faber-challenge`](../.agents/skills/faber-challenge/SKILL.md) -> *(optional)* adversarial review of a decision, summarized in its record
