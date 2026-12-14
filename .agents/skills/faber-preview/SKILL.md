---
name: faber-preview
description: Builds a disposable, offline, single-file HTML preview under .work/tmp/previews/ from an existing requirements.md or plan.md. Use when seeing a UI flow, a CLI mockup or an architecture view would help a person decide before approving scope or design. Strictly read-only over code, specs/ and docs/; never replaces the Markdown records.
---

# Faber Preview

Generate a fast, self-contained HTML view of the requirements (`requirements.md`) or the implementation plan (`plan.md`) of a spec so a person can judge layout, state transitions, CLI output or architecture before approving the scope or the design.

`.work/notes/` belongs to the person: never read it as input or write to it.

## What this skill may write

This skill is **strictly read-only** over product code, tests, `specs/`, `docs/`, commits, and branches. It writes **exclusively** to `.work/tmp/previews/` (and optional screenshots of its own output under `.work/tmp/screenshots/`), which workspace cleanup removes.

## Ground rules

When invoking this skill:

- read the project instructions;
- run in a **delegated subagent or separate turn** whenever supported, so large HTML output stays out of the planning context;
- write preview labels, headings and annotations in the language of the source record;
- copy `.agents/skills/faber-preview/assets/preview-shell.html` as a file, never by retyping it, and reuse its design tokens instead of writing new CSS;
- keep every preview **offline and single-file**: inline CSS, inline SVG, and inline classic `<script>` only (relative local `<img>` assets inside `.work/tmp/previews/` are permitted when comparing generated images);
- never use an external `<script src="http...">`, an external `<link href="http...">` (CDNs or web fonts), a `type="module"` script, or a remote `fetch()` / `XMLHttpRequest` call. They break under `file://`;
- keep the top `data-faber-preview="non-authoritative"` banner and replace its placeholder with the path of the source record.

## Where previews live

```text
.work/tmp/previews/<slug>/<view>.html
```

- Use the slug of the spec as `<slug>` (for example `.work/tmp/previews/auth-flow/ui.html` and `plan.html`), so the views of one spec stay together.
- For a quick single-view preview, `.work/tmp/previews/<slug>.html` is also valid.

## Workflow

1. **Read the source record:** read the target with `faber requirements show <id>` or `faber plan show <id>`, and `.agents/skills/faber-preview/assets/preview-shell.html` for tokens, interactive tab and state helpers, and commented component slots.
2. **Build a focused preview:** render only what helps the person decide (a screen wireframe with `populated`/`empty`/`loading`/`error` state toggles, a side-by-side option comparison, an inline SVG flow diagram, or a mock CLI terminal). Keep mock data realistic and clearly marked as mock.
3. **Run the guard:**

```sh
faber preview check .work/tmp/previews/<slug>/<view>.html
```

   Fix every failure it reports before presenting the preview. If it reports that Git does not ignore `.work/`, stop and tell the person.
4. **Optionally look at the result:** if a local headless browser CLI is installed, you may capture `.work/tmp/screenshots/<slug>-<view>.png` to check overflow and contrast before sharing.
5. **Present it:** return the `file://` URL printed by `faber preview check`. If the preview needs an HTTP origin (for example clipboard or history APIs), say so and let the person serve the directory on loopback. Do not start a server.

## Markdown stays the source of truth

- **Write decisions back:** every visual, layout, copy or architectural decision accepted while reviewing a preview must be written into `requirements.md` or `plan.md` (text and Mermaid) **before** you regenerate the preview or the person approves.
- **Never an input for implementation:** `faber-implement` must never read `.work/tmp/previews/` as requirements or copy prototype HTML/CSS into production code. A gitignored `.work/` does not even reach a sibling worktree.
- **Never promoted:** preview HTML never moves to `specs/` or `docs/`. `faber-docs` documents only the implemented system.

## Final response

Reply concisely with: the generated preview path, the `file://` URL printed by `faber preview check`, a short list of the views and states included, confirmation that no code, `specs/` or `docs/` file was modified, and a reminder to write accepted decisions back into `requirements.md` or `plan.md` before approval.
