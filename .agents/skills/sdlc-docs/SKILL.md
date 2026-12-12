---
name: sdlc-docs
description: Synchronizes living documentation in docs/ (Docsify, Mermaid and ADRs) and README.md with actual code behavior and validates with make docs-check. Use after finishing milestones or initiatives that change architecture, CLI, API, configuration, or contracts.
metadata:
  author: faber
  version: "1.5.0"
---

# SDLC Docs

Distill permanent engineering knowledge from an initiative into the repository's living documentation (`docs/`, including ADRs, and `README.md`), ensuring complete parity with current code.

This skill edits **documentation only**; never modify product source code or business-logic tests.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `docs/_sidebar.md`, the ADR index identified by the sidebar (when present), affected source code, and relevant `specs/` artifacts;
- write artifacts in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- treat **current source code as the source of truth** and fix any drift found in `docs/`;
- ensure `docs/` is self-contained and **never depends on or links as a prerequisite to `specs/`** (which holds point-in-time records);
- keep `docs/_sidebar.md` synchronized with living documentation and list decisions in their catalog;
- create or update an ADR beside the catalog whenever a structural architectural decision is made;
- write Mermaid diagrams without `theme: dark` frontmatter, styled with high-contrast semantic `classDef` rules readable in both dark Docsify (`theme: 'base'`) and GitHub light/dark previews;
- validate with `make docs-check` (and use `make docs-serve` on `127.0.0.1:3000` when visual verification is needed) before finishing;
- do not create commits or pushes without explicit instruction.

## Visual Media: Mermaid First and `docs/assets/<topic>/`

- **Text and Mermaid first:** prefer Mermaid diagrams for architecture, workflows, states, and sequences so PR diffs stay reviewable with zero binary bloat in Git history.
- **Durable images only under `docs/assets/<topic>/`:** when a real screenshot or permanent visual asset is indispensable in living docs, store it exclusively under `docs/assets/<topic>/` with a descriptive `kebab-case` filename and optimized size, referenced via relative path.
- **Never under `specs/` or from prototypes:** binary media and HTML previews (`.html`, `.htm`) are prohibited under `specs/` (blocked by `specs-no-binaries` in `faber check`). Disposable previews under `.work/tmp/previews/` are never promoted to `docs/`; durable visuals in `docs/assets/<topic>/` come only from the implemented system.

## Mermaid Convention for Docsify and GitHub

Do not declare per-diagram `theme: dark` frontmatter (it overrides the `theme: 'base'` configuration in `docs/index.html`). Write the diagram directly and apply high-contrast semantic `classDef` classes that remain legible on both the dark Docsify portal and GitHub light/dark themes:

````markdown
```mermaid
flowchart TD
  A["Component A"]:::entry --> B["Component B"]:::domain

  classDef entry fill:#1d4ed8,stroke:#60a5fa,color:#f8fafc
  classDef domain fill:#047857,stroke:#34d399,color:#f8fafc
```
````

## ADR Convention

Find the directory link marked `<!-- adr -->` in `docs/_sidebar.md`. Resolve the link from `docs/`. The directory contains the catalog (`README.md`) and its records (`NNNN-slug.md`). Keep the trailing slash and marker when changing the path or translating the label. When introducing a catalog, add the marker after its directory link. Keep one such entry and list individual decisions only in the catalog.

Record permanent architectural decisions using sequential numbering (`0001-...`, `0002-...`) with metadata bullets (`- **Status:** ...` and `- **Date:** YYYY-MM-DD`) and four sections:

1. Context
2. Decision
3. Alternatives Considered
4. Consequences (Positive and Trade-offs)

Register every new ADR in the catalog using a pure GFM 5-column table in ascending append-only order (`0001`, `0002`, ...), placing the relative link (`NNNN-slug.md`) on the **Decision** title column:

```markdown
| ID | Decision | Status | Date | Relationships |
|---|---|---|---|---|
| 0001 | [Initial Architecture](0001-initial-architecture.md) | Accepted | YYYY-MM-DD | Foundation |
```

- `TestDocsSidebar` checks all records linked by the catalog and reports orphan pages.
- Use relative links between ADRs (`0002-slug.md`) and `[ADR Index](./)` for index back-links (never `README.md`) so navigation works identically in Docsify and on GitHub.

## Mandatory Validation

1. Run `make docs-check` and confirm exit code `0`.
2. Review `git diff -- docs/ README.md` to confirm clarity, zero nonexistent commands/flags, and zero edits outside documentation.

## Final Response

Report the files created or updated under `docs/` and `README.md`, the result of `make docs-check`, and confirmation that no Go source code was modified.
