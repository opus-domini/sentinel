<!-- faber:plan v8 en -->

# Plan — Tmux tab stability

- **Requirements** [requirements.md](requirements.md)
- **Status** unrecorded

The plan starts from the [adversarial research and baseline](research.md) at `3262e7c`. Its target is the branch `fix/tmux-tab-stability`, cut from `main`.

Approved for implementation and local installation on 2026-12-11. Publication was approved separately on 2026-12-12.

## 1. Summary and Goal

The operator should see immediate feedback, know when the terminal is ready and trust that a keystroke or close action reaches the intended target. A receipt for reading terminal activity must never make a closed window reappear. An old request from session A must never change session B.

The first delivery covers the reproduced failures in M01–M03, including both wrong-target cases. M04–M06 reduce redundant work, handle interrupted sessions, refine controls and verify a full workday. All six milestones belong to the requested outcome.

| ID | Acceptance criterion |
| --- | --- |
| AC-01 | No tab disappears and returns, reopens after successful close, or changes session ownership under delayed activity, empty acknowledgements or A → B → A. A failed command restores only its own pending change. |
| AC-02 | Select, rename and close affect only the requested runtime object or fail without side effects. The session survives if any window remains. A replacement with the same name inherits no pending action. |
| AC-03 | A new session opens once under its final name. A later manual choice wins over an earlier create, preset, launcher, rename, close or error. An absent event cannot leave the inspector blocked. |
| AC-04 | Highlight, confirmed tmux selection and terminal input agree. No provisional ID reaches commands, seen or presence. No text reaches a previous target during a pending transition or gets replayed after failure. |
| AC-05 | One foreground PTY per browser view after each transition. An inactive session never reconnects on its own. Resume, a missed event and an external final removal converge without manual reload. |
| AC-06 | Pointer, keyboard, context menu, drag and touch follow the same action rules. The active item remains discoverable, manual scrolling is respected, and focus returns only where appropriate. |
| AC-07 | In the nominal isolated workload, one mutation triggers at most one inspector read pair and one session-list read. Timing, repeated action and eight-hour checks meet the budgets in section 3. |

## 2. Decisions and Parts

### Adversarial Consensus Summary

#### DEC-01

**Coordinate selection, attachment and input on confirmed runtime identity**

- **Origin** historical
- **Decided by** unrecorded
- **Date** unrecorded

**Isolation Tier** — Tier 1. Independent reviews of UI state, runtime failure modes and operator experience, followed by one cross-examination round.

**Decision** — Retain the route, hooks, TanStack Query and shared events channel. Establish one path for committing confirmed structure and deriving the visible pending state. Act on validated runtime identity. Coordinate selection, attachment and input.

**Rejected Alternatives** — Shorter collection intervals, arbitrary sleeps, permanent sockets per tab, wholesale state-library replacement and a new aggregate endpoint up front. The controlled test eliminated reversals without changing the collector.

**Accepted Trade-offs and Mitigations** — Replace the index-only HTTP contract and update the SPA together. Show pending feedback immediately. Block only dependent actions and input while their destination is unknown. Use bounded reconciliation for lost events and ambiguous outcomes.

**Residual Dissent and Falsifiers** — No unresolved direction. If a valid-looking read pair can still mix generations, or repeated reads exceed the budget, replace the inspector read path with one coherent tmux observation. If two clients disagree on the input destination, client-specific confirmation is required before release.

### Ownership and transitions

| Source | Permitted effect | Guard |
| --- | --- | --- |
| Operator intent | Show a pending item or highlight immediately. Keep the last confirmed snapshot intact. | Capture owner, activation generation, intent sequence and operation ID. A pending item has no actionable runtime target. |
| Command response or correlated event | Resolve known identities, retire that operation once and schedule one live reconciliation. | A completion may update its own cache. Only the current intent may move focus. An HTTP timeout leaves an unknown outcome until checked. Never retry a destructive command automatically. |
| Live sessions, windows and panes | Commit membership, titles, positions, counts and active flags as one validated result per scope. | Require the current owner and request generation. A degraded read cannot confirm absence or release input. |
| Seen acknowledgement, activity patch or delta | Update matched activity, unread and preview fields. A genuine structural difference in activity triggers a grouped read. | A seen receipt alone never changes structure or schedules a structural read. Activity revisions do not order live commands. Never join different accounts or windows by index alone. |
| PTY socket | Render output and accept input for its own session. | Match the current socket generation, attached status and confirmed selection. Closing an old socket cannot reset the next one. |

Keep pure transformations in `web/src/lib/`, network access under `web/src/api/` and coordination in the existing hooks and route. Preserve the directional imports in `web/.oxlintrc.json`. Use `internal/tmux` for typed tmux operations, `internal/api` for validation and transport, `internal/watchtower` for activity and `internal/store` for SQLite. Preserve `.golangci.yml` depguard boundaries, bounded contexts, existing account authorization and JSON error helpers. No new persistent store, migration, feature switch or second implementation.

## 3. Strategy and Order

These rules cover every milestone.

- Begin only after plan approval. Use the proposed branch, keep concurrent work separate and review the diff after each milestone. Run `make ci-fast` after the last edit of each milestone and retain its log under `.work/tmp/logs/ci-fast.log`. Include `make test-coverage` for backend work, already part of this gate.
- Keep one validated Conventional Commit per milestone **only when the user explicitly requests commits**. Otherwise leave reviewed changes uncommitted and record the commit step as pending. No staging of unrelated files, push, PR, installation or service restart is implied.
- Run named Go tests through `scripts/go-test-nonempty.sh`. Check the expected Vitest files and positive test counts because the npm scripts allow empty runs. New tests and the browser script named below are future deliverables. Each milestone must build and pass on its own.
- Use private tmux sockets, fresh data and config paths, a loopback daemon and named `agent-browser` sessions. Verify the server's socket and exact synthetic session list before any mutation or cleanup. Exercise two browser clients only against these fixtures. Never record real terminal output, tokens or keystrokes.

### Proposed performance budgets

These are engineering targets for review, separate from measured baseline results. Measure each class independently on the same machine, production build, default tick, 1440 × 900 desktop, no network shaping, a warm browser and at least 100 samples per class after warm-up. Use a small fixture with four sessions, up to three windows per session and up to two panes per window. Report p50, p95, maximum, reversals and request counts. Time the last relevant change from the click, using the following two collection intervals solely to verify stability. Keep timing out of deterministic unit assertions.

| Measure | Proposed pass condition |
| --- | --- |
| Click to first visible feedback | Schedule feedback for the next frame and reach p95 ≤ 50 ms. A pending item is valid feedback. |
| Click to stable real window or pane and correct selection | p95 ≤ 150 ms for create, split, select and non-final close. Require real IDs and tmux agreement with no regression over two subsequent collection intervals. |
| Session attach | p95 ≤ 250 ms for a warm switch and ≤ 500 ms for blank creation through attached status and correct controls. Separately measure first rendered fixture output with a deterministic shell marker. |
| Read volume | At most one POST plus one windows GET and one panes GET for a selection. Add at most one sessions GET for a structural change. Count over two ticks. A genuinely newer change or failed read must explain any extra pass. |
| Recovery | After the service is available, reconcile on reconnect or resume within 2 s on loopback. An external structural change with Watchtower enabled converges within two completed collections plus one live read. |
| Long run | No wrong destinations, revived closes, stuck operations, orphan sockets, detached terminal hosts or unbounded pending maps. At matched load the last hour's p95 stays within 20% of the first hour and meets the small-fixture budgets when replayed. |

Stress cases are measured separately with a larger fixture, sustained output, two clients, delayed or reordered replies, hidden tabs, offline periods and a restarted tmux server. Deliberately injected latency does not count against local timing targets. Correctness requirements still apply.

### Milestone objectives and proposed commits

**M01.** Eliminate the measured reversals without waiting for Watchtower. Keep the next session usable while earlier work finishes.

Proposed commit — `fix(tmux): keep activity receipts and stale completions out of tab state`

**M02.** A reorder, reused index or concurrent creation must never redirect an action or hide a surviving session.

Proposed commit — `fix(tmux)!: target live windows by ID and verify session survival`

`BREAKING CHANGE: Window selection, rename and close require tmuxWindowId instead of index and the observed session identity.`

**M03.** Make the latest user choice win and distinguish immediate feedback from permission to type.

Proposed commit — `fix(tmux): confirm the selected terminal target before accepting input`

**M04.** Avoid repeated work after one click while following legitimate activity from other clients.

Proposed commit — `fix(tmux): coalesce live reads and reconcile missed updates`

**M05.** Keep the chosen tab visible and the keyboard useful across the sidebar, collapsed desktop and touch layouts.

Proposed commit — `fix(web): align tmux tab focus, locking and overflow behavior`

**M06.** Make the observed failures repeatable in a small regression suite and put a measured bound on long-running cost.

Proposed commit — `test(tmux): verify tab stability and long-running terminal behavior`

### Documentation and ADRs

Update `docs/features/tmux-workspace.md` for pending, confirmed, detached, ended and degraded states. Update `docs/reference/http-api.md` and `docs/reference/websockets-events.md` with exact command targets, validity of projections, acknowledgement semantics and recovery. Adjust `docs/guide/architecture.md` for data ownership and input readiness. Keep living docs independent of this plan.

Record one ADR under `docs/adr/` during M02 for the public contract change, runtime identity scope and source of truth. Use the next free number at implementation time and link it in `docs/_sidebar.md`. The current tree has no ADR directory. No other ADR is proposed.

## 4. Milestones

### M01: Prevent stale activity and late completions from replacing tabs

#### M01 Tasks

- M01.TASK01: Add controlled HTTP and event ordering tests for the inspector, event and seen hooks

  Add controlled HTTP and event ordering tests to `useInspector.test.ts`, `useTmuxEventsSocket.test.ts` and `useSeenTracking.test.ts`. Reproduce the empty acknowledgement after creation, stale list after split and middle close. Render B fully before resolving A.

- M01.TASK02: Commit one windows-and-panes value per owner and derive optimistic changes separately

  In `useInspector.ts`, `tmuxInspectorProjection.ts` and `tmuxQueryCache.ts`, commit one windows-and-panes value per owner. Cache confirmed data only. Derive optimistic changes separately. Guard success, error, loading, abort and cleanup by session and generation, including rename, launcher, rollback and timeout callbacks. Retiring A must never cancel B's read or clear B's controls.

- M01.TASK03: Restrict WS and HTTP seen, activity and delta patches to matching metadata

  Preserve acknowledgement settlement and unread updates. Keep counts, membership and active targets out of that merge. Compare external structural hints with confirmed state and invalidate once on divergence. Ignore duplicate activity and avoid a GET loop from stale receipts.

- M01.TASK04: Stop publishing provisional focus through `usePresence.ts` and `useSeenTracking.ts`

  Preserve pending rows until the corresponding operation resolves. Remove the inferred growth calculation based on the incoming snapshot. Keep explicit detach distinct from terminating tmux.

#### M01 Validations

- M01.VAL01 (AC-01): Run the inspector, event, seen and presence tests with the projection delayed by one second

  Run `npm --prefix web run test:unit -- useInspector.test useTmuxEventsSocket.test useSeenTracking.test usePresence.test tmuxInspectorOptimistic.test tmuxQueryCache.test`. Delay the projection by one second. Assert every intermediate state, including the cache after switching back.

- M01.VAL02 (AC-01): Replay the research baseline with unmodified messages and find no lost or foreign item

  Replay “Measured baseline” and “Why the tab returns” in [research](research.md) with unmodified messages. Require zero disappearing real panes, revived windows or foreign controls. Include late success, rejection, abort and a delayed A callback after returning to A.

#### M01 Closure criteria

- M01.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M01.CLOSE02: Update optimistic behavior in `docs/features/tmux-workspace.md`. No ADR change

  Apply the commit rule in section 3.

### M02: Address the intended window and verify session survival

#### M02 Tasks

- M02.TASK01: Return the runtime session identity and parent window ID in the live tmux listings

  In `internal/tmux/{tmux,helpers,service}.go`, include runtime session identity and parent window ID in the relevant live listings. Return the session identity and `tmuxWindowId` where applicable in the existing session, windows and panes responses through `internal/api` and `web/src/types.ts`. Bind the session identity to the account, tmux server lifetime and runtime session ID. Keep lease identifiers private. Distinguish live and degraded results per account. In `handler_tmux_projection.go` prefer successful live membership, counts and attachment state, including an empty list. Overlay matched metadata only. Preserve unavailable accounts, Now freshness, lifecycle isolation and managed presentation.

- M02.TASK02: Replace `index` with required `tmuxWindowId` on select, rename and kill window

  Replace `index` with required `tmuxWindowId` on `POST /api/tmux/sessions/{session}/select-window`, `rename-window` and `kill-window`. Keep the rename value. Include the observed session identity as a precondition for each targeted mutation. Validate canonical IDs, account, session identity and membership. Execute against the session-scoped runtime ID. A malformed or absent ID returns 400, stale membership returns 409. No index-based alternative. Apply identity checks to metadata cleanup, reorder restoration and live target resolution in pinned and new-window flows.

- M02.TASK03: Change the SPA callers, controls, mocks and contracts together to use window IDs

  Change the three SPA callers, rename dialog target, component callbacks, context menus, shortcuts, mocks and contracts together. Use IDs as committed keys and positions only for display and traversal. Preserve pane membership checks. Keep qualified storage keys out of raw tmux commands and reject ambiguous account matches. Invalidate cached targets on server restart or session replacement.

- M02.TASK04: Keep the close success response at 204

  Reconcile `GET /api/tmux/sessions` against the captured runtime identity on window and pane closure. Only confirmed absence retires that session's tab, terminal and cache. When the last item might be closing, show a pending state and suppress duplicates. If membership is uncertain, retain the view with a retryable indication. Never hide a live session indefinitely by name.

- M02.TASK05: Extend the Go parser and handler tests, including malformed, empty and cross-session inputs

  Add fuzz coverage for changed ID parsers. Check the shared API interfaces, `internal/server/pinned.go`, `handler_tmux_order.go` and all Go callers. Remove index-only helpers and obsolete tests in the same change.

#### M02 Validations

- M02.VAL01 (AC-02): Swap two windows around a request and require the intended ID or a typed conflict

  Add and run `scripts/go-test-nonempty.sh TestWindowTargetSurvivesReorder -run '^TestWindowTargetSurvivesReorder$' ./internal/api`. Swap two windows between click and request, and between validation and execution. Require the intended ID or a typed conflict. Include two accounts with the same numeric ID, identifier reuse and missing targets.

- M02.VAL02 (AC-02): Check live session membership after wrong window counts, failed kills and recreation

  Add and run `scripts/go-test-nonempty.sh TestLiveSessionMembership -run '^TestLiveSessionMembership$' ./internal/api` and `npm --prefix web run test:unit -- useInspector.test useSessionCRUD.test tmuxCloseTransition.test`. Cover one more or one fewer window than predicted, final pane, failed kill, unavailable account and same-name recreation. Verify independent live tmux state after the browser race.

- M02.VAL03 (AC-02): Run the contract, fuzz and session lifecycle tests

  Run `make test-contract`, `make fuzz` and `scripts/go-test-nonempty.sh TestSessionLifecycleProjectionRequiresLiveStableIdentity -run '^TestSessionLifecycleProjectionRequiresLiveStableIdentity$' ./internal/api`. Preserve Now, preset restoration and lease privacy.

#### M02 Closure criteria

- M02.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M02.CLOSE02: Update HTTP reference, architecture and the ADR in section 3

  Record the breaking change for external callers. Apply the commit rule in section 3.

### M03: Keep session creation, selection and keyboard input together

#### M03 Tasks

- M03.TASK01: Reconcile session creation exactly once by operation ID and final name

  In `useSessionCRUD.ts`, `tabsReducer.ts` and `routes/tmux.tsx`, reconcile creation by operation ID and final name exactly once. Start inspector reads and attach on confirmed existence even if an event is missing. Do not attach to the seed name while creating. Handle event-before-HTTP, suffixes, already-open presets, launchers, timeout, rename, cancellation and later navigation. Leave no pending name, double activation or delayed focus steal.

- M03.TASK02: Serialize selections per session and keep only the latest queued selection

  In `useInspectorMutations.ts` and `useInspector.ts`, serialize selections per session and retain only the latest queued selection. Never merge distinct destructive actions or reorder them across a selection. Bind create and split to correlated identities and reconcile from live reads if an event is lost. Disable dependent operations on placeholders in both hooks and controls. Keep per-window active panes and confirm the pane within its window.

- M03.TASK03: When an inactive item closes, retain selection

  When the active window or pane closes, remove or mark it pending immediately, then use tmux's actual successor. Never advertise a guessed neighbor as ready. Preserve the reducer's session-tab order policy for a local detach. Close and rename events cannot reopen an explicitly closed tab.

- M03.TASK04: Block all terminal input from intent until the matching target is confirmed

  Gate all desktop, paste, composition and mobile input in `useTerminalTmux.ts` and `terminalRuntime.ts` from intent until the matching target is confirmed. Show a visible pending state. Prevent delivery and replay while unresolved and visibly signal attempted input. Do not interfere with navigation, copying or scrolling. Set connected and reset backoff on matching `status.attached`. Bound the wait for status. After subsequent window or pane changes require selection confirmation on the existing PTY.

- M03.TASK05: Cancel handshake, retry and write callbacks on deactivation even when the socket is already absent

  Keep the existing active-client isolation flags. Compare the actual recipients of inert markers from two clients. If they disagree, implement and verify client-specific selection before accepting this milestone.

#### M03 Validations

- M03.VAL01 (AC-03): Check session creation with a lost event and with an event before the response

  Run `npm --prefix web run test:unit -- useSessionCRUD.test tabsReducer.test useInspector.test`. Simulate a lost event past four seconds and an event before a suffixed response. Confirm one activation, prompt inspection, clean maps and the latest manual intent.

- M03.VAL02 (AC-04): Hold and reject selections and require zero sends to old or provisional targets

  Run `npm --prefix web run test:unit -- useTerminalTmux.test useInspector.test usePresence.test useSeenTracking.test`. Hold a selection before sending, then reject it. Exercise two rapid selections, double splits, close while creating, two windows with multiple active pane flags and a late error. Require zero sends to old or provisional targets.

- M03.VAL03 (AC-04, AC-05): Check concurrent clients and repeat the two-client marker test around a selection

  Run `scripts/go-test-nonempty.sh TestAttachWSAllowsConcurrentClientsForSameSession -run '^TestAttachWSAllowsConcurrentClientsForSameSession$' ./internal/ui`. Additionally reproduce the two-client browser marker test in disposable panes before and after selection. Check socket-open followed by PTY failure, switch during backoff and repeated warm switching. No off-screen reconnect or replay.

#### M03 Closure criteria

- M03.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M03.CLOSE02: Update workspace and PTY reference for readiness, input, focus and detach

  Revisit the ADR only if client-specific confirmation changes the contract. Apply the commit rule in section 3.

### M04: Collapse redundant reads and recover missed changes

#### M04 Tasks

- M04.TASK01: Route command results, events and refreshes through one owner by operation ID

  Route HTTP completion, correlated events, external invalidation and explicit refresh through one owner in `useInspector.ts` and `useTmuxEventsSocket.ts`. Reuse the operation ID on both event types for a local mutation. Extend the current operation ID plumbing for selection and closure in `handler_tmux_windows_panes.go`. Coalesce session-list reads separately. Never count a pre-command read as post-command confirmation. Allow one trailing read for changes that arrived during the previous one.

- M04.TASK02: Read windows and panes concurrently and commit them together after validation

  Read `GET /api/tmux/sessions/{session}/windows` and `GET /api/tmux/sessions/{session}/panes` concurrently. Commit together after validating session generation, live source, parent runtime IDs, unique membership, counts, one active window and one active pane per populated window. Reject partial results. Retry an incoherent pair once, then retain the last confirmed view with a recovery action. No infinite invalidation loops.

- M04.TASK03: Track the last applied activity revision separately from received event IDs

  On any event gap, reconnect, resume or overflow, reconcile live sessions and the active inspector. Start delta recovery from the last applied cursor. Coalesce concurrent triggers and retain outstanding work across the existing throttle. Reject stale results, detect truncated history and server revision resets. Do not rely on journal length alone for completeness.

- M04.TASK04: Publish an invalidation when a confirmed session disappears, including the final one

  Make `internal/watchtower` publish an invalidation when a confirmed session disappears, including the final one. Detect changed identities and external pane selection even when output is unchanged. Isolate partial account failures. Exercise a dropped final message in `internal/events`. If the client would remain stale, signal loss or end the slow subscription so the existing reconnect path reconciles. Preserve nonblocking Hub publication.

- M04.TASK05: Reconcile when Watchtower is disabled via command completion, explicit resync and resume

  Keep the disconnected-only polling behavior. Avoid periodic reads on a healthy, unchanged connection. Verify the shared event stream still serves the other routes.

#### M04 Validations

- M04.VAL01 (AC-01, AC-07): Deliver a response and its two echoes in both orders, and allow no mixed commit

  Run `npm --prefix web run test:unit -- useInspector.test useTmuxEventsSocket.test useSharedOpsEventsSocket.test`. Deliver a command response and its two echoes in both orders. Count actual HTTP calls. Swap two equal-size windows between the paired reads and verify no mixed commit.

- M04.VAL02 (AC-05): Verify that Watchtower invalidates removed sessions, down to the last one

  Add and run `scripts/go-test-nonempty.sh TestCollectInvalidatesRemovedSessions -run '^TestCollectInvalidatesRemovedSessions$' ./internal/watchtower`. Verify 2 → 1 → 0, unchanged surviving sessions, partial failure, external pane change and identical window names after reorder.

- M04.VAL03 (AC-05): Verify recovery after dropped and late events, a long gap and a daemon restart

  Add and run `scripts/go-test-nonempty.sh TestSlowSubscriberRecovery -run '^TestSlowSubscriberRecovery$' ./internal/events`. In the web tests deliver revisions 10 → 12 → 13, finish delta 12 late, drop a last event, resume after more than 300 journal rows and restart the daemon. Assert restored controls and unread state, including when a non-tmux event exposes the gap.

#### M04 Closure criteria

- M04.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M04.CLOSE02: Update event and HTTP references for operation correlation, removal and recovery

  Keep the M02 ADR current. Apply the commit rule in section 3.

### M05: Make the three tab strips predictable

#### M05 Tasks

- M05.TASK01: Share the existing window lock between the strip, context menu, drag and shortcuts

  In `TmuxTerminalPanel.tsx` share the existing window lock between strip, context menu, drag and shortcuts. Cover creation including launchers, close and reorder. Allow navigation. Suppress repeated destructive keydown. Keep local detach separate from the explicit kill action.

- M05.TASK02: Separate activation, close and drag events in the session, window and pane strips

  In `SessionTabs.tsx`, `WindowStrip.tsx` and `PaneStrip.tsx`, separate activation, close and drag events. Enter or Space on close runs exactly one close. Make active and pending state accessible and disambiguate equal titles. Show pending feedback on the visible control even while the creation dialog is still open. Avoid a full-strip skeleton when valid content exists.

- M05.TASK03: Reveal the active item with the minimum horizontal movement

  On genuine selection, creation, reorder or layout change. Preserve manual scrolling on background updates. Bind touch handling to the real scroll container across loading transitions. Preserve drag boundaries and browser zoom gestures.

- M05.TASK04: Restore desktop terminal focus consistently after successful window and pane actions

  Including split and close. Respect newer user focus, dialogs, text selection and editable controls. Never summon the mobile keyboard without an explicit keyboard or terminal gesture.

#### M05 Validations

- M05.VAL01 (AC-06): Run the strip, panel and sidebar unit tests, including locks, held keys and touch

  Run `npm --prefix web run test:unit -- SessionTabs.test WindowStrip.test PaneStrip.test TmuxTerminalPanel.test SessionSidebar.test`. Include locked shortcuts, held keys, nested close buttons, drag by keyboard and touch starting from an empty inspector.

- M05.VAL02 (AC-03, AC-06): Check the panel flows with the real strips and verify overflow in a real browser

  Add `web/src/components/TmuxTerminalPanel.e2e.test.tsx` with the real strips and run `npm --prefix web run test:e2e -- TmuxTerminalPanel.e2e`. Check detach, focus, deep link, rename, last tab, launcher failure and user navigation during a pending operation. Verify overflow in a real browser at 1440 × 900 and 390 × 844 with 15 long labels, both sidebar states, wheel, touch and manual scroll.

#### M05 Closure criteria

- M05.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M05.CLOSE02: Update `docs/features/tmux-workspace.md` and relevant keyboard help. No ADR change

  Apply the commit rule in section 3.

### M06: Prove responsiveness over a workday

#### M06 Tasks

- M06.TASK01: Add `scripts/tmux-tab-smoke.sh` to exercise the tab scenarios in isolation

  Add `scripts/tmux-tab-smoke.sh` using the isolation checks in `scripts/frontend-terminal-smoke.sh` and named browser sessions. Exercise the baseline, delayed replies, competing reorder, true input recipients, lifecycle transitions and external removal. Sample each intermediate state. Never filter the messages under test. Check tmux independently by ID. Record aggregate results under `.work/tmp/`.

- M06.TASK02: Measure each stage from first feedback to final stability, with requests and resources

  Reuse `__SENTINEL_TMUX_METRICS` and `__SENTINEL_TERMINAL_METRICS` alongside browser timings and process measurements. Separate first feedback, mutation, accepted identity, attachment, rendered marker and final stability. Count HTTP calls, cancelled reads, terminals, sockets, pending operations, callback cleanup, write backlog, memory and collector duration.

- M06.TASK03: Run a real eight-hour synthetic workload

  Cycling through 12 open sessions, up to 8 windows in a busy session and up to 4 panes in a busy window. Alternate output and idle periods, open and close tabs, hide and restore the page, disconnect, reconnect and change tmux externally. Once per hour return to the same small fixture. Compare equal-load memory, resource counts and responsiveness. Investigate any sustained growth or budget miss and rerun the affected checks.

- M06.TASK04: Optimize only measured bottlenecks

  Inspect repeated `list-panes -a` per session, pre-attach commands, retained terminal instances and redundant renders if their costs are significant. Maintain account isolation, inactive scrollback and recovery. Leave unrelated tuning out of this change.

#### M06 Validations

- M06.VAL01 (AC-01, AC-02, AC-03, AC-04, AC-06, AC-07): Run 100 samples and both terminal smoke tests, and compare them with the budgets

  Run the new `./scripts/tmux-tab-smoke.sh --samples 100`, `make smoke-frontend-terminal` and `make smoke-frontend-terminal-soak`. Compare section 3 budgets and the exact research scenarios against the unmodified baseline. Check actual destinations in two isolated clients.

- M06.VAL02 (AC-05, AC-07): Run the new `./scripts/tmux-tab-smoke.sh --duration 8h`

  Record per-hour results, idle recovery, post-close live objects and final cleanup. Require the steady-state socket and terminal counts to return to the surviving views and pending operations to drain. A short smoke or simulated clock cannot close this check.

#### M06 Closure criteria

- M06.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast`

  After the last edit.

- M06.CLOSE02: Document repeatable validation in `docs/` and leave raw logs out of Git

  No ADR change unless a decision in section 2 is revisited. Apply the commit rule in section 3.

## 5. Final Validation

### Local

- FINAL01: Verify all seven acceptance criteria against the final implementation

  Include measured distributions and any remaining exceptions in `execution.md`.

- FINAL02: Run `make ci-full` on the integrated state and record its outcome

  Separately from browser checks and the eight-hour run.

- FINAL03: Pass `faber check .`, `make docs-check` and `git diff --check`

  Verify only intended paths, text-only specs, no secrets, no temporary files or captured terminal content.

- FINAL04: Confirm isolated clients, tmux servers, daemons and scratch data have been cleaned up

  Verify the user's active service was never targeted.

- FINAL05: Verify the implementation branch and one local commit per milestone if authorized

  Keep any unauthorized Git steps pending. Record publication, installation and observation separately if later requested.
