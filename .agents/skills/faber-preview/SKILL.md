---
name: faber-preview
description: Shows an existing spec, with plan progress, evidence and review history, in the interface faber ui serves on this machine. Builds a separate mockup when a person wants to compare proposed designs or interactions. Leaves code, specs and docs untouched.
---

# Faber Preview

Show a spec in a browser, or build a separate mockup when somebody wants to compare designs.

`<root>` is the adopted project directory and `<id>` is the dated ID of the spec, which `faber -C "<root>" status` lists. Pass each placeholder as a single argument.

## What you write

Nothing, unless somebody asked for a mockup. Then you write one disposable file under `.work/tmp/previews/`. You change no code, record, documentation, branch or commit.

## Read a spec

Run `faber -C "<root>" ui <id> --port 0`. It serves until somebody interrupts it. Start it in the background when you can, wait for the line `Serving the interface at <address>` and check that the process still runs before you give the address. If you cannot keep it running, give the person the command.

To open one view, add its segment to the address.

| Request | Segment |
|---|---|
| Overview | None |
| Read the requirements | `/read/requirements` |
| Read the research | `/read/research` |
| Follow the plan | `/plan` |
| Trace a criterion | `/trace` |
| Inspect evidence | `/evidence` |
| Read the review | `/review` |

“Show me the plan” means serving the spec and giving its address with `/plan`. Reuse a server only if you started it for the same checkout.

Each page reads the records as they are on disk, and its control reads them again. A mark says what somebody recorded, and a verdict covers only the revision that it names. Neither authorizes work.

If the command fails, report what it said. Never build a mockup in its place. Stop only the server that you started, when the person is done with it.

## Compare designs

Read `faber -C "<root>" requirements show <id>` or `faber -C "<root>" plan show <id>`, whichever the mockup is about. Run `faber -C "<root>" work prepare` before the first write under `.work/`, and never read or write `.work/notes/`.

```text
faber -C "<root>" preview new .work/tmp/previews/<slug>/<view>.html --source specs/<id>/plan.md
```

It copies an offline template with a notice that names the source, and prints its address. Then edit the file.

- Keep the marked `<header data-faber-preview="non-authoritative">` with the path of one source record and the visible words `Non-Authoritative Preview` or `Prévia não autoritativa`.
- Show the options or the states that help the person decide, in the language of the source. Say which data is simulated.
- Keep the file offline: inline CSS, SVG and classic scripts. No module, remote font, external script or network call.
- Run `faber -C "<root>" preview check .work/tmp/previews/<slug>/<view>.html --json` after the last edit. Share the file only if it says `ok: true`. Try the interactions in a local browser when there is one.

## Hand over

Give the address or the verified `url`, the options and the simulated states. Say what you did not try.

A preview decides nothing. What the person accepts goes into the Markdown record, through its author. Never copy a preview into `specs/` or `docs/`, and never build from its code.
