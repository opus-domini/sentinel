---
name: faber-research
description: Produces a formal comparative analysis of external references (repositories, docs, RFCs, standards) against the current codebase and saves it to specs/{YYYY-MM}/{DD}-{slug}/research.md. Use when a spec needs technical benchmarking or comparison with external patterns before its requirements or its plan are written.
---

# Faber Research

Turn external or internal references into an evidence-based comparative analysis grounded against the actual state of the repository.

This skill is **read-only** over product code. It does not edit source code, does not edit `docs/`, and does not produce an implementation plan.

Before the first write under `.work/`, run `faber check` and stop if `work-gitignored` fails. `.work/notes/` belongs to the person: never read it as input or write to it.

## Ground rules

When invoking this skill:

- read the project instructions and `specs/README.md`;
- write in the language of the record: a new draft names it in its header line;
- work only with references supplied by the user or searches explicitly authorized by the user;
- separate external facts, local repository facts, trade-offs, and recommendations clearly;
- store cloned reference repositories and local source summaries exclusively under `.work/refs/` (preserved by workspace cleanup);
- place disposable analysis scripts or temporary outputs exclusively under `.work/tmp/` (cleaned by workspace cleanup);
- write only in `research.md`, as plain text and Mermaid, and leave the other records of the spec as they are;
- when competing designs for a hard-to-reverse decision remain contested before you write section 4 (recommendation), optionally invoke `faber-challenge` and copy its decision summary into sections 3 and 4;
- do not modify source code, `docs/`, commits, or branches.

## Keep references in `.work/refs/`

- **Git repositories:** clone into `.work/refs/{repo-slug}/`. If it already exists with a clean working tree and upstream tracking, update via `git fetch --prune --tags` and `git pull --ff-only`, recording the commit, branch, and date. Never run `reset`, `clean`, `rebase`, or forced checkout inside `.work/refs/`.
- **Articles, RFCs, and documentation:** when keeping a local digest is helpful, save it to `.work/refs/{ref-slug}/source.md` with URL, access date, version, and key takeaways.
- Never delete `.work/refs/` automatically at the end of an analysis.

## Find or start the record

Use `faber research list` to find reports. Research joins a spec: when none exists yet, create it with `faber spec new <slug>`, then run `faber research new <id>`. Read an existing report with `faber research show <id>`. The spec comes with a draft of its requirements. Leave that draft untouched for `faber-requirements`.

## Workflow

1. **Frame the central question:** define technical focus, scope, boundaries, and required references.
2. **Register sources:** keep top-level entries such as `- REF-01: source` in section 2. Give each a unique ID, URL or path, version or commit and limitations.
3. **Audit the current project:** read relevant code, tests, contracts, and configuration; mark unverified details as `To confirm`.
4. **Compare critically:** for each relevant practice, state what the reference does, what this repository currently does, the concrete delta, enabling prerequisites, cost/risk, and suggested decision (`adopt`, `adapt`, `defer`, or `reject`).
5. **Verify boundaries:** confirm no recommendation turned into a task checklist (that belongs in `faber-plan`) and `git status` shows no changes outside `specs/`.

## Handoff

Keep the four sections short. State the disputed question, register the sources, compare them with this repository, then give a recommendation with risks and remaining uncertainty. Cite the IDs when a requirement or design relies on a source. Run `faber research check <id>` to verify the outline and reference IDs. Evaluate source quality separately. Return the ID, path, strongest contrary evidence, recommendation and remaining uncertainties. A recommendation does not approve scope or design.
