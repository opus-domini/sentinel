---
name: faber-preview
description: Shows an existing spec, with plan progress, evidence and review history, in the interface faber ui serves on this machine. Builds a separate mockup when a person wants to compare proposed designs or interactions. Leaves code, specs and docs untouched.
---

# Faber Preview

Use the local interface to read existing specs. Create a separate disposable HTML mockup only for a requested design comparison.

## Check support before project access

Run `faber version --json` alone first. Wait for the result. For a requested mockup require `preview prepare`, `preview reconcile` and `preview check` in `capabilities`. Check protocol 1 in `authoring.limits.version` and the `preview` role, `preview prepare` command, `mockup` subject, `create` action, `absent` phase, `source` field and `Source` relation in `authoring.operations`. If support is missing or uncertain, stop immediately. Report the gap and no change. Do not inspect the project or switch to a manual write.

For an authorized mockup with `default: true`, use the reviewed `preview prepare` workflow below. A row with `default: false` requires explicit opt-in for this operation. A capability grants no write authority. Reading a spec only needs the `ui` capability and the commands needed to locate the spec. Read the project instructions. Use the adopted project directory for `<root>`. Resolve the exact dated `<id>` with `faber -C "<root>" status`. Keep previews local. Leave product code, tests, records, documentation, managed files, branches and commits untouched. Start only the spec interface described below.

## Read existing work

When asked to read a spec, follow a plan, inspect evidence or see a review, run `faber -C "<root>" ui <id> --port 0`.

It serves until it is interrupted. Start it in the background when you can, wait for the line `Serving the interface at <address>`, and check that the process still runs before you return the address. If you cannot keep it running, give the person the command to run instead. To open a particular view, append its segment to the address.

| Request | Segment |
|---|---|
| Overview | None |
| Read the requirements | `/read/requirements` |
| Read the research | `/read/research` |
| Follow the plan | `/plan` |
| Trace a criterion | `/trace` |
| Inspect evidence | `/evidence` |
| Read the review | `/review` |

For example, “show me the plan” means serving the spec and returning its address followed by `/plan`. Reuse an instance you started only after verifying the checkout. Start from its loopback origin and use `/specs/<id>` followed by the segment. Verify the displayed ID and view before handing off.

Explain that each page reads the records as they are on disk, and that its control reads them again after a change. A checkbox reports a mark and a verdict applies only to its recorded revision. Neither authorizes work. Stop only the server you started for this request, when the person is done with it. An open page reads only from the port of its address, so serve it again on that port.

If the command fails, report the diagnostic. Use a full ID for an ambiguous slug once the intended spec is clear. Never substitute a mockup for the interface.

## Compare hypothetical designs

Before writing under `.work/`, confirm `work-gitignored` passes in `faber -C "<root>" check --json`. Inspect `faber -C "<root>" work prepare --dry-run --json`. An empty `prepared` list on success means ready. If paths are missing, run `faber -C "<root>" work prepare --json` only for authorized paths. Stop workspace writes on failure or missing authority. Leave existing files and ignore rules intact. Never read or write `.work/notes/`. Read-only analysis can continue in memory.

Read `faber -C "<root>" requirements show <id>` or `faber -C "<root>" plan show <id>`. Verify the requested source and a fresh destination under `.work/tmp/previews/<slug>/<view>.html`. Use lowercase kebab-case names. Ask about missing, ambiguous or unauthorized paths. Stop on unsupported formats. Never reuse a file or follow a symlink.

### Prepare a requested mockup

Fix a separate scope from the request before preparing input. Never switch methods after a refusal. Name exactly one disposable destination and one dated source. Keep each substituted value as one argument.

```json
{"origin":"design request 4","role":"preview","destination":".work/tmp/previews/expiry-boundary/timeline.html","required":[{"op":"create","target":"mockup","links":[{"relation":"Source","id":"specs/<id>/plan.md"}]}],"exclude":["set-field"]}
```

Pass the operation array on stdin. The CLI uses its embedded template and adds a visible source notice. It copies no record text.

```json
[{"op":"create","source":"specs/<id>/plan.md"}]
```

```text
faber -C "<root>" preview prepare .work/tmp/previews/<slug>/<view>.html --input - --scope "<scope>" --dry-run --json
```

Compare the exact path, source, notice, generated HTML and checks with the original request. Stop on any mismatch. Keep `review` separately and the entire proposal in memory. After authorization submit the unmodified proposal once on stdin.

```text
faber -C "<root>" preview prepare .work/tmp/previews/<slug>/<view>.html --from - --review <reference> --json
```

Keep the writer exit separately. Reconcile each attempt, even with a complete receipt. Check `permissions_match` on every saved file. Pass the **entire** writer JSON with `"type":"receipt"` as `--receipt`, including a partial result. The `review` field must match your reference. A dry run or a usage error before dispatch gives no writer status. If the writer rejects a stale proposal, reconcile with its observed exit and report the missing receipt. An error envelope is not a receipt. Before customizing the shell, reconcile with the original proposal on stdin. For `<exit>` use the observed writer code. If the supervisor confirms this writer ended but its code was lost, use `terminated`. Use `unknown` while it could still publish. Neither word proves success. A transport code, matching bytes or a free lock cannot establish termination. Use an empty receipt argument if no reply arrived.

```text
faber -C "<root>" preview reconcile .work/tmp/previews/<slug>/<view>.html --from - --review <reference> --writer-status <exit> --receipt "<receipt>" --json
```

Customize only after `preview reconcile` exits 0 with `ok: true`. Stop on `changed_dependencies` even if the source link still matches and `check_ok` is true. Report the writer status, receipt, file, link and check separately. Matching bytes cannot prove authorship. Preserve conflicts. If the proposal is lost, report what cannot be verified. Wait for writer termination and an explicit decision before any recovery. Never replay.

### Customize and verify

1. Customize only the disposable copy. Keep the marked `<header data-faber-preview="non-authoritative">` with one visible source record path and the visible words `Non-Authoritative Preview` or `Prévia não autoritativa`.
2. Show the states or options that help the person decide. Use the source language. Label simulated data clearly.
3. Keep the file offline with inline CSS, SVG and classic scripts. Avoid modules, remote fonts, external scripts and network calls. Keep image references inside `.work/tmp/previews/`.
4. Run `faber -C "<root>" preview check .work/tmp/previews/<slug>/<view>.html --json`. Require exit 0 and `ok: true`. Check that the visible source path still matches the authorized `Source` link. Stop on any failure or mismatch before opening or sharing the mockup. Exercise interactions offline in a local browser when available. Report gaps. Keep screenshots under `.work/tmp/screenshots/`.
5. Return the verified `url`, options and simulated states. Hand accepted decisions back to the authorized record author.

## Keep Markdown authoritative

Never promote preview HTML to `specs/` or `docs/`. Implementation must use the recorded decisions and never copy code from a preview or read one as requirements. Workspace cleanup removes the previews.
