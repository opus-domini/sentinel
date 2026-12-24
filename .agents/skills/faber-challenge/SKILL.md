---
name: faber-challenge
description: Runs a bounded, strictly read-only adversarial review of a hard-to-reverse decision before implementation (in the requirements, a research comparison, a plan or an ADR) and returns a compact decision summary for the existing record. Use when a decision would be expensive to undo. For a finished diff use faber-review.
---

# Faber Challenge

Challenge consequential decisions before implementation. Use `faber-review` to audit a finished diff.

Keep the challenge strictly read-only. Work in memory. Leave code, tests, specs, documentation, workspace, commits and branches untouched. Never write a transcript or a new record, and never make the author's edit.

## When a challenge pays off

A challenge costs time and attention. Run one only when the decision justifies it:

- **One hard-to-reverse decision is enough:** a breaking change to a public CLI or API, or to a persisted data or configuration format; a change of storage engine or dependency boundary; a security or confinement boundary; or a change that propagates to other repositories or consumers.
- **Or two signs of real tension:** an `architectural` design about to be approved or an ADR about to be accepted; engineering goals that pull against each other (simplicity against extensibility, latency against consistency); or a risky concurrency or migration design.
- **Skip it** for a fast-track fix, a reversible `standard` change, or any question that a test, linter, fuzz target or benchmark can settle directly.

Use the adopted project directory for `<root>` and the resolved dated spec ID for `<id>`. Substitute each placeholder as one argument.

## Ground rules

When invoking this skill:

- read the project instructions and the target (`requirements.md`, `research.md`, `plan.md`, an ADR draft, or a problem statement);
- write the decision summary in the language of the record that receives it; for an ADR, use the `docs-lang` that `faber -C "<root>" config show` prints;
- use the most independent setup your agent runtime really supports (below), and never present role-play inside one shared context as independent agreement;
- keep the process bounded: never an open-ended back-and-forth;
- report remaining disagreement honestly when a trade-off needs a person to decide.

For a spec, inspect `faber -C "<root>" status <id>`. Read the target with `faber -C "<root>" requirements show <id>`, `faber -C "<root>" research show <id>` or `faber -C "<root>" plan show <id>`. Find an ADR with `faber -C "<root>" adr list --json` and read it with `faber -C "<root>" adr show <adr>`. Separate reviewer recommendations from the owner's decision.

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

## Return the decision summary

In the language of the record that receives it, summarize the isolation tier, the recommended direction, its evidence, the alternatives that lost and why, the accepted trade-offs, the mitigations and what the reviewers still disagree about. Name what would falsify the recommendation. Label the owner's own decisions separately.

Return the summary in the conversation. Name the record and the place where its author can use it: a risk or a decision in the requirements, a recommendation in the research, a decision or an open risk in the plan, the alternatives or consequences of an ADR. Only that author decides what to include and writes it.

## Final response

Return the actual tier, the decision summary, the remaining disagreements and where the summary belongs. Confirm that no file or commit changed.
