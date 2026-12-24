<!-- faber:execution v8 en -->

# Execution — tmux tab stability

- **Requirements** [requirements.md](requirements.md)
- **Plan** [plan.md](plan.md)

<!-- faber:baseline
     requirements.md sha256:4b010144ca60e5da171a5bb15fde9f2a4dee62d5cbc20b407bc554aedc3cf56d
     plan.md sha256:bfae3fc72903254c8abf1c737981f31ea8d04e521e487dae96674f9a6c394dae -->

## 1. Progress

<!-- Faber computes this section from the plan and section 2. -->

| Milestone | Done | Open |
| --- | ---: | --- |
| M01: Prevent stale activity and late completions from replacing tabs | 8 of 8 | — |
| M02: Address the intended window and verify session survival | 10 of 10 | — |
| M03: Keep session creation, selection and keyboard input together | 10 of 10 | — |
| M04: Collapse redundant reads and recover missed changes | 10 of 10 | — |
| M05: Make the three tab strips predictable | 8 of 8 | — |
| M06: Prove responsiveness over a workday | 8 of 8 | — |
| FINAL: Final Validation | 5 of 5 | — |

### M01: Prevent stale activity and late completions from replacing tabs

- [x] M01.TASK01: Add controlled HTTP and event ordering tests for the inspector, event and seen hooks · [EV-001](#ev-001)
- [x] M01.TASK02: Commit one windows-and-panes value per owner and derive optimistic changes separately · [EV-001](#ev-001)
- [x] M01.TASK03: Restrict WS and HTTP seen, activity and delta patches to matching metadata · [EV-001](#ev-001)
- [x] M01.TASK04: Stop publishing provisional focus through `usePresence.ts` and `useSeenTracking.ts` · [EV-001](#ev-001)
- [x] M01.VAL01 (AC-01): Run the inspector, event, seen and presence tests with the projection delayed by one second · [EV-002](#ev-002)
- [x] M01.VAL02 (AC-01): Replay the research baseline with unmodified messages and find no lost or foreign item · [EV-002](#ev-002)
- [x] M01.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-002](#ev-002)
- [x] M01.CLOSE02: Update optimistic behavior in `docs/features/tmux-workspace.md`. No ADR change · [EV-003](#ev-003)

### M02: Address the intended window and verify session survival

- [x] M02.TASK01: Return the runtime session identity and parent window ID in the live tmux listings · [EV-004](#ev-004)
- [x] M02.TASK02: Replace `index` with required `tmuxWindowId` on select, rename and kill window · [EV-004](#ev-004)
- [x] M02.TASK03: Change the SPA callers, controls, mocks and contracts together to use window IDs · [EV-004](#ev-004)
- [x] M02.TASK04: Keep the close success response at 204 · [EV-004](#ev-004)
- [x] M02.TASK05: Extend the Go parser and handler tests, including malformed, empty and cross-session inputs · [EV-004](#ev-004)
- [x] M02.VAL01 (AC-02): Swap two windows around a request and require the intended ID or a typed conflict · [EV-005](#ev-005)
- [x] M02.VAL02 (AC-02): Check live session membership after wrong window counts, failed kills and recreation · [EV-005](#ev-005)
- [x] M02.VAL03 (AC-02): Run the contract, fuzz and session lifecycle tests · [EV-005](#ev-005)
- [x] M02.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-005](#ev-005)
- [x] M02.CLOSE02: Update HTTP reference, architecture and the ADR in section 3 · [EV-006](#ev-006)

### M03: Keep session creation, selection and keyboard input together

- [x] M03.TASK01: Reconcile session creation exactly once by operation ID and final name · [EV-007](#ev-007)
- [x] M03.TASK02: Serialize selections per session and keep only the latest queued selection · [EV-007](#ev-007)
- [x] M03.TASK03: When an inactive item closes, retain selection · [EV-007](#ev-007)
- [x] M03.TASK04: Block all terminal input from intent until the matching target is confirmed · [EV-007](#ev-007)
- [x] M03.TASK05: Cancel handshake, retry and write callbacks on deactivation even when the socket is already absent · [EV-007](#ev-007)
- [x] M03.VAL01 (AC-03): Check session creation with a lost event and with an event before the response · [EV-008](#ev-008)
- [x] M03.VAL02 (AC-04): Hold and reject selections and require zero sends to old or provisional targets · [EV-008](#ev-008)
- [x] M03.VAL03 (AC-04, AC-05): Check concurrent clients and repeat the two-client marker test around a selection · [EV-008](#ev-008)
- [x] M03.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-008](#ev-008)
- [x] M03.CLOSE02: Update workspace and PTY reference for readiness, input, focus and detach · [EV-009](#ev-009)

### M04: Collapse redundant reads and recover missed changes

- [x] M04.TASK01: Route command results, events and refreshes through one owner by operation ID · [EV-010](#ev-010)
- [x] M04.TASK02: Read windows and panes concurrently and commit them together after validation · [EV-010](#ev-010)
- [x] M04.TASK03: Track the last applied activity revision separately from received event IDs · [EV-010](#ev-010)
- [x] M04.TASK04: Publish an invalidation when a confirmed session disappears, including the final one · [EV-010](#ev-010)
- [x] M04.TASK05: Reconcile when Watchtower is disabled via command completion, explicit resync and resume · [EV-010](#ev-010)
- [x] M04.VAL01 (AC-01, AC-07): Deliver a response and its two echoes in both orders, and allow no mixed commit · [EV-011](#ev-011)
- [x] M04.VAL02 (AC-05): Verify that Watchtower invalidates removed sessions, down to the last one · [EV-011](#ev-011)
- [x] M04.VAL03 (AC-05): Verify recovery after dropped and late events, a long gap and a daemon restart · [EV-011](#ev-011)
- [x] M04.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-011](#ev-011)
- [x] M04.CLOSE02: Update event and HTTP references for operation correlation, removal and recovery · [EV-012](#ev-012)

### M05: Make the three tab strips predictable

- [x] M05.TASK01: Share the existing window lock between the strip, context menu, drag and shortcuts · [EV-013](#ev-013)
- [x] M05.TASK02: Separate activation, close and drag events in the session, window and pane strips · [EV-013](#ev-013)
- [x] M05.TASK03: Reveal the active item with the minimum horizontal movement · [EV-013](#ev-013)
- [x] M05.TASK04: Restore desktop terminal focus consistently after successful window and pane actions · [EV-013](#ev-013)
- [x] M05.VAL01 (AC-06): Run the strip, panel and sidebar unit tests, including locks, held keys and touch · [EV-014](#ev-014)
- [x] M05.VAL02 (AC-03, AC-06): Check the panel flows with the real strips and verify overflow in a real browser · [EV-014](#ev-014)
- [x] M05.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-014](#ev-014)
- [x] M05.CLOSE02: Update `docs/features/tmux-workspace.md` and relevant keyboard help. No ADR change · [EV-015](#ev-015)

### M06: Prove responsiveness over a workday

- [x] M06.TASK01: Add `scripts/tmux-tab-smoke.sh` to exercise the tab scenarios in isolation · [EV-017](#ev-017)
- [x] M06.TASK02: Measure each stage from first feedback to final stability, with requests and resources · [EV-017](#ev-017)
- [x] M06.TASK03: Run a real eight-hour synthetic workload · [EV-018](#ev-018)
- [x] M06.TASK04: Optimize only measured bottlenecks · [EV-019](#ev-019)
- [x] M06.VAL01 (AC-01, AC-02, AC-03, AC-04, AC-06, AC-07): Run 100 samples and both terminal smoke tests, and compare them with the budgets · [EV-017](#ev-017)
- [x] M06.VAL02 (AC-05, AC-07): Run the new `./scripts/tmux-tab-smoke.sh --duration 8h` · [EV-018](#ev-018)
- [x] M06.CLOSE01: Check `git diff --check`, record results in `execution.md` and pass `make ci-fast` · [EV-020](#ev-020)
- [x] M06.CLOSE02: Document repeatable validation in `docs/` and leave raw logs out of Git · [EV-021](#ev-021)

### FINAL: Final Validation

- [x] FINAL01: Verify all seven acceptance criteria against the final implementation · [EV-022](#ev-022)
- [x] FINAL02: Run `make ci-full` on the integrated state and record its outcome · [EV-023](#ev-023)
- [x] FINAL03: Pass `faber check .`, `make docs-check` and `git diff --check` · [EV-024](#ev-024)
- [x] FINAL04: Confirm isolated clients, tmux servers, daemons and scratch data have been cleaned up · [EV-024](#ev-024)
- [x] FINAL05: Verify the implementation branch and one local commit per milestone if authorized · [EV-025](#ev-025)

## 2. Evidence

### EV-001

**The plan marks the M01 tasks complete without a result for each one**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M01.TASK01–TASK04: The original M01 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

The branch was `fix/tmux-tab-stability`.

### EV-002

**Three unfiltered browser sequences show no count reversal, and 812 web tests pass**

- **Recorded** 2026-12-11 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M01.VAL01, M01.VAL02, M01.CLOSE01: 129 focused tests and 812 web tests passed. `make ci-fast` and `git diff --check` passed. An isolated production build completed three unfiltered sequences with six creations, three splits, three pane closes and six window closes including three active middle closes. A DOM observer found no count reversals. The full timing matrix follows in M06.

### EV-003

**The plan marks the M01 documentation and commit check complete without a result**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M01.CLOSE02: The original checklist marks M01.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

The branch was `fix/tmux-tab-stability`.

### EV-004

**The plan marks the M02 tasks complete without a result for each one**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M02.TASK01–TASK05: The original M02 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

The branch was `fix/tmux-tab-stability`.

### EV-005

**A close held across a window swap leaves `@2` and `@4`, and the named checks pass**

- **Recorded** 2026-12-11 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M02.VAL01–VAL03, M02.CLOSE01: `make ci-fast`, `git diff --check`, `make test-contract`, all three named Go checks, 53 focused web checks and `make fuzz` passed. An isolated browser held a kill across a swap of @3 and @4. The remaining IDs were @2 and @4. An external create during final close left @2 active and the tab visible. Window commands recheck server and session identity within the tmux queue.

### EV-006

**The plan marks the M02 documentation and commit check complete without a result**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M02.CLOSE02: The original checklist marks M02.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

The branch was `fix/tmux-tab-stability`.

### EV-007

**The plan marks the M03 tasks complete without a result for each one**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M03.TASK01–TASK05: The original M03 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

The branch was `fix/tmux-tab-stability`.

### EV-008

**No text reaches a pane during a held selection, and later input reaches the right one**

- **Recorded** 2026-12-11 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M03.VAL01–VAL03, M03.CLOSE01

158 focused web tests, the concurrent-attach Go check, `make ci-fast` and `git diff --check` passed. Two isolated browser views reached %2, %0 and %2 with six unique markers. While holding select-window before dispatch, an additional marker reached neither pane on both rejection and success. Subsequent input reached %2 after rejection and %0 after success. Operation ID plumbing for selection and closure moved here from M04 to keep the requests valid.

### EV-009

**The plan marks the M03 documentation and commit check complete without a result**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M03.CLOSE02: The original checklist marks M03.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

The branch was `fix/tmux-tab-stability`.

### EV-010

**The plan marks the M04 tasks complete without a result for each one**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M04.TASK01–TASK05: The original M04 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

The branch was `fix/tmux-tab-stability`.

### EV-011

**Each of five actions makes one pair of inspector reads, and a mixed pair is rejected**

- **Recorded** 2026-12-11 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M04.VAL01–VAL03, M04.CLOSE01

Passed 127 focused hook tests, TestCollectInvalidatesRemovedSessions, TestSlowSubscriberRecovery, API, store, watchtower and events tests, git diff --check and make ci-fast. A private browser run across two collection intervals per action counted one inspector pair for each of five actions with stable shell titles. Normal shell startup also demonstrated a genuine subsequent title change. A mixed pair after equal-size reorder was rejected. The lint rerun passed after extracting the shared user field key.

### EV-012

**The plan marks the M04 documentation and commit check complete without a result**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M04.CLOSE02: The original checklist marks M04.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

The branch was `fix/tmux-tab-stability`.

### EV-013

**The plan marks the M05 tasks complete without a result for each one**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M05.TASK01–TASK04: The original M05 checklist marks these tasks complete. It records verification for the milestone as a whole without separate results for each task.

The branch was `fix/tmux-tab-stability`.

### EV-014

**Every visible strip reveals the active item at both sizes, and manual scroll holds**

- **Recorded** 2026-12-11 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M05.VAL01, M05.VAL02, M05.CLOSE01

Passed 54 focused unit tests, five TmuxTerminalPanel component flows, git diff --check and make ci-fast. In a loopback browser with 15 long labels per strip at 1440 × 900 and 390 × 844 in both sidebar states, every visible strip revealed the active item. Wheel offset remained 35 px across Ctrl-wheel and activity, then synthetic pane touch advanced it to 76 px. Desktop sidebar replaces the session strip when expanded. The lock also prevents closing the final pane through the workspace.

### EV-015

**The plan marks the M05 documentation and commit check complete without a result**

- **Recorded** 2026-12-11 on plan.md on fix/tmux-tab-stability
- **Archived** M05.CLOSE02: The original checklist marks M05.CLOSE02 complete. It gives no separate result for this documentation and commit check. The final record describes how the publication commits were grouped.

The branch was `fix/tmux-tab-stability`.

### EV-016

**Validation found a false pause after a resume, now fixed, and four advisories in Go 1.27.4**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Observed** M06

Corrections discovered during validation. An earlier 100-round trial passed its timing phase and then failed on the first close after a resume. A simultaneous socket open and visibility delta had set the gap flag without a missing event. A later acknowledgement could pause healthy controls repeatedly. Two regression tests failed before the fix and passed afterwards. The instrumented browser repeated 36 resumes with exactly one transition from pending to ready each time. The final full runs and the full workday used the corrected code. Superseded workday pilots were stopped and cleaned up, and their elapsed times were excluded.

The original Go 1.27.4 verification failed at `govulncheck` for GO-2026-7052, GO-2026-7051, GO-2026-7049 and GO-2026-7038. The project now pins Go 1.27.5 in `go.mod` and `mise.toml`. The module requirements and `go.sum` did not change. `go mod tidy -diff` was clean. The Makefile's tidy check compares module files to the index, so validation used a temporary Git index with the intended manifest as its baseline. The operator's index was untouched.

Phase: validation.

### EV-017

**Both 100-round runs pass the p95 budgets, and one switch of 429.6 ms is unexplained**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Done** M06.TASK01, M06.TASK02
- **Passed** M06.VAL01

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

Phase: browser.

### EV-018

**The eight-hour run passes every hourly check, and the last p95 is 1.32% above the first**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Done** M06.TASK03
- **Passed** M06.VAL02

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

Phase: workday.

### EV-019

**The samples show no sustained growth and no reason to change the collector**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Done** M06.TASK04

Heap, resident memory and collection times are point samples after each matched replay. The collector distribution covers the most recent 60 ticks. Across loaded samples the largest observed collector p95 was 211.9 ms, below the one-second interval. Live external changes converged within 678 ms. These samples did not justify changing the collector or dropping inactive terminal scrollback. Memory varied with load and collection. The measurements give no evidence of sustained growth over this interval.

Phase: workday.

### EV-020

**M06 passes on the production build, with both 100-round runs and the eight-hour run**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** M06.CLOSE01

M06 passed on the production SPA and local Go 1.27.5 builds. Both 100-round runs of `./scripts/tmux-tab-smoke.sh --samples 100`, the eight-hour run, `make smoke-frontend-terminal`, `make smoke-frontend-terminal-soak`, `make fuzz`, `git diff --check` and `make ci-fast` passed. The latter ran 832 unit tests in 114 web files with 82.8% Go coverage. Each run used private tmux, browser, data and loopback instances.

### EV-021

**The plan marks the M06 documentation and commit check complete without a result**

- **Recorded** 2026-12-12 on plan.md on fix/tmux-tab-stability
- **Archived** M06.CLOSE02: The original checklist marks M06.CLOSE02 complete. Logs remained ignored. The plan provides no separate result for this documentation and commit check. The final record describes the publication decision.

The branch was `fix/tmux-tab-stability`.

### EV-022

**All seven criteria were checked against the final source, and the focused reruns pass**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** FINAL01: The coordinator checked all seven criteria against the final source. The [adversarial review](review.md) maps each one to executed checks. The 18 targeted Go commands enforced nonempty test selections. The focused web rerun passed 321 tests across 16 files and five panel flows. The final fuzz run completed 1,639,085 executions in 15 seconds.

### EV-023

**`make ci-full` passes locally, but its Go integration filter selects no test**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** FINAL02

Both `make ci-fast` and `make ci-full` passed locally. The full run included race-enabled Go coverage of 82.8% against the 80% threshold, API contracts, 832 unit tests, 24 component flows, benchmarks and a clean vulnerability scan. The existing Go integration target selected zero tests in 27 test packages. No credit was given to that filter for behavioral coverage. The separately executed loopback checks exercised the real browser, HTTP and WebSocket connections, daemon and tmux.

### EV-024

**The repository checks pass, and the isolated processes and fixtures are gone**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** FINAL03, FINAL04

Repository checks and cleanup. `faber check .` passed all 18 checks. `make docs-check` resolved 100 local references and passed the sidebar test. `git diff --check` passed. The implementation file digest remained unchanged through the workday. Isolated processes, private sockets and fixture directories were retired. Aggregates and validation logs remain ignored. The previous user service remained active throughout testing.

### EV-025

**Publication was authorized separately, and the record claims no commit per milestone**

- **Recorded** 2026-12-12 on fix/tmux-tab-stability working tree at base 3262e7c
- **Passed** FINAL05

The implementation branch is `fix/tmux-tab-stability` at base `3262e7c`. The implementation was reviewed as one working tree before the separate publication request. Publication commits group the related backend contracts and web callers by dependency. The release uses the normal pull request and Release Please workflows. Publication followed a separate authorization. The record does not assert that each milestone produced its own commit.

Phase: publication decision.

### EV-026

**The installed service matches the validated build, and daily use is still to be observed**

- **Recorded** 2026-12-12 on validated local build from fix/tmux-tab-stability, local installation
- **Observed** FINAL

After local installation with `make install INSTALL_SCOPE=user`, the user service was enabled and active. The installed file and running executable matched the validated build. The served entry script and tmux route chunk matched the production build byte for byte. `sentinel doctor` reported no problems. Existing tmux session identities survived the restart.

The authenticated API continued to reject an unauthenticated metadata request with HTTP 401. The installed service was checked without opening a terminal or issuing commands against the operator's sessions. Browser interaction and timing checks used the private fixtures. Daily use in the installed client remains a separate observation.
