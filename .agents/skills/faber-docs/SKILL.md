---
name: faber-docs
description: Keeps the repository’s living documentation, examples and decisions in sync with verified product behavior, following the project’s own publishing and validation conventions. Use after a change is verified, when a lasting decision needs an ADR, or when documentation has drifted from the code.
---

# Faber Docs

Distill permanent engineering knowledge from a spec into the repository's living documentation (`docs/`, including ADRs, and `README.md`), ensuring complete parity with current code.

This skill edits **documentation only**; never modify product source code or business-logic tests.

## Ground rules

When invoking this skill:

- read the project instructions, the current navigation and ADR catalog, affected source code and the records of the relevant spec;
- write in the language of the page you edit; for a new page or decision, use the `docs-lang` that `faber config show` prints;
- use the current implementation as the source of truth. Keep living documentation independent of the records in `specs/`;
- follow the existing site structure, navigation and decision catalog. Apply the Docsify conventions below only when the project uses that portal;
- synchronize navigation and decision links with the documentation you change;
- create or update an ADR beside the catalog whenever a structural architectural decision is made;
- run the documented navigation check and preview the affected pages using the team’s own commands;
- do not create commits or pushes without explicit instruction.

For a Faber Docsify site, run `faber docs check` and use `faber docs serve` for a loopback preview. Also run the project’s own checks. Only add a portal with `faber docs init` when requested. Preserve an existing site and follow its publishing workflow.

## Images and diagrams

- **Text and Mermaid first:** prefer Mermaid diagrams for architecture, workflows, states, and sequences so PR diffs stay reviewable and Git history carries no binaries.
- **Durable images only under `docs/assets/<topic>/`:** when a real screenshot or permanent visual asset is indispensable in living docs, store it under `docs/assets/<topic>/` with a descriptive `kebab-case` filename and optimized size, referenced via relative path.
- **Never from prototypes:** disposable previews under `.work/tmp/previews/` are never promoted to `docs/`; durable visuals in `docs/assets/<topic>/` come only from the implemented system.

## Mermaid on a Docsify portal

The portal draws every diagram with Mermaid's `base` theme. Do not add `theme: dark` frontmatter to a diagram, because it overrides that theme. Give nodes a semantic `classDef` with a dark fill and light text, which stays legible on the dark portal and in GitHub's light and dark previews:

````markdown
```mermaid
flowchart TD
  A["Component A"]:::entry --> B["Component B"]:::domain

  classDef entry fill:#123650,stroke:#58bff2,color:#f8fafc
  classDef domain fill:#10433f,stroke:#3dd9ae,color:#f8fafc
```
````

Reuse the colors the site already uses for the same meaning before adding new ones.

The portal lays out a flowchart, a state diagram and a class diagram with ELK, the default layout of Mermaid, and GitHub's preview can place the same diagram differently. When a diagram must look the same in both, start it with frontmatter that sets `layout: dagre`. Read each diagram you change on the rendered page at the width of a laptop: an edge label takes a row or a column of its own, and a diagram wider than its column is drawn smaller.

## Architecture decisions

For a lasting architectural decision, inspect `faber adr list` and read related decisions with `faber adr show <id>`. Use `faber adr new <slug> --title "<decision>"` with the project's marked Docsify catalog. Preview with `--dry-run`. If the site follows another convention, respect it and explain the difference.

Complete the proposed decision. Include constraints, alternatives rejected on evidence, consequences and links to affected decisions. Use `faber adr check <id>` to check the four sections and catalog metadata. Change the document and catalog status together only after an explicit decision. Keep relative links and use `[ADR Index](./)` for the index. Check navigation with `faber docs check` and inspect the real rendered desktop page.

## Validation

1. Run the project’s documentation check. If none exists, verify every changed link and record the coverage gap.
2. Review `git diff -- docs/ README.md` to confirm clarity, no nonexistent commands or flags, and no edits outside documentation.

## Final response

Summarize the changed pages, verification commands, actual results and any unverified claims. Confirm the documentation-only scope.
