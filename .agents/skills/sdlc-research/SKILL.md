---
name: sdlc-research
description: Produces a formal comparative analysis of external references (repositories, docs, RFCs, specs) against the current codebase and saves it to specs/{YYYY-MM}/{DD}-{slug}/research.md. Use when an initiative needs technical benchmarking or comparison with external patterns before specifying or planning.
metadata:
  author: faber
  version: "1.3.0"
---

# SDLC Research

Turn external or internal references into an evidence-based comparative analysis grounded against the actual state of the repository.

This skill is **read-only** over product code. It does not edit source code, does not edit `docs/`, and does not produce an implementation plan.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), and `specs/README.md` completely;
- write artifacts in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for `docs/`; default `en`);
- work only with references supplied by the user or searches explicitly authorized by the user;
- separate external facts, local repository facts, trade-offs, and recommendations clearly;
- store cloned reference repositories and local source summaries exclusively under `.work/refs/` (always gitignored and preserved by `make clean`);
- place disposable analysis scripts or temporary outputs exclusively under `.work/tmp/` (cleaned by `make clean`);
- save the report as plain text and Mermaid only in `specs/{YYYY-MM}/{DD}-{slug}/research.md` (no binary media or HTML previews);
- when competing architectures or One-Way Doors remain genuinely contested before locking Section 7 Recommendations, optionally invoke `sdlc-challenge` and distill its Decision Block into Sections 5 and 7;
- never commit `.work/`;
- do not modify source code, `docs/`, commits, or branches.

## Rules for `.work/refs/`

- **Git repositories:** clone into `.work/refs/{repo-slug}/`. If it already exists with a clean working tree and upstream tracking, update via `git fetch --prune --tags` and `git pull --ff-only`, recording the commit, branch, and date. Never run `reset`, `clean`, `rebase`, or forced checkout inside `.work/refs/`.
- **Articles, RFCs, and documentation:** when keeping a local digest is helpful, save it to `.work/refs/{ref-slug}/source.md` with URL, access date, version, and key takeaways.
- Never delete `.work/refs/` automatically at the end of an analysis.

## Required Workflow

1. **Frame the central question:** define technical focus, scope, boundaries, and required references.
2. **Register sources:** assign stable IDs (`REF-001`, `REF-002`, ...) with URL or path, version/commit, and limitations.
3. **Audit the current project:** read relevant code, tests, contracts, and configuration; mark unverified details as `To confirm`.
4. **Compare critically:** for each relevant practice, state what the reference does, what this repository currently does, the concrete delta, enabling prerequisites, cost/risk, and suggested decision (`adopt`, `adapt`, `defer`, or `reject`).
5. **Verify boundaries:** confirm no recommendation turned into a WBS checklist (that belongs in `sdlc-plan`) and `git status` shows no changes outside `specs/`.

## Required Format

```markdown
# Comparative Research: <short name>

> Destination: `specs/{YYYY-MM}/{DD}-{slug}/research.md`

## 1. Executive Summary

## 2. Central Question and Scope

## 3. Sources Consulted

| ID | Source | Type | Version / Commit / Date | Role in Analysis |
| --- | --- | --- | --- | --- |
| REF-001 | ... | ... | ... | ... |

## 4. Current Project State

## 5. Direct Comparison

| Topic | Reference | Current Project | Delta | Recommendation |
| --- | --- | --- | --- | --- |
| ... | ... | ... | ... | ... |

## 6. Enabling Prerequisites and Risks

## 7. Recommendations (Adopt / Adapt / Defer / Reject)

## 8. Open Questions
```

## Final Response

Return the path to `research.md`, the references stored under `.work/refs/`, key differences, macro recommendations, and confirmation that no source code, `docs/`, branch, or commit was modified.
