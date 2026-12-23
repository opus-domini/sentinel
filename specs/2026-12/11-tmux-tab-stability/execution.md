<!-- faber:execution v7 en -->
# Execution — tmux tab stability

- **Plan** [plan.md](plan.md)
- **Requirements** [requirements.md](requirements.md)

<!-- faber:baseline
     plan.md sha256:664ae6afa90b6358c6d13d0839f1c895f3d7239288bcf4224c29785862093492
     requirements.md sha256:ea79c565e891312ffee267d3a5e2b7bae87ef32f2fa4d151195ee6f801987ccc -->

## M01: Prevent stale activity and late completions from replacing tabs

### Tasks

- [x] [M01.TASK01](plan.md#m01-tasks) Add controlled HTTP and event ordering tests to `useInspector.test.ts`, `useTmuxEventsSocket.test.ts` and `useSeenTracking.test.ts`. Reproduce the empty acknowledgement after creation, stale list after split and middle close. Render B fully before resolving A.
- [x] [M01.TASK02](plan.md#m01-tasks) In `useInspector.ts`, `tmuxInspectorProjection.ts` and `tmuxQueryCache.ts`, commit one windows-and-panes value per owner. Cache confirmed data only. Derive optimistic changes separately. Guard success, error, loading, abort and cleanup by session and generation, including rename, launcher, rollback and timeout callbacks. Retiring A must never cancel B's read or clear B's controls.
- [x] [M01.TASK03](plan.md#m01-tasks) Restrict WS and HTTP seen, activity and delta patches to matching metadata. Preserve acknowledgement settlement and unread updates. Keep counts, membership and active targets out of that merge. Compare external structural hints with confirmed state and invalidate once on divergence. Ignore duplicate activity and avoid a GET loop from stale receipts.
- [x] [M01.TASK04](plan.md#m01-tasks) Stop publishing provisional focus through `usePresence.ts` and `useSeenTracking.ts`. Preserve pending rows until the corresponding operation resolves. Remove the inferred growth calculation based on the incoming snapshot. Keep explicit detach distinct from terminating tmux.

### Validations

- [x] [M01.VAL01](plan.md#m01-validations) Run `npm --prefix web run test:unit -- useInspector.test useTmuxEventsSocket.test useSeenTracking.test usePresence.test tmuxInspectorOptimistic.test tmuxQueryCache.test`. Delay the projection by one second. Assert every intermediate state, including the cache after switching back. (AC-01)
- [x] [M01.VAL02](plan.md#m01-validations) Replay “Measured baseline” and “Why the tab returns” in [research](research.md) with unmodified messages. Require zero disappearing real panes, revived windows or foreign controls. Include late success, rejection, abort and a delayed A callback after returning to A. (AC-01)

### Closure criteria

- [x] [M01.CLOSE01](plan.md#m01-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M01.CLOSE02](plan.md#m01-closure-criteria) Update optimistic behavior in `docs/features/tmux-workspace.md`. No ADR change. Apply the commit rule in section 4.

### Evidence

#### EV-001

**Archived** `M01.TASK01`, `M01.TASK02`, `M01.TASK03`, `M01.TASK04`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original M01 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

#### EV-002

**Completed** `M01.VAL01`, `M01.VAL02`, `M01.CLOSE01`

_2026-12-11 · local · fix/tmux-tab-stability working tree at base 3262e7c_

129 focused tests and 812 web tests passed. `make ci-fast` and `git diff --check` passed. An isolated production build completed three unfiltered sequences with six creations, three splits, three pane closes and six window closes including three active middle closes. A DOM observer found no count reversals. The full timing matrix follows in M06.

#### EV-003

**Archived** `M01.CLOSE02`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M01.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

## M02: Address the intended window and verify session survival

### Tasks

- [x] [M02.TASK01](plan.md#m02-tasks) In `internal/tmux/{tmux,helpers,service}.go`, include runtime session identity and parent window ID in the relevant live listings. Return the session identity and `tmuxWindowId` where applicable in the existing session, windows and panes responses through `internal/api` and `web/src/types.ts`. Bind the session identity to the account, tmux server lifetime and runtime session ID. Keep lease identifiers private. Distinguish live and degraded results per account. In `handler_tmux_projection.go` prefer successful live membership, counts and attachment state, including an empty list. Overlay matched metadata only. Preserve unavailable accounts, Now freshness, lifecycle isolation and managed presentation.
- [x] [M02.TASK02](plan.md#m02-tasks) Replace `index` with required `tmuxWindowId` on `POST /api/tmux/sessions/{session}/select-window`, `rename-window` and `kill-window`. Keep the rename value. Include the observed session identity as a precondition for each targeted mutation. Validate canonical IDs, account, session identity and membership. Execute against the session-scoped runtime ID. A malformed or absent ID returns 400, stale membership returns 409. No index-based alternative. Apply identity checks to metadata cleanup, reorder restoration and live target resolution in pinned and new-window flows.
- [x] [M02.TASK03](plan.md#m02-tasks) Change the three SPA callers, rename dialog target, component callbacks, context menus, shortcuts, mocks and contracts together. Use IDs as committed keys and positions only for display and traversal. Preserve pane membership checks. Keep qualified storage keys out of raw tmux commands and reject ambiguous account matches. Invalidate cached targets on server restart or session replacement.
- [x] [M02.TASK04](plan.md#m02-tasks) Keep the close success response at 204. Reconcile `GET /api/tmux/sessions` against the captured runtime identity on window and pane closure. Only confirmed absence retires that session's tab, terminal and cache. When the last item might be closing, show a pending state and suppress duplicates. If membership is uncertain, retain the view with a retryable indication. Never hide a live session indefinitely by name.
- [x] [M02.TASK05](plan.md#m02-tasks) Extend the Go parser and handler tests, including malformed, empty and cross-session inputs. Add fuzz coverage for changed ID parsers. Check the shared API interfaces, `internal/server/pinned.go`, `handler_tmux_order.go` and all Go callers. Remove index-only helpers and obsolete tests in the same change.

### Validations

- [x] [M02.VAL01](plan.md#m02-validations) Add and run `scripts/go-test-nonempty.sh TestWindowTargetSurvivesReorder -run '^TestWindowTargetSurvivesReorder$' ./internal/api`. Swap two windows between click and request, and between validation and execution. Require the intended ID or a typed conflict. Include two accounts with the same numeric ID, identifier reuse and missing targets. (AC-02)
- [x] [M02.VAL02](plan.md#m02-validations) Add and run `scripts/go-test-nonempty.sh TestLiveSessionMembership -run '^TestLiveSessionMembership$' ./internal/api` and `npm --prefix web run test:unit -- useInspector.test useSessionCRUD.test tmuxCloseTransition.test`. Cover one more or one fewer window than predicted, final pane, failed kill, unavailable account and same-name recreation. Verify independent live tmux state after the browser race. (AC-02)
- [x] [M02.VAL03](plan.md#m02-validations) Run `make test-contract`, `make fuzz` and `scripts/go-test-nonempty.sh TestSessionLifecycleProjectionRequiresLiveStableIdentity -run '^TestSessionLifecycleProjectionRequiresLiveStableIdentity$' ./internal/api`. Preserve Now, preset restoration and lease privacy. (AC-02)

### Closure criteria

- [x] [M02.CLOSE01](plan.md#m02-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M02.CLOSE02](plan.md#m02-closure-criteria) Update HTTP reference, architecture and the ADR in section 3. Record the breaking change for external callers. Apply the commit rule in section 4.

### Evidence

#### EV-004

**Archived** `M02.TASK01`, `M02.TASK02`, `M02.TASK03`, `M02.TASK04`, `M02.TASK05`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original M02 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

#### EV-005

**Completed** `M02.VAL01`, `M02.VAL02`, `M02.VAL03`, `M02.CLOSE01`

_2026-12-11 · local · fix/tmux-tab-stability working tree at base 3262e7c_

&#96;make ci-fast`, `git diff --check`, `make test-contract`, all three named Go checks, 53 focused web checks and `make fuzz` passed. An isolated browser held a kill across a swap of @3 and @4. The remaining IDs were @2 and @4. An external create during final close left @2 active and the tab visible. Window commands recheck server and session identity within the tmux queue.

#### EV-006

**Archived** `M02.CLOSE02`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M02.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

## M03: Keep session creation, selection and keyboard input together

### Tasks

- [x] [M03.TASK01](plan.md#m03-tasks) In `useSessionCRUD.ts`, `tabsReducer.ts` and `routes/tmux.tsx`, reconcile creation by operation ID and final name exactly once. Start inspector reads and attach on confirmed existence even if an event is missing. Do not attach to the seed name while creating. Handle event-before-HTTP, suffixes, already-open presets, launchers, timeout, rename, cancellation and later navigation. Leave no pending name, double activation or delayed focus steal.
- [x] [M03.TASK02](plan.md#m03-tasks) In `useInspectorMutations.ts` and `useInspector.ts`, serialize selections per session and retain only the latest queued selection. Never merge distinct destructive actions or reorder them across a selection. Bind create and split to correlated identities and reconcile from live reads if an event is lost. Disable dependent operations on placeholders in both hooks and controls. Keep per-window active panes and confirm the pane within its window.
- [x] [M03.TASK03](plan.md#m03-tasks) When an inactive item closes, retain selection. When the active window or pane closes, remove or mark it pending immediately, then use tmux's actual successor. Never advertise a guessed neighbor as ready. Preserve the reducer's session-tab order policy for a local detach. Close and rename events cannot reopen an explicitly closed tab.
- [x] [M03.TASK04](plan.md#m03-tasks) Gate all desktop, paste, composition and mobile input in `useTerminalTmux.ts` and `terminalRuntime.ts` from intent until the matching target is confirmed. Show a visible pending state. Prevent delivery and replay while unresolved and visibly signal attempted input. Do not interfere with navigation, copying or scrolling. Set connected and reset backoff on matching `status.attached`. Bound the wait for status. After subsequent window or pane changes require selection confirmation on the existing PTY.
- [x] [M03.TASK05](plan.md#m03-tasks) Cancel handshake, retry and write callbacks on deactivation even when the socket is already absent. Keep the existing active-client isolation flags. Compare the actual recipients of inert markers from two clients. If they disagree, implement and verify client-specific selection before accepting this milestone.

### Validations

- [x] [M03.VAL01](plan.md#m03-validations) Run `npm --prefix web run test:unit -- useSessionCRUD.test tabsReducer.test useInspector.test`. Simulate a lost event past four seconds and an event before a suffixed response. Confirm one activation, prompt inspection, clean maps and the latest manual intent. (AC-03)
- [x] [M03.VAL02](plan.md#m03-validations) Run `npm --prefix web run test:unit -- useTerminalTmux.test useInspector.test usePresence.test useSeenTracking.test`. Hold a selection before sending, then reject it. Exercise two rapid selections, double splits, close while creating, two windows with multiple active pane flags and a late error. Require zero sends to old or provisional targets. (AC-04)
- [x] [M03.VAL03](plan.md#m03-validations) Run `scripts/go-test-nonempty.sh TestAttachWSAllowsConcurrentClientsForSameSession -run '^TestAttachWSAllowsConcurrentClientsForSameSession$' ./internal/ui`. Additionally reproduce the two-client browser marker test in disposable panes before and after selection. Check socket-open followed by PTY failure, switch during backoff and repeated warm switching. No off-screen reconnect or replay. (AC-04, AC-05)

### Closure criteria

- [x] [M03.CLOSE01](plan.md#m03-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M03.CLOSE02](plan.md#m03-closure-criteria) Update workspace and PTY reference for readiness, input, focus and detach. Revisit the ADR only if client-specific confirmation changes the contract. Apply the commit rule in section 4.

### Evidence

#### EV-007

**Archived** `M03.TASK01`, `M03.TASK02`, `M03.TASK03`, `M03.TASK04`, `M03.TASK05`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original M03 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

#### EV-008

**Completed** `M03.VAL01`, `M03.VAL02`, `M03.VAL03`, `M03.CLOSE01`

_2026-12-11 · local · fix/tmux-tab-stability working tree at base 3262e7c_

158 focused web tests, the concurrent-attach Go check, `make ci-fast` and `git diff --check` passed. Two isolated browser views reached %2, %0 and %2 with six unique markers. While holding select-window before dispatch, an additional marker reached neither pane on both rejection and success. Subsequent input reached %2 after rejection and %0 after success. Operation ID plumbing for selection and closure moved here from M04 to keep the requests valid.

#### EV-009

**Archived** `M03.CLOSE02`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M03.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

## M04: Collapse redundant reads and recover missed changes

### Tasks

- [x] [M04.TASK01](plan.md#m04-tasks) Route HTTP completion, correlated events, external invalidation and explicit refresh through one owner in `useInspector.ts` and `useTmuxEventsSocket.ts`. Reuse the operation ID on both event types for a local mutation. Extend the current operation ID plumbing for selection and closure in `handler_tmux_windows_panes.go`. Coalesce session-list reads separately. Never count a pre-command read as post-command confirmation. Allow one trailing read for changes that arrived during the previous one.
- [x] [M04.TASK02](plan.md#m04-tasks) Read `GET /api/tmux/sessions/{session}/windows` and `GET /api/tmux/sessions/{session}/panes` concurrently. Commit together after validating session generation, live source, parent runtime IDs, unique membership, counts, one active window and one active pane per populated window. Reject partial results. Retry an incoherent pair once, then retain the last confirmed view with a recovery action. No infinite invalidation loops.
- [x] [M04.TASK03](plan.md#m04-tasks) Track the last applied activity revision separately from received event IDs. On any event gap, reconnect, resume or overflow, reconcile live sessions and the active inspector. Start delta recovery from the last applied cursor. Coalesce concurrent triggers and retain outstanding work across the existing throttle. Reject stale results, detect truncated history and server revision resets. Do not rely on journal length alone for completeness.
- [x] [M04.TASK04](plan.md#m04-tasks) Make `internal/watchtower` publish an invalidation when a confirmed session disappears, including the final one. Detect changed identities and external pane selection even when output is unchanged. Isolate partial account failures. Exercise a dropped final message in `internal/events`. If the client would remain stale, signal loss or end the slow subscription so the existing reconnect path reconciles. Preserve nonblocking Hub publication.
- [x] [M04.TASK05](plan.md#m04-tasks) Reconcile when Watchtower is disabled via command completion, explicit resync and resume. Keep the disconnected-only polling behavior. Avoid periodic reads on a healthy, unchanged connection. Verify the shared event stream still serves the other routes.

### Validations

- [x] [M04.VAL01](plan.md#m04-validations) Run `npm --prefix web run test:unit -- useInspector.test useTmuxEventsSocket.test useSharedOpsEventsSocket.test`. Deliver a command response and its two echoes in both orders. Count actual HTTP calls. Swap two equal-size windows between the paired reads and verify no mixed commit. (AC-01, AC-07)
- [x] [M04.VAL02](plan.md#m04-validations) Add and run `scripts/go-test-nonempty.sh TestCollectInvalidatesRemovedSessions -run '^TestCollectInvalidatesRemovedSessions$' ./internal/watchtower`. Verify 2 → 1 → 0, unchanged surviving sessions, partial failure, external pane change and identical window names after reorder. (AC-05)
- [x] [M04.VAL03](plan.md#m04-validations) Add and run `scripts/go-test-nonempty.sh TestSlowSubscriberRecovery -run '^TestSlowSubscriberRecovery$' ./internal/events`. In the web tests deliver revisions 10 → 12 → 13, finish delta 12 late, drop a last event, resume after more than 300 journal rows and restart the daemon. Assert restored controls and unread state, including when a non-tmux event exposes the gap. (AC-05)

### Closure criteria

- [x] [M04.CLOSE01](plan.md#m04-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M04.CLOSE02](plan.md#m04-closure-criteria) Update event and HTTP references for operation correlation, removal and recovery. Keep the M02 ADR current. Apply the commit rule in section 4.

### Evidence

#### EV-010

**Archived** `M04.TASK01`, `M04.TASK02`, `M04.TASK03`, `M04.TASK04`, `M04.TASK05`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original M04 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

#### EV-011

**Completed** `M04.VAL01`, `M04.VAL02`, `M04.VAL03`, `M04.CLOSE01`

_2026-12-11 · local · fix/tmux-tab-stability working tree at base 3262e7c_

Passed 127 focused hook tests, TestCollectInvalidatesRemovedSessions, TestSlowSubscriberRecovery, API, store, watchtower and events tests, git diff --check and make ci-fast. A private browser run across two collection intervals per action counted one inspector pair for each of five actions with stable shell titles. Normal shell startup also demonstrated a genuine subsequent title change. A mixed pair after equal-size reorder was rejected. The lint rerun passed after extracting the shared user field key.

#### EV-012

**Archived** `M04.CLOSE02`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M04.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

## M05: Make the three tab strips predictable

### Tasks

- [x] [M05.TASK01](plan.md#m05-tasks) In `TmuxTerminalPanel.tsx` share the existing window lock between strip, context menu, drag and shortcuts. Cover creation including launchers, close and reorder. Allow navigation. Suppress repeated destructive keydown. Keep local detach separate from the explicit kill action.
- [x] [M05.TASK02](plan.md#m05-tasks) In `SessionTabs.tsx`, `WindowStrip.tsx` and `PaneStrip.tsx`, separate activation, close and drag events. Enter or Space on close runs exactly one close. Make active and pending state accessible and disambiguate equal titles. Show pending feedback on the visible control even while the creation dialog is still open. Avoid a full-strip skeleton when valid content exists.
- [x] [M05.TASK03](plan.md#m05-tasks) Reveal the active item with the minimum horizontal movement on genuine selection, creation, reorder or layout change. Preserve manual scrolling on background updates. Bind touch handling to the real scroll container across loading transitions. Preserve drag boundaries and browser zoom gestures.
- [x] [M05.TASK04](plan.md#m05-tasks) Restore desktop terminal focus consistently after successful window and pane actions, including split and close. Respect newer user focus, dialogs, text selection and editable controls. Never summon the mobile keyboard without an explicit keyboard or terminal gesture.

### Validations

- [x] [M05.VAL01](plan.md#m05-validations) Run `npm --prefix web run test:unit -- SessionTabs.test WindowStrip.test PaneStrip.test TmuxTerminalPanel.test SessionSidebar.test`. Include locked shortcuts, held keys, nested close buttons, drag by keyboard and touch starting from an empty inspector. (AC-06)
- [x] [M05.VAL02](plan.md#m05-validations) Add `web/src/components/TmuxTerminalPanel.e2e.test.tsx` with the real strips and run `npm --prefix web run test:e2e -- TmuxTerminalPanel.e2e`. Check detach, focus, deep link, rename, last tab, launcher failure and user navigation during a pending operation. Verify overflow in a real browser at 1440 × 900 and 390 × 844 with 15 long labels, both sidebar states, wheel, touch and manual scroll. (AC-03, AC-06)

### Closure criteria

- [x] [M05.CLOSE01](plan.md#m05-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M05.CLOSE02](plan.md#m05-closure-criteria) Update `docs/features/tmux-workspace.md` and relevant keyboard help. No ADR change. Apply the commit rule in section 4.

### Evidence

#### EV-013

**Archived** `M05.TASK01`, `M05.TASK02`, `M05.TASK03`, `M05.TASK04`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original M05 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

#### EV-014

**Completed** `M05.VAL01`, `M05.VAL02`, `M05.CLOSE01`

_2026-12-11 · local · fix/tmux-tab-stability working tree at base 3262e7c_

Passed 54 focused unit tests, five TmuxTerminalPanel component flows, git diff --check and make ci-fast. In a loopback browser with 15 long labels per strip at 1440 × 900 and 390 × 844 in both sidebar states, every visible strip revealed the active item. Wheel offset remained 35 px across Ctrl-wheel and activity, then synthetic pane touch advanced it to 76 px. Desktop sidebar replaces the session strip when expanded. The lock also prevents closing the final pane through the workspace.

#### EV-015

**Archived** `M05.CLOSE02`

_2026-12-11 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M05.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

## M06: Prove responsiveness over a workday

### Tasks

- [x] [M06.TASK01](plan.md#m06-tasks) Add `scripts/tmux-tab-smoke.sh` using the isolation checks in `scripts/frontend-terminal-smoke.sh` and named browser sessions. Exercise the baseline, delayed replies, competing reorder, true input recipients, lifecycle transitions and external removal. Sample each intermediate state. Never filter the messages under test. Check tmux independently by ID. Record aggregate results under `.work/tmp/`.
- [x] [M06.TASK02](plan.md#m06-tasks) Reuse `__SENTINEL_TMUX_METRICS` and `__SENTINEL_TERMINAL_METRICS` alongside browser timings and process measurements. Separate first feedback, mutation, accepted identity, attachment, rendered marker and final stability. Count HTTP calls, cancelled reads, terminals, sockets, pending operations, callback cleanup, write backlog, memory and collector duration.
- [x] [M06.TASK03](plan.md#m06-tasks) Run a real eight-hour synthetic workload cycling through 12 open sessions, up to 8 windows in a busy session and up to 4 panes in a busy window. Alternate output and idle periods, open and close tabs, hide and restore the page, disconnect, reconnect and change tmux externally. Once per hour return to the same small fixture. Compare equal-load memory, resource counts and responsiveness. Investigate any sustained growth or budget miss and rerun the affected checks.
- [x] [M06.TASK04](plan.md#m06-tasks) Optimize only measured bottlenecks. Inspect repeated `list-panes -a` per session, pre-attach commands, retained terminal instances and redundant renders if their costs are significant. Maintain account isolation, inactive scrollback and recovery. Leave unrelated tuning out of this change.

### Validations

- [x] [M06.VAL01](plan.md#m06-validations) Run the new `./scripts/tmux-tab-smoke.sh --samples 100`, `make smoke-frontend-terminal` and `make smoke-frontend-terminal-soak`. Compare section 4 budgets and the exact research scenarios against the unmodified baseline. Check actual destinations in two isolated clients. (AC-01, AC-02, AC-03, AC-04, AC-06, AC-07)
- [x] [M06.VAL02](plan.md#m06-validations) Run the new `./scripts/tmux-tab-smoke.sh --duration 8h`. Record per-hour results, idle recovery, post-close live objects and final cleanup. Require the steady-state socket and terminal counts to return to the surviving views and pending operations to drain. A short smoke or simulated clock cannot close this check. (AC-05, AC-07)

### Closure criteria

- [x] [M06.CLOSE01](plan.md#m06-closure-criteria) Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` after the last edit.
- [x] [M06.CLOSE02](plan.md#m06-closure-criteria) Document repeatable validation in `docs/` and leave raw logs out of Git. No ADR change unless a decision in section 2 is revisited. Apply the commit rule in section 4.

### Evidence

#### EV-016

**Observed**

_2026-12-12 · validation · fix/tmux-tab-stability working tree at base 3262e7c_

Corrections discovered during validation. An earlier 100-round trial passed its timing phase and then failed on the first close after a resume. A simultaneous socket open and visibility delta had set the gap flag without a missing event. A later acknowledgement could pause healthy controls repeatedly. Two regression tests failed before the fix and passed afterwards. The instrumented browser repeated 36 resumes with exactly one transition from pending to ready each time. The final full runs and the full workday used the corrected code. Superseded workday pilots were stopped and cleaned up, and their elapsed times were excluded.

The original Go 1.27.4 verification failed at `govulncheck` for GO-2026-7052, GO-2026-7051, GO-2026-7049 and GO-2026-7038. The project now pins Go 1.27.5 in `go.mod` and `mise.toml`. The module requirements and `go.sum` did not change. `go mod tidy -diff` was clean. The Makefile's tidy check compares module files to the index, so validation used a temporary Git index with the intended manifest as its baseline. The operator's index was untouched.

#### EV-017

**Completed** `M06.TASK01`, `M06.TASK02`, `M06.VAL01`

_2026-12-12 · browser · fix/tmux-tab-stability working tree at base 3262e7c_

Measured latency and request volume. All triples give p50 / p95 / maximum in milliseconds. The baseline is the median from [research](research.md) at 3262e7c. It measured the last change to the count or highlight. The new stable endpoint requires confirmed selection, controls and a ready target, including attachment on session changes. These endpoints differ, especially for selections and inactive closes. A frame is the first animation frame after an observed change. The shell marker is a separate observation of the fixture output in the terminal DOM. The probe checked every action against independent tmux IDs after the observation window.

| Action | n | Baseline | DOM feedback | Frame | Stable | Calls |
| --- | ---: | ---: | --- | --- | --- | --- |
| Create window | 100 | 373 | 6.3 / 8.7 / 17 | 8.1 / 16.1 / 17.8 | 29 / 42.8 / 68.3 | 1/1/1/1 |
| Split pane | 100 | 521.5 | 6.2 / 8.1 / 17.6 | 6.4 / 8.6 / 17.9 | 22.9 / 31.6 / 68.1 | 1/1/1/1 |
| Close active middle window | 100 | 498 | 6.1 / 8.4 / 21.6 | 6.4 / 10.7 / 22.2 | 26.7 / 51.8 / 73.1 | 1/1/1/1 |
| Select window | 100 | 6 | 6.5 / 9.3 / 15.9 | 6.7 / 9.7 / 16.3 | 17.6 / 26.5 / 39.1 | 1/1/1/0 |
| Select pane | 100 | 4 | 5.8 / 8 / 24 | 6.1 / 10.2 / 25.2 | 17 / 22.8 / 63.4 | 1/1/1/0 |
| Close inactive window | 100 | 6 | 6.3 / 8.1 / 11.3 | 6.5 / 8.4 / 12.2 | 23.8 / 32.6 / 57.6 | 1/1/1/1 |
| Close inactive pane | 100 | 5 | 5.8 / 8.1 / 11.7 | 6.1 / 8.4 / 24.1 | 23.5 / 40.7 / 65 | 1/1/1/1 |
| Switch session | 200 | — | 11.8 / 17.9 / 29.6 | 13.3 / 20.5 / 36.6 | 27.9 / 49.4 / 429.6 | 0/1/1/0 |
| Create session | 100 | — | 8 / 12.1 / 20 | 11.1 / 49.6 / 72.9 | 65.8 / 100.1 / 188.7 | 1/1/1/1 |

Calls count mutation / windows / panes / sessions. All 1,000 measured actions matched the listed counts over two collection intervals. There were zero unexpected reversals, missing survivors, cancelled reads or revived closes. The repeated series below gave the same counts and correctness outcomes. Pre-change, 20 of 20 window creations, 20 of 20 splits and 10 of 10 middle closes reversed at least once.

| Action | Mutation HTTP | First expected identity | Attached | Rendered marker |
| --- | --- | --- | --- | --- |
| Create window | 16.6 / 25 / 37.8 | 29 / 42.8 / 68.3 | — | — |
| Split pane | 11.1 / 15.5 / 30.1 | 22.9 / 31.6 / 68.1 | — | — |
| Close active middle window | 8.4 / 14 / 25.2 | 26.7 / 51.8 / 73.1 | — | — |
| Select window | 7.9 / 12.5 / 20.1 | 6.5 / 9.4 / 15.9 | — | — |
| Select pane | 7.3 / 10.5 / 33.9 | 5.8 / 8.1 / 24 | — | — |
| Close inactive window | 8.1 / 11.3 / 19 | 6.3 / 8.2 / 11.3 | — | — |
| Close inactive pane | 8.2 / 11.8 / 20.5 | 5.9 / 8.1 / 11.7 | — | — |
| Switch session | — | 11.8 / 17.9 / 29.6 | 24.5 / 42.7 / 426.1 | 52.5 / 77 / 451.4 |
| Create session | 21.5 / 34.5 / 121.2 | 65.9 / 100.2 / 188.7 | 54.1 / 85.6 / 169.7 | 85.1 / 115.3 / 207.3 |

The first run overlapped part of a local validation build. One warm switch took 429.6 ms and its attachment took 426.1 ms. The cause remains unproven. A second full run with no competing build kept all 200 switches between existing sessions at or below 32.9 ms. Both series passed the proposed p95 budgets. Keep the long tail visible when comparing future changes.

| Repeated action | Frame | Stable | Attached | Rendered marker |
| --- | --- | --- | --- | --- |
| Create window | 8.7 / 15.4 / 16.3 | 28.1 / 31.3 / 35.2 | — | — |
| Split pane | 6.4 / 6.8 / 7 | 21.4 / 24.2 / 27 | — | — |
| Close active middle window | 6.3 / 6.9 / 7.5 | 25.3 / 28.7 / 43.1 | — | — |
| Select window | 6.7 / 7.2 / 7.9 | 17 / 18.5 / 21.3 | — | — |
| Select pane | 6 / 14.3 / 19.4 | 16.2 / 18.3 / 23 | — | — |
| Close inactive window | 6.5 / 6.8 / 8.1 | 22.6 / 24.8 / 27.1 | — | — |
| Close inactive pane | 6.1 / 6.5 / 6.9 | 22.1 / 24.4 / 27.1 | — | — |
| Switch session | 13.1 / 14 / 15.1 | 27 / 30.6 / 32.9 | 23.7 / 26.5 / 29.2 | 52.7 / 60.4 / 62.9 |
| Create session | 9.7 / 12.6 / 17 | 62.9 / 68.4 / 72 | 52.8 / 57.7 / 60.7 | 79.1 / 90.3 / 104.8 |

Both 100-round runs passed the held and rejected selection, two-client recipient, competing reorder, unexpected survivor, resume, reconnect and final external removal checks. Resume used a synthetic visibility event. Reconnect closed real browser sockets. Separate isolated checks exercised real tmux restart and eight rejected stale commands. Cross-account tests used simulated account runtimes and SQLite. These results cover the fixture and duration above. They do not establish behavior on a remote link or a physical touch device.

#### EV-018

**Completed** `M06.TASK03`, `M06.VAL02`

_2026-12-12 · workday · fix/tmux-tab-stability working tree at base 3262e7c_

Eight-hour synthetic workload. `./scripts/tmux-tab-smoke.sh --duration 8h` ran for 28800.023 elapsed seconds from December 11 at 22:43 to December 12 at 06:43 in São Paulo. The browser held 12 sessions at peak, eight windows and four panes in the busy window, with 500-line bursts and idle intervals. Each hour ended with 20 rounds of ten measured actions on the same four-session fixture. Every hourly class passed its timing and count checks. The last hour's overall p95 increased by 1.32% relative to the first, within the 20% limit.

| Hour | Load cycles | Stable p95 ms | JS heap MiB | Server RSS MiB | Collector p95 ms | External change ms | Resume ms | Reconnect ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 23 | 60.5 | 25.5 | 37.0 | 29.1 | 678 | 32 | 1326 |
| 2 | 23 | 60.1 | 26.9 | 37.4 | 33.2 | 672 | 31 | 1378 |
| 3 | 23 | 63.7 | 27.5 | 35.5 | 27.3 | 371 | 44 | 1324 |
| 4 | 23 | 59.2 | 26.4 | 36.4 | 27.1 | 583 | 33 | 1304 |
| 5 | 23 | 61.8 | 19.0 | 36.2 | 26.3 | 576 | 31 | 1315 |
| 6 | 23 | 58.8 | 26.9 | 36.9 | 25.9 | 677 | 33 | 1311 |
| 7 | 23 | 60.9 | 22.2 | 36.2 | 26.4 | 590 | 37 | 1315 |
| 8 | 23 | 61.3 | 21.2 | 36.7 | 26.5 | 587 | 33 | 1310 |

Each loaded sample had 12 terminal instances, DOM hosts and host callbacks. Every matched sample returned to four of each with a single PTY, one terminal socket and one shared event socket. The final sample had zero pending operations or queued bytes, a peak write queue of 31,612 bytes, zero stall or backlog recoveries, eight successful reconnects and no delta errors. The eight overflow recoveries refreshed live state. External removal of all sessions in the adversarial sequence left zero terminal instances, callbacks, PTYs, terminal sockets, queued bytes and pending operations. Only the shared event socket remained until the client closed.

#### EV-019

**Completed** `M06.TASK04`

_2026-12-12 · workday · fix/tmux-tab-stability working tree at base 3262e7c_

Heap, resident memory and collection times are point samples after each matched replay. The collector distribution covers the most recent 60 ticks. Across loaded samples the largest observed collector p95 was 211.9 ms, below the one-second interval. Live external changes converged within 678 ms. These samples did not justify changing the collector or dropping inactive terminal scrollback. Memory varied with load and collection. The measurements give no evidence of sustained growth over this interval.

#### EV-020

**Completed** `M06.CLOSE01`

_2026-12-12 · local · fix/tmux-tab-stability working tree at base 3262e7c_

M06 passed on the production SPA and local Go 1.27.5 builds. Both 100-round runs of `./scripts/tmux-tab-smoke.sh --samples 100`, the eight-hour run, `make smoke-frontend-terminal`, `make smoke-frontend-terminal-soak`, `make fuzz`, `git diff --check` and `make ci-fast` passed. The latter ran 832 unit tests in 114 web files with 82.8% Go coverage. Each run used private tmux, browser, data and loopback instances.

#### EV-021

**Archived** `M06.CLOSE02`

_2026-12-12 · archive · plan.md on fix/tmux-tab-stability_

The original checklist marks M06.CLOSE02 complete. Logs remained ignored. The plan provides no separate result for this documentation and commit check. The final record describes the publication decision.

## FINAL: Final Integrated Validation

### Local

- [x] [FINAL01](plan.md#local) Verify all seven acceptance criteria against the final implementation. Include measured distributions and any remaining exceptions in `execution.md`.
- [x] [FINAL02](plan.md#local) Run `make ci-full` on the integrated state and record its outcome separately from browser checks and the eight-hour run.
- [x] [FINAL03](plan.md#local) Pass `faber check .`, `make docs-check` and `git diff --check`. Verify only intended paths, text-only specs, no secrets, no temporary files or captured terminal content.
- [x] [FINAL04](plan.md#local) Confirm isolated clients, tmux servers, daemons and scratch data have been cleaned up. Verify the user's active service was never targeted.
- [x] [FINAL05](plan.md#local) Verify the implementation branch and one local commit per milestone if authorized. Keep any unauthorized Git steps pending. Record publication, installation and observation separately if later requested.

### Evidence

#### EV-022

**Completed** `FINAL01`

_2026-12-12 · local · fix/tmux-tab-stability working tree at base 3262e7c_

The coordinator checked all seven criteria against the final source. The [adversarial review](review.md) maps each one to executed checks. The 18 targeted Go commands enforced nonempty test selections. The focused web rerun passed 321 tests across 16 files and five panel flows. The final fuzz run completed 1,639,085 executions in 15 seconds.

#### EV-023

**Completed** `FINAL02`

_2026-12-12 · local · fix/tmux-tab-stability working tree at base 3262e7c_

Both `make ci-fast` and `make ci-full` passed locally. The full run included race-enabled Go coverage of 82.8% against the 80% threshold, API contracts, 832 unit tests, 24 component flows, benchmarks and a clean vulnerability scan. The existing Go integration target selected zero tests in 27 test packages. No credit was given to that filter for behavioral coverage. The separately executed loopback checks exercised the real browser, HTTP and WebSocket connections, daemon and tmux.

#### EV-024

**Completed** `FINAL03`, `FINAL04`

_2026-12-12 · local · fix/tmux-tab-stability working tree at base 3262e7c_

Repository checks and cleanup. `faber check .` passed all 18 checks. `make docs-check` resolved 100 local references and passed the sidebar test. `git diff --check` passed. The implementation file digest remained unchanged through the workday. Isolated processes, private sockets and fixture directories were retired. Aggregates and validation logs remain ignored. The previous user service remained active throughout testing.

#### EV-025

**Completed** `FINAL05`

_2026-12-12 · publication decision · fix/tmux-tab-stability working tree at base 3262e7c_

The implementation branch is `fix/tmux-tab-stability` at base `3262e7c`. The implementation was reviewed as one working tree before the separate publication request. Publication commits group the related backend contracts and web callers by dependency. The release uses the normal pull request and Release Please workflows. Publication followed a separate authorization. The record does not assert that each milestone produced its own commit.

#### EV-026

**Observed**

_2026-12-12 · local installation · validated local build from fix/tmux-tab-stability_

After local installation with `make install INSTALL_SCOPE=user`, the user service was enabled and active. The installed file and running executable matched the validated build. The served entry script and tmux route chunk matched the production build byte for byte. `sentinel doctor` reported no problems. Existing tmux session identities survived the restart.

The authenticated API continued to reject an unauthenticated metadata request with HTTP 401. The installed service was checked without opening a terminal or issuing commands against the operator's sessions. Browser interaction and timing checks used the private fixtures. Daily use in the installed client remains a separate observation.
