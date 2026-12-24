# Specs

Each directory here is one change, from the first question to the last review. Its records live beside the code, so a pull request shows the decision, the criteria and the evidence together.

```text
specs/{YYYY-MM}/{DD}-{slug}/
  research.md       The answer to one question, and its sources. Optional.
  requirements.md   What must be true, and how to tell.
  plan.md           The design, the milestones and the planned checks.
  execution.md      The progress, computed from a log of evidence.
  review.md         The verdict, computed from a log of evaluations.
```

The path carries the day the spec started and a slug of three to six words, as in `2026-12/13-expire-stale-reservations`. `faber spec new <slug>` creates it with a draft of its requirements. Each other record joins later with its own `new`.

| To do this | Run |
|---|---|
| List the specs, or see where one stands | `faber status`, `faber status <id>` |
| Read a spec in a browser | `faber ui <id>` |
| Read a record, its index or one item | `faber plan show <id>`, with `--index` or `--item M01.VAL01` |
| Check a record | `faber plan check <id>` |
| Decide on the requirements or the plan | `faber approve <id>`, at your terminal |

You write the research, the requirements and the plan in Markdown. Faber writes the other two: each result goes in with `faber execution record`, and each evaluation with `faber review record`.

## What the five share

- **The first line** names the record, its format and its language, as in `<!-- faber:plan v8 en -->`. All five use v8.
- **The title** names the record and the change, as in `# Plan — expire stale reservations`.
- **The list under the title** belongs to Faber: the track, the status, who decided and the records that this one follows. Only `Examined`, in a research, is yours to correct. Put a note of your own in a paragraph below the list.
- **The numbered headings** stay as `new` wrote them. A section with nothing to say holds one word, such as `None.`
- **An item** opens with its ID, then the IDs that it answers: `- AC-01 (FR-01): title`. Under it, indented lines hold the rest.
- **A label** is in bold, without a colon: `- **Affects** FR-01`. Under an item a label is plain: `- Mitigation (FR-01): text`. A label takes a capital and its value does not, as in `**Verdict** approved`.
- **The first line of an item** makes sense alone, because the lists show nothing else. A criterion, a recommendation, a milestone, a finding and each item of the plan have up to 100 characters there.
- **Blank lines** stand before and after every heading. Leave one between two items when one of them goes on below its first line.
- **Commands, paths and names from the code** go in backticks.
- **Labels, keywords and IDs** stay in English in every language, `Against` too. Everything else uses the language of the first line.

An ID has at least two digits, and three in `EV`, `EVAL` and `REV`. Gaps are fine. Decisions share one sequence across the requirements and the plan. Keep the ID when you move or reword an item. **After an approval, never give a number a new meaning.**

A check reads the structure. It cannot tell whether a rule is right, a link is true or a test proves anything.

The examples below follow one change from the question to the verdict.

## Research

A research answers one question. The first two sections are enough to decide, and the sources follow. Add `## 4. Evidence` only for a table, a diagram or a run that a reader needs in order to check the answer.

```markdown
<!-- faber:research v8 en -->

# Research — the clock that decides expiry

- **Examined** 2026-12-13 on 65d2842

## 1. Answer

**Which clock decides that a reservation expired?**

The database clock. Checkout and the API ask two clocks today, and both can accept the same seat.

- **Limit** Nothing ran under production load.

## 2. Recommendations and Open Points

- REC-01 (REF-01): **Fix** — Checkout trusts the clock of its own server
  - `pay.go:41` compares with the local time. In 3 of 200 runs both callers accepted the same seat.

- REC-02 (REF-01, REF-02): **Adopt** — Read the database clock once per request
  - It costs 0.4 ms.
  - Against: One more argument in four callers.

- REC-03: **Open** — Does a payment that started before the deadline count?

## 3. Sources

- REF-01: Two-client run on the test cluster, 2026-12-13. 200 runs, failures included.
- REF-02: PostgreSQL 18 manual, section 9.9, date and time functions.
```

| Word | What it says |
|---|---|
| **Limit** | What the author did not examine and that could change the answer. |
| **Fix** | Something is wrong today. |
| **Adopt** | Start doing this. |
| **Open** | Someone has to decide or measure it. |
| **Keep**, **Defer**, **Reject** | The point is closed until new facts appear. |

Link each point from the item that takes it up or leaves it out, as `[REC-01](research.md)`. While a decision waits, the checks list the points to fix, adopt or settle that no item answers.

## Requirements

```markdown
<!-- faber:requirements v8 en -->

# Requirements — expire stale reservations

- **Track** standard
- **Status** pending

## 1. Summary and Problem

A late checkout can take a seat that someone else reserved.

## 2. Current Context (Repository Evidence)

`pay.go` and `api.go` accept a reservation while its row exists, up to an hour after the expiry.

## 3. Goals

- G-01: A seat is free again at the deadline.
- G-02: Checkout and the API give the same answer.

## 4. Out of Scope (Non-Goals)

- NG-01: The cleanup keeps its schedule.

## 5. Functional Requirements

- FR-01 (G-01, G-02): Checkout and the API refuse a reservation at or after its expiry.
  The database clock decides. This takes up [REC-01](research.md) and [REC-02](research.md).

## 6. Non-Functional Requirements and Invariants

- NFR-01 (G-01): A late cleanup never extends a reservation.

## 7. Acceptance Criteria

- AC-01 (FR-01, NFR-01): Refuse a stale row at the deadline
  - Given a reservation that expired at noon
  - And its row is still there
  - When checkout and the API read it at noon
  - Then both refuse it

## 8. Expected Impacts (Architecture, Contracts, CLI/API, Docs)

- IMP-01 (FR-01): **Docs** — The booking guide has to name the exact deadline.

## 9. Risks and Mitigations

- RISK-01: A stale row lets two customers claim one seat.
  - Mitigation (FR-01, NFR-01): Compare the deadline even when the row exists.
  - Check (AC-01): Ask both callers at the deadline.

- RISK-02: A customer still sees a reservation that expired.

## 10. Decisions and Open Questions

### Questions

#### Q-01

**Does a payment that started before the deadline count?**

- **For** Ana Lima
- **Affects** FR-01

This is [REC-03](research.md).

**Impact** A slow bank could cost the customer the seat.

**Suggested** Count the moment when the payment starts.

#### Q-02

**Where does the rule read the clock?**

- **Delegated to** Plan
- **Affects** FR-01

**Impact** Both callers have to agree on the same instant.

### Decisions

#### DEC-01

**Keep the schedule of the cleanup**

- **Affects** NG-01, RISK-02
- **Decided by** Ana Lima
- **Date** 2026-12-13
- **Source** Comment on the cutoff proposal

An expired row can stay visible for an hour, and nobody can book it.
```

A bounded change uses the compact form, `faber spec new <slug> --compact`. It has four sections with the same items.

| Item | Section | Compact | What it says |
|---|---|---|---|
| `G`, `NG` | 3, 4 | 1 | An outcome that rules support, and a boundary of this change. |
| `FR`, `NFR` | 5, 6 | 2 | A behavior, and a guarantee. They name the goals that they support. |
| `AC` | 7 | 3 | A test that can fail. It names the rules that it covers. |
| `IMP` | 8 | 4 | A consequence outside the rules that a task of the plan answers, with its area in bold. |
| `RISK` | 9 | 4 | What can happen. `Mitigation` names rules and `Check` names criteria. Both are optional. |
| `Q`, `DEC` | 10 | 4 | A question, and a choice with its reason. |

Only `FR` and `AC` are mandatory. Give the others an ID when another line will cite them, and write prose otherwise. If the change has no impact, write one `- **No impacts** reason` in their place. In the compact form, the impacts come first in section 4, then the risks, then the questions and the decisions under `### Questions` and `### Decisions`.

### Criteria

Write the title and the steps in the language of the record, and keep the keywords as shown.

```markdown
- AC-01 (FR-01): Reject a late booking
  - Given a reservation expires at noon
  - And its row is still present
  - When I try to pay at noon
  - Then checkout refuses the payment
  - But the seat count stays unchanged

- AC-02 (FR-01, NFR-01): Apply the same cutoff in the API
  - Constraint: Read the clock once per request.

  #### Scenario Outline: Check the deadline

  - Given a reservation expires at noon
  - When I call the API at `<time>`
  - Then the decision is `<decision>`

  ##### Examples:

  | time     | decision |
  | -------- | -------- |
  | 11:59:59 | accept   |
  | 12:00:00 | reject   |

- AC-03 (NFR-02): Bound response time
  - Constraint: Each response takes at most 50 ms on the test machine.
```

- **Steps.** `Given` sets the context, `When` acts and `Then` says what follows. `And` and `But` continue the same phase. Repeat `When` and `Then` for a new action with its own outcome.
- **Scenarios.** With several contexts under one criterion, start each with `#### Scenario: Title` or `#### Scenario Outline: Title`. Only an outline takes examples.
- **Examples.** Give each case its own row, such as each side of a deadline. A name in `<angle brackets>` in a step is a column of the table. It starts with a letter and holds letters, digits, hyphens and underscores. Each cell holds a value in plain text.
- **Constraint.** A measurable limit. It stands alone or before the scenarios that it governs.
- **Note.** An optional last line, `- Note: text`, explains a choice.

A criterion keeps one ID for all its scenarios, examples and constraints, and a review judges them together.

### Questions and decisions

| Line | Where | What it says |
|---|---|---|
| **For** or **Delegated to** | Question | The person who can answer, or `Plan` when the plan decides. |
| **Impact**, **Suggested** | Question, as paragraphs | What the answer changes, and what the author would do. A suggestion decides nothing. |
| **Affects** | Both | The items that the answer or the choice touches. A choice that touches none says `- **Scope** Checkout`. |
| **Answers** | Decision | The question that it settles, as `[Q-01](#q-01)`. The one for a person is answered here, and a delegated one in the plan. |
| **Defers** | Decision | The question that it puts off, with a paragraph **Revisit when**. |
| **Supersedes** | Decision | The earlier decision that it replaces. The earlier one stays. |
| **Decided by**, **Date**, **Source** | Decision | The person, the day and where they said it. |

An agent that decides something itself writes `- **Decided by** Agent` alone. The approval of the record dates that choice. Never write a person's name without their words.

The owner can approve while a question is open. A plan that builds on its suggestion says so under **Open risks**.

```markdown
#### DEC-03

**Leave slow payments for later**

- **Defers** [Q-01](#q-01)
- **Affects** FR-01
- **Decided by** Ana Lima
- **Date** 2026-12-14
- **Source** Comment on the draft

Nobody knows how often a bank takes that long.

**Revisit when** One month of payments is measured.
```

## Plan

```markdown
<!-- faber:plan v8 en -->

# Plan — expire stale reservations

- **Requirements** [requirements.md](requirements.md)
- **Status** pending

## 1. Summary and Goal

One rule decides the deadline, and both callers ask it.

## 2. Decisions and Parts

### Parts

- **`expiry.go`** — Holds the rule and receives the instant.
- **Checkout and the API** — Read the database clock and ask the rule.

### Decisions

#### DEC-02

**Pass the instant to the rule**

- **Answers** [Q-02](requirements.md#q-02)
- **Affects** FR-01
- **Decided by** Agent

A test can supply noon without waiting for a clock.

**Alternative** Read the clock inside the rule. Every test would then need a fake clock.

## 3. Strategy and Order

- **Branch** `fix/reservation-expiry`, from `main`

The rule comes first, because both callers need it.

### Open risks

- A read on a replica can lag behind the clock of the primary.

## 4. Milestones

### M01: Enforce the deadline

- **Delivers** Checkout and the API refuse a reservation at its deadline.

#### M01 Tasks

- M01.TASK01: Write the rule in `expiry.go`
  - It takes the expiry and the current instant, and returns one answer.

- M01.TASK02: Ask the rule from `pay.go` and `api.go`

- M01.TASK03 (IMP-01): Name the deadline in `docs/booking.md`

#### M01 Validations

- M01.VAL01 (AC-01): Run `make test-expiry`
  - It asks both callers one second before noon, at noon and one second after.
  - It fails if the rule accepts noon itself.

#### M01 Closure criteria

- M01.CLOSE01: `make check` passes on the branch

## 5. Final Validation

### Before the merge

- FINAL01: Verify all criteria against the final revision
```

- **Parts** name the pieces that carry the design and what each one does.
- **Decisions** hold a choice that a reader may question, with one paragraph **Alternative** for what lost.
- **Branch** says where the work happens. **Open risks** list what this plan does not remove, or say `None known.`
- **Delivers** says what holds once the milestone closes, when its title does not.
- **A task** names the files that it changes. Documentation is a task too, and it names the impact that it answers.
- **A validation** names the criteria that it proves. Every criterion needs one.
- **A closure criterion** can be checked before the next milestone starts. What needs a published or installed result goes to the final validation.

A plan with the status `unrecorded` comes from before Faber recorded approvals. It can lack its parts and its open risks.

## Execution

Faber computes the first section from the plan and the entries: what holds in each milestone, the limits that stand and the entry behind each mark.

```markdown
## 1. Progress

<!-- Faber computes this section from the plan and section 2. -->

| Milestone | Done | Open |
| --- | ---: | --- |
| M01: Enforce the deadline | 5 of 5 | — |
| FINAL: Final Validation | 0 of 1 | FINAL01 |

- **Limit** M01.VAL01: one time zone. · [EV-001](#ev-001)

### M01: Enforce the deadline

- [x] M01.TASK01: Write the rule in `expiry.go` · [EV-001](#ev-001)
- [x] M01.TASK02: Ask the rule from `pay.go` and `api.go` · [EV-001](#ev-001)
- [x] M01.TASK03 (IMP-01): Name the deadline in `docs/booking.md` · [EV-001](#ev-001)
- [x] M01.VAL01 (AC-01): Run `make test-expiry` · [EV-003](#ev-003)
- [x] M01.CLOSE01: `make check` passes on the branch · [EV-003](#ev-003)

### FINAL: Final Validation

- [ ] FINAL01: Verify all criteria against the final revision
```

The second section is a log that only grows. Here a review found a case that the first test had missed.

```markdown
### EV-002

**A retry in the API still accepts noon**

- **Recorded** 2026-12-15 on 4c1d9e0
- **Reopened** M01.VAL01 ([REV-001](review.md#rev-001)): the test never retried a request.

### EV-003

**The API asks the rule again before a retry**

- **Recorded** 2026-12-16 on 8d4e5f6
- **Repairs** [EV-002](#ev-002)
- **Passed** M01.VAL01 ([REV-001](review.md#rev-001)): `make test-expiry`: 8 passed, with a retry.
- **Passed** M01.CLOSE01: `make check` exited 0.
```

| Word | What it says |
|---|---|
| **Recorded** | The day and the commit that the project held. It ends with `uncommitted` when files outside `specs/` differ from that commit. |
| **Done** | Tasks that are finished. |
| **Passed**, **Failed** | Checks that ran, with their result. |
| **Reopened** | Marks that no longer hold, with the cause. |
| **Also reopened** | The closure and the final checks that fall with them. Faber derives it. |
| **Repairs** | The entries that this one answers. Faber derives it. |
| **Observed** | A fact that changes no mark. |
| **Limit**, **Lifted** | What the evidence does not cover, until an entry lifts it. |
| **Corrects** | An earlier entry that says something wrong. Its text stays. |
| **Archived** | Marks from before the log. They prove nothing. |

## Review

Faber computes the first section from the evaluations: the latest verdict, what nobody checked, each finding and each criterion.

```markdown
## 1. Verdict

<!-- Faber computes this section from section 2. -->

**Both callers refuse noon, retries included**

- **Verdict** approved · [EVAL-002](#eval-002)
- **Reviewed** 2026-12-16 on 37a1ee3
- **Limit** Nobody ran a slow network.

### Findings

- [x] [REV-001](#rev-001) (major): The API retries with the old answer · resolved in [EVAL-002](#eval-002)

### Criteria

- **Passed** AC-01
```

The second section is a log that only grows. This is the first evaluation of the same change.

```markdown
### EVAL-001

**The API still accepts a retry at noon**

- **Verdict** changes requested
- **Reviewed** 2026-12-15 on 4c1d9e0
- **Limit** Nobody ran a slow network.

<!-- faber:reviewed content sha256:6f3b4b0e… after EV-001 -->

#### Findings

##### REV-001

**The API retries with the old answer**

- **Severity** major
- **Where** `api.go:88`

The retry reuses the answer from 11:59:59. A second request at noon books the seat.

- **Fix** Ask the rule again before each retry.

#### Criteria

- **Failed** AC-01 ([REV-001](#rev-001)): the retry at noon was accepted.

#### Checks

I ran `make test-expiry` and then two requests against the API with the clock at noon.
```

| Word | What it says |
|---|---|
| **Verdict** | `approved`, `changes requested` or `blocked`, from the reviewer. The findings and the results have to allow it. |
| **Reviewed** | The day and the commit that the reviewer read. The comment below it keeps a digest of the project and the last entry of evidence. |
| **Limit** | What the evaluation does not cover. |
| **Severity** | `blocker`, `major`, `minor` or `suggestion`. It never changes. |
| **Resolved**, **Partial**, **Open** | The last word about an earlier finding. One that nobody mentions stays open. |
| **Passed** | A criterion checked in this evaluation. |
| **Carried** | Checked in the evaluation that the line names, with the reason why the result still holds. |
| **Failed**, **Missing** | A case failed, or nothing proves it. The line names the finding to repair. |
| **Deferred** | It belongs to a later phase, with the condition that completes it. |

## Approval and change

The owner runs `faber approve <id>` at a terminal, once for the requirements and once for the plan. The command shows what is still open and what changed since the last approval, and asks one question. An agent never answers it. If the owner decided somewhere else, an agent records that decision with the digest that the owner read, their name and the place. Faber records a decision. It does not verify the person.

**To change an approved rule:**

1. Commit the approved text, because the next approval compares with it.
2. Edit the rule in its place.
3. Read every item that cites it. `faber requirements check <id>` lists what changed and who cites it.
4. If a later reader needs to know why, add a decision with the reason.
5. Ask for approval again. The plan that followed the earlier text needs a new one too.

`faber execution new <id>` freezes the requirements and the plan. After that, a new rule is a new spec that links this one. A fact that leaves both as they are goes into the execution as an observation.

## Rules

1. **Keep history.** Entries and evaluations stay as they are, and a new one corrects an old one. Convert an older format only on purpose, and keep its dates, IDs, results and decisions. Never invent a proof, a date or a person.
2. **Keep specs apart from `docs/`.** A spec tells what happened at one moment. What stays true goes to `docs/` with `faber-docs`, and neither the code nor `docs/` depends on a spec.
3. **Text and Mermaid only.** `faber check` refuses images, videos, PDFs and HTML here (`specs-no-binaries`). Images of the documentation live in `docs/assets/<topic>/`, and disposable mockups in `.work/tmp/previews/`. Write an accepted visual decision into the requirements or the plan.
4. **No secrets.** Everything here enters the Git history: no tokens, passwords, private addresses or customer data.
5. **Local material stays in `.work/`,** which Git ignores: references in `.work/refs/`, disposable output in `.work/tmp/`. `faber work prepare` creates it. `.work/notes/` is personal, and no record or agent uses it.

## One word per record

| Record | Skill | Command | File |
|---|---|---|---|
| Research | [`faber-research`](../.agents/skills/faber-research/SKILL.md) | `faber research` | `research.md` |
| Requirements | [`faber-requirements`](../.agents/skills/faber-requirements/SKILL.md) | `faber requirements` | `requirements.md` |
| Plan | [`faber-plan`](../.agents/skills/faber-plan/SKILL.md) | `faber plan` | `plan.md` |
| Execution | [`faber-execution`](../.agents/skills/faber-execution/SKILL.md) | `faber execution` | `execution.md` |
| Review | [`faber-review`](../.agents/skills/faber-review/SKILL.md) | `faber review` | `review.md` |

This page defines the form of each record. The skills say how to write a good one. Three more work around the records: [`faber-docs`](../.agents/skills/faber-docs/SKILL.md) keeps the documentation and the decision records, [`faber-preview`](../.agents/skills/faber-preview/SKILL.md) shows a spec in a browser, and [`faber-challenge`](../.agents/skills/faber-challenge/SKILL.md) tests a decision that is hard to reverse.
