---
name: faber-requirements
description: Writes the requirements of a spec, grounded in evidence from the current repository, in specs/{YYYY-MM}/{DD}-{slug}/requirements.md. Use at the start of a spec to agree on problem, scope, rules, testable acceptance criteria and risks before technical planning.
---

# Faber Requirements

Turn a problem or an idea into requirements that a person can approve, a plan can follow and a review can test.

`<root>` is the adopted project directory and `<id>` is the dated ID of the spec. Pass each one as a single argument.

## What you write

`requirements.md` says what must be true when the work is done, why, and how to tell. You write no other file: no product code, `docs/` or plan. A branch or a commit needs the owner's word. A small local fix with clear acceptance needs no record at all.

- **The problem** says who needs the change and what fails today. Ground each claim in the code.
- **A rule** (FR, NFR) states one behavior or one guarantee. Leave the design to the plan.
- **A criterion** (AC) is a test that can fail. Include the case that separates correct behavior from a plausible bug, such as the exact deadline. Cases that share one judgment share one AC. Outcomes that a review could judge differently are separate criteria.
- **A goal, an exclusion, an impact or a risk** gets an ID because another line answers it. What nobody will cite is prose.
- **A question** names the person who can answer it, what the answer changes and what you suggest. A suggestion decides nothing. Record a decision with the words and the source of whoever made it, and record a choice of your own as yours. If the reason is missing, ask for it.

`specs/README.md` shows the exact form of every item. Follow its examples.

## Before you write

1. Read the project instructions and `specs/README.md`. Inspect the callers, the present behavior, its tests, the constraints and the documentation.
2. List the specs with `faber -C "<root>" status`. If one covers the topic, read `faber -C "<root>" status <id>` and `faber -C "<root>" requirements show <id>`.
3. Create a spec only when the owner asked for a new one. The slug has three to six lowercase words joined by hyphens. One command creates the spec and its draft.
   - A bounded change — `faber -C "<root>" spec new <slug> --compact`
   - Larger work — `faber -C "<root>" spec new <slug>`
   - A cross-cutting change or an incompatible contract — `faber -C "<root>" spec new <slug> --track architectural`. Name the decision that needs an ADR.
4. For a spec that has another record and no requirements, use `faber -C "<root>" requirements new <id>`.
5. If the spec has a research, read `faber -C "<root>" research show <id>`. If a contested fact decides the scope and nobody examined it, `faber-research` comes first.

Once an execution or a review exists, the requirements are frozen. Changed scope is a new spec that links this one.

## Write

Edit the file. Write in the language that its first line names. Keep that line, the numbered headings and the English keywords. Leave the lines about the approval as they are, because only `faber approve` writes them.

- **Do what was asked and nothing else.** “Add one goal” is one goal. Leave the other gaps of the draft in place and name them in your answer. If a condition of the request does not hold, or if only someone else can decide, stop and ask before you write.
- **Take the next number of the family.** `faber -C "<root>" requirements show <id> --index` lists what exists. After an approval, never give a number a new meaning.
- **Give every rule a criterion**, and read each criterion against the rules that it names. A link proves no coverage.
- **Answer each point of the research** to fix, adopt or settle. Link `[REC-01](research.md)` from the item that takes it up, or from the non-goal, decision or question that leaves it out. Leave a point that nothing answers for the owner to see.
- **Say how each risk is met** with a rule that mitigates it or a criterion that checks it. A risk may stay without an answer. Say that a person accepted one only when they did.

To change a rule that the owner approved, they have to ask for it. First check that the approved text is committed, because the next approval compares with it. Edit the rule in its place, and read every item that cites it. `faber -C "<root>" requirements show <id> --item <item-id>` lists them. If a later reader needs to know why the rule changed, record a decision. Then ask for approval again.

## Check and hand over

Run `faber -C "<root>" requirements check <id>`. It names each gap with its line, the rules without a criterion, the points of the research that nothing answers, and what changed since the approval. A passing check reads structure only.

Report the path, the complete digest, the track, what the scope leaves out, and the questions that are still open.

An approval is the decision of a person. Give the owner this command for their own terminal. It shows what is open and what changed, and asks one question.

```text
faber -C "<root>" approve <id>
```

If the owner decided in this conversation or in a pull request, run `faber -C "<root>" approve <id> --dry-run --json` first. Go on only if `kind` is `requirements` and `digest` is the one you reported for the text they read. Otherwise show the current text and ask again. Then record that decision, with the person and the place where they decided.

```text
faber -C "<root>" approve <id> --expect <draft-digest> --by "<owner>" --source "<instruction>" --json
```

Never answer for the owner, and never fill in a person or a place that you cannot point to. If a comparison has the `result` `missing`, `unknown` or `unreadable`, tell the owner that nobody can say what changed, so they have to read the whole record.
