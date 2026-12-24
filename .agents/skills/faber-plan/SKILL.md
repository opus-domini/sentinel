---
name: faber-plan
description: Turn approved requirements into a traceable plan of verifiable milestones in a dated plan.md. Use for standard and architectural changes after scope approval.
---

# Faber Plan

Turn approved requirements into a design and into work that another session can carry out and verify.

`<root>` is the adopted project directory and `<id>` is the dated ID of the spec. Pass each one as a single argument.

## What you write

`plan.md` says how the work meets the requirements and in which order. You write no other file: no product code, requirements or documentation. A branch or a commit needs the owner's word.

- **A part** names one piece that carries the design and what it does.
- **A decision** records a choice that another reader may question, with the alternative that lost. Give the reason. A choice of your own is recorded as yours, and a person's only with their words and their source.
- **A milestone** is one coherent change that leaves the project working. State what it delivers when its title does not say it.
- **A task** names the files that it changes. Documentation, or an ADR, is the task that answers its impact.
- **A validation** proves a criterion with a command that exists in this project, and says what would make it fail. Read every scenario, example and constraint of the criterion before you assign one.
- **A closure condition** can be checked before the next milestone starts. What needs a published or installed result is a final check.
- **An open risk** is one that this plan does not remove, or a suggestion that it builds on while the question is open.

`specs/README.md` shows the exact form of every item. Follow its examples.

## Before you write

1. Read the project instructions and `specs/README.md`.
2. Read `faber -C "<root>" status <id>`. The requirements must be approved. A passing check is no approval. If they are pending or reopened, hand them back to the owner.
3. Read `faber -C "<root>" requirements show <id>`, and `faber -C "<root>" research show <id>` if there is a research.
4. Inspect the code, its callers, the tests, the import boundaries, the automation and the documentation before you name a path or a command.
5. If the owner asked for a plan and none exists, create it with `faber -C "<root>" plan new <id>`. The draft holds one validation for each criterion.

Once an execution or a review exists, the plan is frozen. A changed design is a new spec that links this one.

## Write

Edit the file. Write in the language that its first line names. Keep that line, the numbered headings and the English keywords. Leave the lines about the approval as they are, because only `faber approve` writes them. Marks and results belong to the execution.

- **Give each fact one place**: the file in the task, the choice in the decision, the open risk under its heading.
- **Follow the project's own policy** for branches and checks. Without one, plan a branch from the default branch, fast checks at each closure and the integrated checks at the end.
- **Keep apart** what a local check, remote CI, a publication and an observation can prove. For an observation, give its start, its length and its threshold.
- **Link the point of a research** as `[REC-01](research.md)` from the task or decision that takes it up. Tell the owner about the others.
- **Stop when the scope has to change.** The plan does not add a requirement. Use `faber-challenge` for a decision that is hard to reverse.

`faber -C "<root>" plan show <id> --index` lists every item, and `faber -C "<root>" plan show <id> --item <item-id>` shows one with everything that names it.

To change a plan that the owner approved, they have to ask for it. First check that the approved text is committed, because the next approval compares with it. If the plan only reopened because its scope changed, change what the new scope needs. Then ask for approval again.

## Check and hand over

Run `faber -C "<root>" plan check <id>`. It names each gap with its line, the criteria without a validation, the impacts without a task, and what changed since the approval. A passing check reads structure only.

Report the path, the complete digest, the decisions, the sequence, the open risks and what nobody verified.

An approval is the decision of a person. Give the owner this command for their own terminal. It shows what is open and what changed, and asks one question.

```text
faber -C "<root>" approve <id>
```

If the owner decided in this conversation or in a pull request, run `faber -C "<root>" approve <id> --dry-run --json` first. Go on only if `kind` is `plan`, `digest` is the one you reported for the text they read, and `requirements` is the digest that `faber -C "<root>" status <id>` prints for them now. Otherwise show the current plan and ask again. Then record that decision, with the person and the place where they decided.

```text
faber -C "<root>" approve <id> --expect <plan-digest> --requirements <requirements-digest> --by "<owner>" --source "<instruction>" --json
```

Never answer for the owner, and never fill in a person or a place that you cannot point to. If a comparison has the `result` `missing`, `unknown` or `unreadable`, tell the owner that nobody can say what changed, so they have to read the whole record. An approved plan authorizes its work. A commit, a push, a pull request or a release needs its own authority. Stop before implementation.
