---
name: sdlc-challenge
description: Runs a bounded, strictly read-only adversarial review and consensus session on pre-implementation One-Way Door decisions (specs, research comparisons, architecture plans, or ADRs) and distills a compact Decision Block into existing artifacts. Distinct from post-implementation sdlc-review.
metadata:
  author: faber
  version: "1.2.0"
---

# SDLC Challenge

Stress-test high-stakes, hard-to-reverse technical decisions **before** writing code by surfacing blind spots, failure modes, and competing trade-offs through independent adversarial scrutiny.

Use `sdlc-challenge` for pre-implementation architectural and specification decisions; use `sdlc-review` for post-implementation diff audits.

## Strict Write Scope

This skill is **strictly read-only** over product code, tests, `specs/`, `docs/`, commits, and branches. Optional temporary scratch notes may live only under `.work/tmp/challenge/<slug>/` (gitignored and wiped by `make clean`). Never create `debate.md` or new artifact types inside `specs/`.

## Payoff Gate (Anti-Ceremony)

Invoke `sdlc-challenge` only when the decision justifies adversarial overhead:

- **Invoke when >= 1 One-Way Door applies:** public CLI/API or persisted data/config schema break, storage engine or dependency boundary change, security/confinement boundary, or a change that propagates to other repositories or consumers.
- **Or when >= 2 High-Tension signals apply:** `architectural`-track Gate #2 or ADR lock-in, competing engineering axes (simplicity vs extensibility, latency vs consistency), or high-risk concurrency/migration design.
- **Skip explicitly** on `fast`-track fixes, reversible `standard`-track changes, or any question settleable directly by running a test, linter, fuzz target, or benchmark.

## Execution Contract

When invoking this skill:

- read `AGENTS.md`, `.faber.json` (when present), `specs/README.md`, and the target artifact (`spec.md`, `research.md`, `plan.md`, ADR draft, or problem statement);
- write the final Decision Block in the target language configured in `AGENTS.md` (`Language & Conventions`) and `.faber.json` (`project.specs_lang` for `specs/`, `project.docs_lang` for ADRs; default `en`);
- apply the highest honest tier available in your current agent runtime (below) without pretending shared-context roleplay is independent multi-agent consensus;
- keep the process bounded (never open-ended back-and-forth);
- surface residual dissent honestly when trade-offs require a human tie-break;
- never edit product code, `specs/`, `docs/`, commits, or branches during this invocation.

## Runtime-Adaptive 3-Tier Isolation Ladder

Select the highest tier your current runtime genuinely supports:

### Tier 1: Parallel Isolated Contexts (Preferred)

When the runtime supports isolated read-only subagents or parallel workers:

1. **Blind Phase 1 (parallel, read-only):** dispatch 2 to 3 independent reviewers who cannot see each other's drafts, each assigned an orthogonal lens:
   - **Lens A (Architecture and Maintainability):** layer boundaries, long-term contract stability, upgrade/evolution cost.
   - **Lens B (Runtime, Security, and Failure Modes):** edge cases, confinement, error handling, migration/rollback, failure recovery.
   - **Lens C (Scope, Minimalism, and Daily Value):** YAGNI, operator ergonomics, token/maintenance overhead, simpler alternatives.
2. **Bounded Phase 2 (at most 1 cross-examination round):** share Phase 1 tensions and require concise `ACCEPT / MODIFY / REJECT` positions with concrete rationale.
3. **Final Synthesis:** lock points of agreement, preserve genuine unresolved dissent for human decision, and emit the compact Decision Block below.

### Tier 2: Fresh Clean Session (Single-Agent Multi-Session)

When parallel subagents are unavailable, recommend or start a fresh clean session that reads **only** the saved target artifact (`spec.md`, `research.md`, `plan.md`, or ADR draft) and repository code, auditing from a cold context with zero prior persuasion bias.

### Tier 3: Same-Session Honest Audit (Fallback)

When only a single active session is available:

- **Explicitly forbidden:** simulating a multi-persona debate ("Architect vs Critic vs Skeptic") inside one shared context window. Shared context produces sycophantic strawmen and false confidence.
- **Required header:** stamp the output with `[Single-Context Audit: shared-context bias applies]`.
- **Required protocol (Pre-Mortem and Falsification):**
  1. **Hidden assumptions:** list the top 3 load-bearing assumptions that break the proposal if false.
  2. **6-month pre-mortem:** assume the proposal shipped and failed in production or maintenance; list the 2 to 3 most likely failure causes with concrete mitigations.
  3. **Steelman alternative:** present the strongest rejected option and state exact falsifiers (observable conditions under which it would beat the chosen design).

## Distillation Contract (Decision Block)

Persist outcomes **only** by distilling the block below into the existing canonical slots (`spec.md` Sections 9-10, `research.md` Sections 5 and 7, `plan.md` Section 2, or ADR Sections 3-4). Locate the ADR directory via the `<!-- adr -->` link in `docs/_sidebar.md`. Never commit transcripts or `debate.md` to `specs/`.

```markdown
### Adversarial Consensus Summary
- **Isolation Tier:** `Tier 1 (parallel isolated) | Tier 2 (fresh session) | Tier 3 (single-context pre-mortem)`
- **Decision:** <concise locked direction>
- **Rejected Alternatives:**
  - <alternative>: <concrete reason rejected>
- **Accepted Trade-offs and Mitigations:**
  - <trade-off> -> <mitigation or mechanical guard>
- **Residual Dissent and Falsifiers:**
  - <unresolved tension requiring human tie-break, or exact condition that invalidates this decision>
```

## Final Response

Return the Isolation Tier used, the compact Decision Block, the recommended canonical destination (`spec.md`, `research.md`, `plan.md`, or an ADR), and explicit confirmation that no product code, `specs/`, `docs/`, or commits were modified.
