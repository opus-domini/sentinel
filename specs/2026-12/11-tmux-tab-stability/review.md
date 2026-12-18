<!-- faber:review v2 -->
# Independent review — Tmux tab stability

> Record · en · `specs/2026-12/11-tmux-tab-stability/review.md`
> Requirements: `specs/2026-12/11-tmux-tab-stability/requirements.md`

<!-- faber:index -->
**Last complete** · [EVAL-002](#eval-002) · **Pending** · —

| Evaluation | Date | Phase | Revision | Verdict | Open |
| --- | --- | --- | --- | --- | ---: |
| [EVAL-002](#eval-002) | 2026-12-12 | local | 3262e7c + final working tree | APPROVED | 0 |
| [EVAL-001](#eval-001) | 2026-12-11 | local | 3262e7c + initial working tree | BLOCKED | 6 |
<!-- /faber:index -->

## EVAL-001

> Date: 2026-12-11
> Phase: local
> Revision: 3262e7c + initial working tree
> Verdict: BLOCKED

### 1. Executive Summary

> References [Approved implementation plan](plan.md) and [research](research.md). The original plan recorded the seven acceptance criteria now in [requirements](requirements.md).
>
> Audited range from `3262e7c` to the uncommitted implementation on `fix/tmux-tab-stability`, including new files.
>
> Initial verdict **BLOCKED** on 2026-12-11. Re-evaluations follow the original findings.

Three reviewers independently challenged state ordering, interaction design and backend identity. The state reviewer used real hooks and xterm in jsdom with controlled transports. The other two inspected command paths and browser assertions. The coordinator checked the counterexamples in the working tree and ran the isolated browser and tmux scenarios. All three recommended withholding acceptance during the first pass.

### 2. Verification by Axis

| Axis | Initial status | Evidence |
| --- | --- | --- |
| Spec adherence | Attention | AC-01 through AC-07 have explicit checks. Some race and long-run checks were still pending. |
| Architecture and boundaries | OK | Retains the React hooks, query client, separate event and PTY sockets, typed Go services and isolated SQLite store. |
| Correctness and edge cases | Fail | A late read could enable input for a previous selection. |
| Security | Fail | Numeric pane reuse and name-only lookup could redirect an operation. |
| Test quality | Fail | The initial browser probe counted items and stopped observing delayed replies. |
| Documentation | Attention | The initial examples covered only the window contract. |

### 3. AC Traceability

| AC | Initial counterexample or check | Command | Initial result |
| --- | --- | --- | --- |
| AC-01 | Reenter A after a late close, rejected create with failed read | `npm --prefix web run test:unit -- useInspector.test` | Missing adversarial coverage |
| AC-02 | Recycled pane, session and launcher identity | `go test -short ./internal/api ./internal/tmux ./internal/server` | Missing adversarial coverage |
| AC-03 | Rename before response, suffix and held create | `npm --prefix web run test:unit -- useSessionCRUD.test` | Missing adversarial coverage |
| AC-04 | IME, overlapping selections and changes between equal-size reads | `npm --prefix web run test:unit -- useTerminalTmux.test useInspector.test` | Failed reviewer reproductions |
| AC-05 | Removal while reconnecting | `./scripts/tmux-tab-smoke.sh --samples 1` | Failed before remediation |
| AC-06 | Focus restoration, narrow lock and disabled controls | `npm --prefix web run test:e2e -- TmuxTerminalPanel.e2e` | Incomplete |
| AC-07 | Timings, read count and matched workload | `./scripts/tmux-tab-smoke.sh --samples 100` and `--duration 8h` | Pending |

- AC-01: MISSING — Adversarial coverage was missing for a late close, a return to the original session and a failed read after a rejected create (REV-003).
- AC-02: MISSING — The initial checks lacked coverage for recycled identities, launcher restoration and account collisions (REV-002).
- AC-03: MISSING — The tests did not cover rename and name reuse before the response or a newer choice during creation (REV-003).
- AC-04: FAIL — Reviewers reproduced composition across targets and an ignored selection during a delayed read (REV-001).
- AC-05: FAIL — The browser check failed when a reconnecting session survived its final removal (REV-004).
- AC-06: MISSING — The checks for focus restoration, narrow layouts and disabled controls were incomplete (REV-005).
- AC-07: DEFERRED — The coordinator still had to verify the timing and read budgets in the final local trials and the full eight-hour workload (REV-006).

### 4. Findings

#### REV-001: Input could cross a target change [BLOCKER]

- **Location** — `web/src/hooks/terminalRuntime.ts`, `useTerminalTmux.ts`, `useInspector.ts` and `useTmuxEventsSocket.ts`.
- **Evidence** — A blocked composition delivered a character after a microtask resumed input. A second reproduction started composition on one pane and finished it on another. During a delayed first read a newer external selection could be ignored.
- **Impact** — Keystrokes could reach an unintended shell.
- **Recommended action** — Drop invalid compositions in capture, invalidate their starting generation, require attachment and live confirmation, and compare in-flight activity with the incoming pair.

#### REV-002: Reused identities and account collisions [BLOCKER]

- **Location** — `internal/api/handler_tmux*.go`, `internal/tmux/window_target.go`, `internal/server/pinned.go`, `internal/watchtower` and `internal/store/wt_panes.go`.
- **Evidence** — The initial window-only guard left pane commands, session operations and reorder restoration exposed to recycled IDs. A managed command could use the first pane at a moved index or the wrong account. Raw pane IDs did not match qualified presence and unread rows.
- **Impact** — A stale command or acknowledgement could affect a different runtime.
- **Recommended action** — Check the account and lifetime through execution. Filter activity, managed state, metadata and unread totals by owner. Invalidate ambiguous observations.

#### REV-003: Lost last click and provisional state after failure [MAJOR]

- **Location** — `web/src/hooks/useInspectorMutations.ts`, `useInspector.ts`, `useSessionCRUD.ts` and `tmuxTypes.ts`.
- **Evidence** — A click between the first POST and its confirming GET was lost. Closing A while viewing B could revive its old tab from cache. A failed POST followed by a failed GET stranded placeholders. A rename followed by immediate reuse of the old name picked the replacement.
- **Impact** — Focus and selection could disagree with the terminal, or input could remain paused.
- **Recommended action** — Preserve the last queued intent through confirmation, retire only the owning command, restore confirmed data on failure and follow renamed sessions by identity. Bound transport waits separately from convergence timers.

#### REV-004: Removal and reconnect recovery [MAJOR]

- **Location** — `web/src/hooks/useTmuxEventsSocket.ts`, `useSessionCRUD.ts` and `web/src/lib/tmuxSessionEvents.ts`.
- **Evidence** — A recently refreshed list delayed a removal for almost 20 seconds. A reconnecting session survived confirmed final removal.
- **Impact** — Retained dead terminal hosts and a stale selected tab.
- **Recommended action** — Advance the structural refresh timer and distinguish an unavailable owner from confirmed absence. Reconcile on reconnect, resume and event gaps.

#### REV-005: Navigation and strip width [MAJOR]

- **Location** — `web/src/components/TmuxTerminalPanel.tsx`, `tmux/WindowStrip.tsx`, `tmux/PaneStrip.tsx` and `web/src/routes/tmux.tsx`.
- **Evidence** — A layout change could refocus the terminal. The lock could become unreachable after narrowing the page. Removing close buttons during a selection changed total strip width.
- **Impact** — Manual focus or the visible selected item could be lost.
- **Recommended action** — Link focus to intent, keep unlock reachable and preserve disabled button space during confirmation.

#### REV-006: Browser evidence and public contract [MAJOR]

- **Location** — `scripts/tmux-tab-probe.js`, `scripts/tmux-tab-smoke.mjs` and `docs/reference/http-api.md`.
- **Evidence** — Counting items could miss a replacement. Observation stopped for held commands, the typing helper set focus, an old shell marker could be reused and additional reads were only logged. Request examples omitted new preconditions.
- **Impact** — Incorrect success reports and rejected API requests.
- **Recommended action** — Observe identities throughout delays, verify recipients and focus, require timing samples and read budgets, and publish complete request shapes.

### 5. Recommended Next Steps

Resolve the six findings, rerun the final checks and record the measured workday before installation. Keep publication outside this task.

## EVAL-002

> Date: 2026-12-12
> Phase: local
> Revision: 3262e7c + final working tree
> Verdict: APPROVED

### 1. Executive Summary

> Incremental audited range from the first local review through the final uncommitted changes on `fix/tmux-tab-stability` at base `3262e7c`.
>
> New verdict **APPROVED** for the measured local scope. Both original blockers and all four major findings were resolved. No open findings.

The same three reviewers challenged the remediations independently. The interaction reviewer accepted AC-04 through AC-06 subject to the workday. The state reviewer reproduced cancellation and late HTTP and WebSocket replies with controlled transports, then rechecked the separate resume regression. The runtime reviewer identified further name conflicts at creation, boot and preset cleanup and confirmed their fixes by inspection. The coordinator ran the checks below on the final code, including the workday and both 100-round trials.

### 2. Verification by Axis

#### Verification boundaries

The first 100-round run on the final build included a 429.6 ms warm-switch maximum, while the budget applies to the p95. Its p95 was 49.4 ms. The repeated series had a maximum of 32.9 ms. The evidence does not isolate the source of this outlier. Visibility changes and touch gestures were dispatched in a real desktop browser. Multi-account behavior used simulated account runners with SQLite. A concurrent external tmux creation on another account after a name check cannot be serialized by the HTTP handler. Ambiguous observations disable targeting.

The local `make ci-full` gate passed, including its race-enabled Go tests, API contracts, 832 web unit tests, 24 component flows, benchmarks and vulnerability scan. Its existing `^TestIntegration` Go filter selects zero tests. The separately executed browser, daemon and tmux checks supply end-to-end evidence. The 18 named Go checks used `scripts/go-test-nonempty.sh`. No remote checks or publication were attempted. Only this review record was modified during the final review step.

### 3. AC Traceability

- AC-01: PASS — No reversal or revived close in 2,000 measured actions. `useInspector.test`, `useTmuxEventsSocket.test`, `useSeenTracking.test` and two `./scripts/tmux-tab-smoke.sh --samples 100` runs.
- AC-02: PASS — The intended target or a conflict, with surviving sessions preserved. Named Go checks for window reorder, stale sessions, recycled targets, live ownership and scoped cleanup. Isolated tmux restart, concurrent reorder and final-close race.
- AC-03: PASS — Final name and newer navigation prevailed. `useSessionCRUD.test`, `tabsReducer.test`, `tmuxCloseTransition.test`, `TmuxTerminalPanel.e2e` and session launches in the browser.
- AC-04: PASS — No input to old targets, including rejected selection. `useTerminalTmux.test`, `usePresence.test`, `TestAttachWSAllowsConcurrentClientsForSameSession`, `make smoke-frontend-terminal`, `make smoke-frontend-terminal-soak` and two-client recipient checks.
- AC-05: PASS — One foreground PTY in each steady sample and none after full removal. `TestCollectInvalidatesRemovedSessions`, `TestSlowSubscriberRecovery`, both event hooks, browser resume, reconnect and external removal.
- AC-06: PASS — Active tabs visible with manual scroll and lock behavior retained. Five strip, sidebar and panel unit files, five panel component flows, isolated 1440 × 900 and 390 × 844 browser checks.
- AC-07: PASS — All timing and request limits met. Overall matched p95 was 60.5 ms in the first hour and 61.3 ms in the last. Two 100-round trials and `./scripts/tmux-tab-smoke.sh --duration 8h`. See [EV-017](execution.md#ev-017) for the measurement tables and [EV-018](execution.md#ev-018) for the workday record.

### 4. Findings

- REV-001: RESOLVED — Invalid compositions are dropped across generations. Confirmed attachment and selection gate input. Held and rejected requests delivered no text. Two clients sent markers only to the selected pane.
- REV-002: RESOLVED — Account and runtime guards cover sessions, windows, panes, reorder and launcher restore. Eight stale calls after a real tmux restart returned conflicts. `TestCrossAccountSessionNames`, `TestRestoreHonorsOtherSessionOwners`, `TestSessionMutationPreservesAnotherOwnersPreset` and `TestRuntimeCleanupStaysWithSessionOwner` cover names, preset ownership and seven runtime tables.
- REV-003: RESOLVED — The last user intent survives outstanding work. A late failure retires only its operation. Hook tests cover suffixes, rename, cancellation, lost events, provisional cleanup and the ten-second HTTP timeout.
- REV-004: RESOLVED — External removal retired every terminal. The first long trial uncovered a second pause after resume. Two initially failing tests, 36 repeated browser resumes and the final trials verified the distinction between queued deltas and actual gaps.
- REV-005: RESOLVED — All four tested viewport and sidebar combinations revealed active items with 15 long labels. The 35 px manual offset survived activity and Ctrl-wheel. Synthetic pane touch advanced the offset to 76 px. Tests cover focus, keyboard, drag, locking and local detach.
- REV-006: RESOLVED — The probe tracks identities, survivors, held commands, ready controls, fresh markers, resource ownership and requests. HTTP, event, architecture and workspace documentation cover the new contracts.

### 5. Recommended Next Steps

The approval covers the measured local revision. The following update records a later correction without a further review verdict.

#### Post-review regression · 2026-12-12

With tmux focus reporting enabled, a session or window change could raise
`Input paused` even when the user had not typed anything. xterm delivers focus
changes and automatic negotiation replies through the same callback as keys.
The input guard now drops these reports silently while waiting for a confirmed
target. Genuine blocked input still triggers the notice and is never replayed.

The same 14 navigation actions with delayed reads and focus changes produced
five false alerts before the fix and none afterward. Seven new hook cases
cover reports, actual keystrokes, paste and explicit sends. The earlier
eight-hour run predates this notification change.
