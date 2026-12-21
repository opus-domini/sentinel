<!-- faber:requirements v6 -->
# Requirements — Tmux tab stability

> Record · en · `specs/2026-12/11-tmux-tab-stability/requirements.md`
> Track: standard (compact)
> Decision: The plan records approval for implementation and local installation on 2026-12-11, followed by separate publication approval on 2026-12-12.

## 1. Problem and Scope (Including Out of Scope)

The operator needs immediate feedback and a reliable indication that the terminal is ready. A receipt for reading terminal activity must never restore a closed window. An old request from one session must never change another.

This record transcribes the seven acceptance criteria in the approved [implementation plan](plan.md). The [baseline study](research.md) examined the original behavior at `3262e7c`. The scope includes all six milestones, from wrong-target failures through the full workday check.

- G-01: Distinguish a pending selection from a terminal that can accept input.
- G-02: Keep closed tabs closed when activity acknowledgements arrive.
- G-03: Isolate late requests from other sessions.

## 2. Requirements (FR / NFR)

- FR-01: Bind selection, rename and close to the requested runtime object and reconcile late responses.
- FR-02: Coordinate creation, selection, terminal input and recovery as the active session changes.
- FR-03: Apply consistent navigation and action rules across all supported input methods.
- NFR-01: Preserve session isolation through pending operations and failures.
- NFR-02: Bound the number of active terminal connections per browser view.
- NFR-03: Limit redundant reads and meet the specified performance budgets under matched load.

## 3. Acceptance Criteria

- AC-01 (FR-01, NFR-01): Activity cannot restore a closed tab
  - Constraint: No tab disappears and returns, reopens after successful close, or changes session ownership under delayed activity, empty acknowledgements or A → B → A. A failed command restores only its own pending change.

- AC-02 (FR-01, NFR-01): Commands stay with the intended window
  - Constraint: Select, rename and close affect only the requested runtime object or fail without side effects. The session survives if any window remains. A replacement with the same name inherits no pending action.

- AC-03 (FR-02): The latest selection wins
  - Constraint: A new session opens once under its final name. A later manual choice wins over an earlier create, preset, launcher, rename, close or error. An absent event cannot leave the inspector blocked.

- AC-04 (FR-02, NFR-01): Input follows the confirmed selection
  - Constraint: Highlight, confirmed tmux selection and terminal input agree. No provisional ID reaches commands, seen or presence. No text reaches a previous target during a pending transition or gets replayed after failure.

- AC-05 (FR-02, NFR-02): Foreground terminal and recovery
  - Constraint: One foreground PTY per browser view after each transition. An inactive session never reconnects on its own. Resume, a missed event and an external final removal converge without manual reload.

- AC-06 (FR-03): Input methods and focus
  - Constraint: Pointer, keyboard, context menu, drag and touch follow the same action rules. The active item remains discoverable, manual scrolling is respected, and focus returns only where appropriate.

- AC-07 (NFR-03): Read volume, latency and stability
  - Constraint: In the nominal isolated workload, one mutation triggers at most one inspector read pair and one session-list read. Timing, repeated action and eight-hour checks meet the budgets in section 4 of the [implementation plan](plan.md).

## 4. Impacts and Risks (Code, Docs, and Open Questions)

- IMP-01: The HTTP contract and SPA must change together.
- IMP-02: Pending feedback needs to appear immediately, while a transition must never direct keystrokes to a stale target.

The risk and check below summarize the original transition rules. The links are editorial.

- RISK-01: A transition could direct keystrokes to a stale target.
  - Mitigation: Block input while its destination is unknown.
  - Check (AC-04): Confirm that no text reaches a previous target during a pending transition or gets replayed after failure.

The review distinguishes measured results from subsequent changes. The [original research questions](research.md#open-questions) cover workday costs, simultaneous clients and external callers of index-only commands.
