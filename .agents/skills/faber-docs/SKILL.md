---
name: faber-docs
description: Keeps the repository’s living documentation, examples and decisions in sync with verified product behavior, following the project’s own publishing and validation conventions. Use after a change is verified, when a lasting decision needs an ADR, or when documentation has drifted from the code.
---

# Faber Docs

Keep the living documentation and the decisions in line with what the product verifiably does.

`<root>` is the adopted project directory. Pass each placeholder as a single argument.

## What you write

Documentation only: pages, architecture decisions and their navigation. You write no product code, test, record under `specs/`, commit or push. Being asked to edit gives no authority to create a page, a decision or a portal.

## Before you write

1. Read the project instructions, the navigation, the catalog of decisions, the affected code and the records of the spec. Read `git status --short` and the diff, so that you can tell your changes from the ones that were there.
2. Write in the language of the page. For a new page or decision, `faber -C "<root>" config show` prints the language of the documentation.
3. Follow the structure and the publishing conventions of the site. The `docs` and `adr` commands below are only for a Faber portal. Elsewhere, write the decision where the project keeps them.
4. Ask when the destination is missing or there is more than one. For an architecture decision, settle whether the owner wants a change to an existing one or a new proposal.

Only when asked to add a portal, read `faber -C "<root>" docs init --dry-run --json` with the owner: it names the starter pages, the managed assets and the change to the manifest. Then run `faber -C "<root>" docs init --json`. Stop on a conflict.

## Write

- **Verify each claim and example** against the current implementation. An output on a page is what the command prints.
- **Living documentation stands alone.** It never links to `specs/` or to a preview.
- Keep the prose, the links and the pages that nobody asked you to change, and never edit a managed file.

### Images and diagrams

- **Text and Mermaid first:** prefer Mermaid diagrams for architecture, workflows, states, and sequences so PR diffs stay reviewable and Git history carries no binaries.
- **Durable images only under `docs/assets/<topic>/`:** when a real screenshot or permanent visual asset is indispensable in living docs, store it under `docs/assets/<topic>/` with a descriptive `kebab-case` filename and optimized size, referenced via relative path.
- **Never from previews:** disposable previews under `.work/tmp/previews/` are never promoted to `docs/`; durable visuals in `docs/assets/<topic>/` come only from the implemented system.

### Mermaid on a Faber portal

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

The portal uses Mermaid's built-in layered layout. GitHub can place the same diagram differently. Give each diagram an `accTitle` and an `accDescr`. Inspect the rendered page at laptop width. If the diagram shrinks to fit, shorten the labels or change the flow direction. Check that arrows and group titles stay legible in full screen too.

## Architecture decisions

A decision is one page and one row in the catalog. `faber -C "<root>" adr list --json` finds it, and `faber -C "<root>" adr show <adr>` reads it. The four-digit IDs belong to the catalog, and are not the decisions of a plan.

- **Start one** only on an explicit request. Preview `faber -C "<root>" adr new <slug> --title "<decision>" --dry-run --json`, confirm the title and the path, and run `faber -C "<root>" adr new <slug> --title "<decision>" --json`. It creates a **Proposed** page and its row.
- **Write it** in Markdown while it is Proposed. A reader needs what forced the choice, the choice itself, the strongest alternative with the reason against it, and what the team pays from now on.
- **Accepting or rejecting it is the owner's decision.** Record it only on their word, in the page and in its row.
- **Never rewrite an accepted decision.** A later one amends or supersedes it, and its row names the relation, as in `Supersedes [0004](0004-slug.md)`. Mark the earlier one as superseded.
- **The page and its row have to agree** in title, date and status. Change both, then run `faber -C "<root>" adr check <adr> --json`. If they disagreed before you came, ask which one holds.

When the owner wants to see the exact change of a decision or of the sidebar before it is written, `adr edit` and `docs edit` prepare it, publish it once and compare the result. `faber adr edit --help` and `faber docs edit --help` show how.

## Check and hand over

1. Run the documentation check of the project. On a Faber portal that is `faber -C "<root>" docs check --json`. Without one, open every link that you changed and say so.
2. Read the rendered pages. `faber -C "<root>" docs serve --port 0` prints a loopback address. Stop your server when you are done.
3. Compare the tree with what you noted at the start. Nothing outside the request may have changed.

Report the pages that changed, the commands with their results and the claims that nobody verified.
