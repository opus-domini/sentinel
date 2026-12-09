# specs/

Versioned records of engineering initiatives: specifications (`spec.md`), comparative research (`research.md`), implementation plans (`plan.md`), and independent review verdicts (`review.md`).

Stored alongside code so decisions, acceptance criteria, and verification evidence are reviewable in Pull Requests instead of vanishing in chat transcripts.

## Structure

```text
specs/{YYYY-MM}/{DD}-{initiative-slug}/
  spec.md       # Problem, scope, non-goals, requirements, and BDD/EARS criteria
  research.md   # (Optional) Formal comparison with external references (.work/refs/)
  plan.md       # Technical design, WBS milestones, validations, and living checklist
  review.md     # Independent diff audit against spec, plan, and architecture
```

- `{YYYY-MM}`: month when the initiative started (local timezone).
- `{DD}`: starting day prefix for chronological ordering.
- `{initiative-slug}`: short, stable `kebab-case` slug (3 to 6 words, e.g. `sqlite-store-guardrail`, `manifest-three-way-sync`).

## Contract Rules

1. **Point-in-time records vs living checklist:** `spec.md`, `research.md`, and `review.md` capture the state when authored (with dated `## Re-evaluation` appendices in `review.md` after remediations). A major change of direction creates a new dated artifact referencing the prior one. The controlled exception is `plan.md`, whose checkboxes are updated during milestone execution as proof of verified evidence.
2. **Strict separation from `docs/`:** living documentation (current architecture, guides, CLI/API reference, and permanent ADRs) lives exclusively under `docs/`. When an initiative changes behavior or architecture, permanent knowledge is distilled into `docs/` via `sdlc-docs`; code, `README.md`, and `docs/` never depend on `specs/`.
3. **Text and versionable diagrams only (no binary media or HTML previews):** `specs/` accepts text only (Markdown, Mermaid, contract snippets). Binary media and HTML previews (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.webm`, `.mp4`, `.pdf`, `.html`, `.htm`) are forbidden under `specs/` and blocked by `specs-no-binaries` in `faber check`. Durable documentation images live in `docs/assets/<topic>/`, and disposable visual previews live in `.work/tmp/previews/<slug>/<view>.html` (never linked from `specs/`; accepted visual decisions must sync back into `spec.md` or `plan.md`).
4. **No secrets or sensitive data:** everything in `specs/` enters Git history; never include tokens, passwords, private internal URLs, or customer payloads.
5. **Local workspace lives in `.work/`:** cloned or synthesized external references live in `.work/refs/` (preserved by `make clean`), while all local test results (`test-results/`), coverage profiles, logs, benchmarks, previews, and scratch outputs go exclusively under `.work/tmp/` (cleaned by `make clean`), never at repository root. The entire `.work/` directory is gitignored and never enters `specs/` or commits.
6. **Target language:** write `specs/` artifacts in the language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang`; default `en`).
7. **Continuity without rewriting history:** future conventions do not relocate past initiatives; all new work follows this contract.

## Governing Skills

This `README.md` defines **where and how artifacts are organized**. Content and quality gates for each stage are governed by the canonical skills in `.agents/skills/`:

- [`sdlc-specify`](../.agents/skills/sdlc-specify/SKILL.md) -> `spec.md`
- [`sdlc-research`](../.agents/skills/sdlc-research/SKILL.md) -> `research.md`
- [`sdlc-plan`](../.agents/skills/sdlc-plan/SKILL.md) -> `plan.md`
- [`sdlc-implement`](../.agents/skills/sdlc-implement/SKILL.md) -> milestone execution and `plan.md` updates
- [`sdlc-review`](../.agents/skills/sdlc-review/SKILL.md) -> `review.md`
- [`sdlc-docs`](../.agents/skills/sdlc-docs/SKILL.md) -> living docs distillation in `docs/` and `docs/adr/`
- [`sdlc-preview`](../.agents/skills/sdlc-preview/SKILL.md) -> *(optional, read-only)* disposable offline HTML visual preview in `.work/tmp/previews/` before Gate #1/#2 (with mandatory Sync-Back)
- [`sdlc-challenge`](../.agents/skills/sdlc-challenge/SKILL.md) -> *(optional, read-only)* bounded adversarial consensus check on pre-implementation One-Way Doors distilled into existing `specs/` or `docs/adr/` slots
