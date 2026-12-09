---
name: sdlc-preview
description: Builds a disposable, offline, single-file HTML visual preview under .work/tmp/previews/ from an existing spec.md or plan.md so humans can inspect UI flows, CLI mockups, or architecture visuals before Gate #1 or Gate #2. Strictly read-only over code, specs/, and docs/; never replaces Markdown specs.
metadata:
  author: faber
  version: "1.0.1"
---

# SDLC Preview

Generate a fast, self-contained HTML visual projection of a specification (`spec.md`) or implementation plan (`plan.md`) so humans can validate layout, state transitions, CLI output, or architecture visually before approving Gate #1 or Gate #2.

## Strict Write Scope

This skill is **strictly read-only** over product code, tests, `specs/`, `docs/`, commits, and branches. It writes **exclusively** to `.work/tmp/previews/` (and optional visual self-check captures under `.work/tmp/screenshots/`), which are gitignored under `.work/` and cleaned automatically by `make clean`.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, and the target `spec.md` and/or `plan.md`;
- run in a **delegated subagent or separate turn** whenever supported so large HTML output never pollutes active planning context;
- write human-facing preview labels, headings, and annotations in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang`; default `en`);
- start from `.agents/skills/sdlc-preview/assets/preview-shell.html` so visual styling reuses the bundled dark design tokens without reinventing CSS;
- keep every preview **100% offline and single-file**: inline CSS, inline SVG, and inline classic `<script>` only (relative local `<img>` assets inside `.work/tmp/previews/` are permitted when comparing generated images);
- forbid external `<script src="http...">`, external `<link href="http...">` (CDNs or web fonts), `type="module"` scripts, and remote `fetch()` / `XMLHttpRequest` calls that break under `file://`;
- preserve the top `data-faber-preview="non-authoritative"` banner citing the canonical source path (`specs/{YYYY-MM}/{DD}-{slug}/{spec|plan}.md`);
- never edit product code, `specs/`, `docs/`, commits, or branches during this invocation.

## Destination Convention

```text
.work/tmp/previews/<slug>/<view>.html
```

- Use `<slug>` matching the initiative slug (for example `.work/tmp/previews/auth-flow/ui.html` or `plan.html`) so multiple views stay grouped and cleanable via `rm -rf .work/tmp/previews/<slug>`.
- For a quick single-view preview, `.work/tmp/previews/<slug>.html` is also valid.

## Required Workflow

1. **Read source contract:** inspect the target `spec.md` or `plan.md` (and `.agents/skills/sdlc-preview/assets/preview-shell.html` for tokens, interactive tab/state helpers, and commented component slots).
2. **Synthesize focused preview:** render only what helps the human decide (screen wireframe with `populated`/`empty`/`loading`/`error` state toggles, side-by-side option comparison, inline SVG flow diagram, or mock CLI terminal). Keep mock data realistic and clearly marked as mock.
3. **Run the mechanical guard:** execute:

```sh
.agents/skills/sdlc-preview/scripts/check-preview.sh .work/tmp/previews/<slug>/<view>.html
```

   Fix every reported failure (path confinement, missing non-authoritative banner, CDN link, `type="module"`, or network fetch) before presenting the preview.
4. **Optional visual self-check:** if a local headless browser CLI is installed, you may capture `.work/tmp/screenshots/<slug>-<view>.png` to check overflow and contrast before sharing (strictly optional).
5. **Present to human:** return the clickable `file://<abs-path>` URL printed by `check-preview.sh`. Only if the preview genuinely requires an HTTP origin (for example clipboard or history APIs), suggest a local loopback server:

```sh
python3 -m http.server --bind 127.0.0.1 -d .work/tmp/previews/<slug> 3001
```

## Mandatory Sync-Back and Authority Boundaries

- **Markdown remains the sole source of truth:** every visual, layout, copy, or architectural decision accepted during preview review MUST be written back into `spec.md` or `plan.md` (text + Mermaid) **before** regenerating a revised preview or signing off Gate #1/#2.
- **Hard implementation boundary:** `sdlc-implement` must never read `.work/tmp/previews/` as requirements or copy prototype HTML/CSS into production packages (gitignored `.work/` does not even propagate to sibling `../.worktrees/`).
- **Hard repository boundary:** never commit `.html`/`.htm` files under `specs/` (blocked mechanically by `specs-no-binaries` in `faber check`) and never promote preview HTML to `docs/` (`sdlc-docs` documents only the implemented system).

## Final Response

Reply concisely with: the generated preview path, the `file://` URL emitted by `check-preview.sh`, a short list of views/states included, confirmation that no code/`specs/`/`docs/` files were modified, and a reminder to sync accepted decisions back into `spec.md`/`plan.md` before gate sign-off.
