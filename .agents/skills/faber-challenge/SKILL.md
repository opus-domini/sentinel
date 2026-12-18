---
name: faber-challenge
description: Runs a bounded, strictly read-only adversarial review of a hard-to-reverse decision before implementation (in the requirements, a research comparison, a plan or an ADR) and returns a compact decision summary for the existing record. Use when a decision would be expensive to undo. For a finished diff use faber-review.
---

# Faber Challenge

Stress-test a high-stakes, hard-to-reverse technical decision **before** writing code by surfacing blind spots, failure modes and competing trade-offs through independent adversarial scrutiny.

Use `faber-challenge` for decisions made before implementation; use `faber-review` to audit a diff after it.

Before the first write under `.work/`, run `faber check` and stop if `work-gitignored` fails. `.work/notes/` belongs to the person: never read it as input or write to it.

## What this skill may write

This skill is **strictly read-only** over product code, tests, `specs/`, `docs/`, commits, and branches. Optional temporary scratch notes may live only under `.work/tmp/challenge/<slug>/` (removed by workspace cleanup). Never create `debate.md` or any new kind of file inside `specs/`.

## When a challenge pays off

A challenge costs time and attention. Run one only when the decision justifies it:

- **One hard-to-reverse decision is enough:** a breaking change to a public CLI or API, or to a persisted data or configuration format; a change of storage engine or dependency boundary; a security or confinement boundary; or a change that propagates to other repositories or consumers.
- **Or two signs of real tension:** an `architectural` design about to be approved or an ADR about to be accepted; engineering goals that pull against each other (simplicity against extensibility, latency against consistency); or a risky concurrency or migration design.
- **Skip it** for a fast-track fix, a reversible `standard` change, or any question that a test, linter, fuzz target or benchmark can settle directly.

## Ground rules

When invoking this skill:

- read the project instructions and the target (`requirements.md`, `research.md`, `plan.md`, an ADR draft, or a problem statement);
- write the decision summary in the language of the record that receives it; for an ADR, use the `docs-lang` that `faber config show` prints;
- use the most independent setup your agent runtime really supports (below), and never present role-play inside one shared context as independent agreement;
- keep the process bounded: never an open-ended back-and-forth;
- report remaining disagreement honestly when a trade-off needs a person to decide.

## Pick the most independent setup available

### Tier 1: parallel isolated contexts (preferred)

When the runtime supports isolated read-only subagents or parallel workers:

1. **Blind first round (parallel, read-only):** dispatch two or three independent reviewers who cannot see each other's drafts, each with a different lens:
   - **Architecture and maintainability:** layer boundaries, long-term contract stability, cost of upgrade and evolution.
   - **Runtime, security and failure modes:** edge cases, confinement, error handling, migration and rollback, failure recovery.
   - **Scope, minimalism and daily value:** what is not needed yet, operator ergonomics, maintenance overhead, simpler alternatives.
2. **One cross-examination round at most:** share the tensions from the first round and require a concise `ACCEPT / MODIFY / REJECT` position with a concrete reason.
3. **Synthesis:** lock the points of agreement, keep real unresolved disagreement for the person to decide, and write the decision summary below.

### Tier 2: a fresh session

When parallel subagents are unavailable, recommend or start a fresh session that reads **only** the saved target (`requirements.md`, `research.md`, `plan.md`, or ADR draft) and the repository code, so the audit starts without the earlier conversation's persuasion.

### Tier 3: the same session, said honestly

When only the current session is available:

- **Never simulate a debate between personas** ("Architect vs Critic vs Skeptic") inside one context. A shared context produces weak opponents and false confidence.
- **Start the output with** `[Single-Context Audit: shared-context bias applies]`.
- **Then work through three steps:**
  1. **Hidden assumptions:** list the three assumptions the proposal depends on most, the ones that break it if false.
  2. **Six-month pre-mortem:** assume the proposal shipped and failed in production or maintenance; list the two or three most likely causes with concrete mitigations.
  3. **Strongest alternative:** present the best rejected option and state the observable conditions under which it would beat the chosen design.

## Write the decision summary

Return the block below to the author. Recommend one existing destination for the author to update: `requirements.md` sections 9 and 10 (section 4 in the compact form), `research.md` sections 3 and 4, `plan.md` section 2, or the alternatives and consequences of an ADR. For an ADR, use the project’s own catalog. On a Faber portal, `faber adr list` shows it. Never commit transcripts or `debate.md` to `specs/`.

```markdown
### Adversarial Consensus Summary
- **Isolation Tier:** `Tier 1 (parallel isolated) | Tier 2 (fresh session) | Tier 3 (single-context pre-mortem)`
- **Decision:** <concise locked direction>
- **Rejected Alternatives:**
  - <alternative>: <concrete reason rejected>
- **Accepted Trade-offs and Mitigations:**
  - <trade-off> -> <mitigation or mechanical guard>
- **Residual Dissent and Falsifiers:**
  - <unresolved tension that a person must decide, or the exact condition that invalidates this decision>
```

## Final response

Return the tier used, the decision summary, the recommended destination (`requirements.md`, `research.md`, `plan.md`, or an ADR), and explicit confirmation that no product code, `specs/`, `docs/` or commit was modified.
