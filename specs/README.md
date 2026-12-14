# specs/

Versioned records of engineering initiatives: specifications (`spec.md`), comparative research (`research.md`), implementation plans (`plan.md`), and independent review verdicts (`review.md`).

They live beside the code, so decisions, acceptance criteria and verification evidence are reviewed in pull requests instead of vanishing in chat transcripts.

## Structure

```text
specs/{YYYY-MM}/{DD}-{initiative-slug}/
  spec.md       # Problem, scope, non-goals, requirements and acceptance criteria
  research.md   # (Optional) Formal comparison with external references (.work/refs/)
  plan.md       # Technical design, milestones, validations and living checklist
  review.md     # Independent diff audit against spec, plan and architecture
```

- `{YYYY-MM}`: month when the initiative started (local timezone).
- `{DD}`: starting day prefix for chronological ordering.
- `{initiative-slug}`: short, stable `kebab-case` slug (3 to 6 words, e.g. `expire-stale-reservations`, `rate-limit-login-attempts`).

## Recover the session

Run `faber status` to list the initiatives and `faber status <id>` to see where one stands. `faber <command> --help` explains every command. Check the actual working tree and the authorized scope before acting.

Markdown is authoritative. Keep generated markers and numbered headings. Preserve stable ID prefixes, track, review fields and verdict tokens in every language. A check validates structure only. Read historical files directly and leave their format intact.

## Rules

1. **Point-in-time records and one living checklist:** `spec.md`, `research.md`, and `review.md` capture the state when authored (with dated `## Re-evaluation` sections appended to `review.md` after fixes). A major change of direction creates a new dated initiative that references the prior one. The controlled exception is `plan.md`, whose checkboxes are updated during milestone execution as proof of verified evidence.
2. **Strict separation from `docs/`:** living documentation (current architecture, guides, CLI/API reference, and permanent ADRs) lives exclusively under `docs/`. When an initiative changes behavior or architecture, permanent knowledge is distilled into `docs/` via `faber-docs`; code, `README.md`, and `docs/` never depend on `specs/`.
3. **Text and versionable diagrams only (no binary media or HTML previews):** `specs/` accepts text only (Markdown, Mermaid, contract snippets). Binary media and HTML previews (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.webm`, `.mp4`, `.pdf`, `.html`, `.htm`) are forbidden under `specs/` and blocked by `specs-no-binaries` in `faber check`. Durable documentation images live in `docs/assets/<topic>/`, and disposable visual previews live in `.work/tmp/previews/<slug>/<view>.html` (never linked from `specs/`; accepted visual decisions must be written back into `spec.md` or `plan.md`).
4. **No secrets or sensitive data:** everything in `specs/` enters Git history; never include tokens, passwords, private internal URLs, or customer payloads.
5. **Local workspace:** Keep references in `.work/refs/`. Only `.work/tmp/` is disposable. The entire workspace is gitignored. Run `faber work prepare` on a fresh checkout to prepare local directories. Preserve the local cleanup marker. Never include personal notes in skill inputs or versioned records.
6. **Language:** a new draft names its language in its header line. Write the record in it, and keep an existing record in the language it already uses.
7. **Continuity without rewriting history:** future conventions do not relocate past initiatives; all new work follows this contract.

## Skills

This `README.md` defines **where records live and how they are organized**. The skills in `.agents/skills/` define the content and quality of each one:

- [`faber-specify`](../.agents/skills/faber-specify/SKILL.md) -> `spec.md`
- [`faber-research`](../.agents/skills/faber-research/SKILL.md) -> `research.md`
- [`faber-plan`](../.agents/skills/faber-plan/SKILL.md) -> `plan.md`
- [`faber-implement`](../.agents/skills/faber-implement/SKILL.md) -> milestone execution and `plan.md` updates
- [`faber-review`](../.agents/skills/faber-review/SKILL.md) -> `review.md`
- [`faber-docs`](../.agents/skills/faber-docs/SKILL.md) -> living documentation and the project’s architecture decision catalog
- [`faber-preview`](../.agents/skills/faber-preview/SKILL.md) -> *(optional)* disposable HTML preview in `.work/tmp/previews/`
- [`faber-challenge`](../.agents/skills/faber-challenge/SKILL.md) -> *(optional)* adversarial review of a decision, summarized in its record
