<!-- faber:research v8 en -->

# Research — Tmux tab stability

- **Examined** 2026-12-11 on 3262e7c

## 1. Answer

**Do the highlighted item, the tmux state and the input destination agree through a workday?**

No. A new window took 14 ms to request and 373 ms to settle, because an activity acknowledgement could put an older stored list over fresh tmux data. Two races are worse. A delayed close killed a different window after a reorder, and typed text reached the previous pane while the new one was highlighted.

Make live tmux the authority for structure and for the input destination. Address windows by runtime ID, hold input until the target is confirmed, and let activity update metadata only.

- **Limit** Both races needed controlled timing. Their frequency on the operator's host is unknown.
- **Limit** The measurements cover one local machine, small synthetic workloads and one OS account, with no production trace.
- **Limit** Memory over a workday, hidden reconnection and two clients with independent panes still need measurements.

## 2. Recommendations and Open Points

- REC-01 (REF-005, REF-008): **Fix** — A window command can act on another window after a reorder
  - With the close held and two windows swapped, the intended `@2` survived and `@5` was killed.
  - Selection and rename share the risk. Send validated runtime IDs and report a stale target as a conflict.
  - Against: The HTTP contract changes, and every caller changes with it.

- REC-02 (REF-003, REF-004, REF-008): **Fix** — Typed text can reach the previous pane during a selection
  - An open socket does not prove that the new target receives input.
  - Hold input until the active target is confirmed, and never replay it into another one.

- REC-03 (REF-003, REF-006, REF-008): **Fix** — A stored activity list can replace fresh tmux data
  - All 20 creations, 20 splits and 10 middle closes reversed at least once.
  - Without the lists in the read acknowledgements, none of 16 paired trials reversed.
  - Let activity enrich matching IDs only.

- REC-04 (REF-002, REF-008): **Fix** — A late reply from one session can change the bars of another
  - Scope reads, cache writes and errors to their owner.

- REC-05 (REF-002, REF-008): **Fix** — Closing the only known window can hide a session that still exists
  - A 204 only confirms the command.

- REC-06 (REF-006, REF-008): **Fix** — A session removed outside the browser can stay visible
  - An idle one was still there after 3.55 s, with no matching event.

- REC-07 (REF-004, REF-008): **Fix** — Close keys, focus and scroll can leave the operator on the wrong item
  - Enter on the close button of an inactive session activated it, and a split left focus on its button.
  - With 15 windows, the active item sat outside the visible strip.

- REC-08 (REF-002, REF-003, REF-008): **Adopt** — Show confirmed state plus pending operations, and reconcile once per command
  - Validate the paired reads by parent ID and session identity.
  - Bound the retries and show what stays unresolved.

- REC-09 (REF-004, REF-007): **Adopt** — Check the real controls with two clients and a long run

- REC-10: **Keep** — One foreground PTY per browser view
  - Keeping all sockets open or replacing the frontend store has no demonstrated benefit.

- REC-11 (REF-002, REF-003, REF-008): **Defer** — Add one endpoint that reads windows and panes together
  - It is justified if validated pairs still mix runtime generations or if repeated reads miss the budget.

- REC-12: **Reject** — Collect faster, wait a fixed time or suppress every event
  - A faster tick adds background work and leaves the races.
  - A delay cannot order independent observations, and suppression loses external changes.

- REC-13: **Open** — What do command preparation, output and retained terminals cost after a workday?

- REC-14: **Open** — Can two clients with independent active panes use the current selection path?
  - Incorrect input in a two-client test requires a selection confirmed per client.

- REC-15: **Open** — Does anyone outside this repository use the window commands by index?

## 3. Sources

- REF-001: Workspace, architecture, HTTP and WebSocket contracts.
- REF-002: Session and inspector state, mutations, caching and focus.
- REF-003: Activity, presence, WebSocket events and terminal input.
- REF-004: Session tabs, sidebar, window and pane controls and terminal host.
- REF-005: Live tmux reads, command targets and projection handlers.
- REF-006: PTY attachment, event delivery, Watchtower collection and storage.
- REF-007: Repository tests, build targets and isolation checks.
- REF-008: Controlled local browser and tmux observations on 2026-12-11.

## 4. Evidence

### Scope and method

> Reviewed on 2026-12-11 at `3262e7c02cd0fccbc4086be8d9b322e06eb46d8d` on `main`.
> This is a baseline and a decision record. The [implementation plan](plan.md) is pending.

Can an operator create, select, reorder, split and close items throughout a workday while the highlighted session, window, pane and actual input destination agree? What happens if a second client changes tmux or the browser resumes with old data?

The comparison uses the repository's own contracts, code, tests and a synthetic workload. No external references were needed. It covers the expanded sidebar, compact session tabs, window and pane strips, PTY, HTTP, events and activity collection. A local tab close detaches the view. Killing a session, window or pane changes tmux. No production trace, user session, external benchmark or eight-hour run was used.

### Summary of the observations

A fast command can produce a slow, unstable interface. In an isolated local build, the median new-window request took 14 ms. The window count took 373 ms to settle. A read acknowledgement could replace fresh tmux data with an older list and the next Watchtower collection would bring the new tab back.

There are two higher-consequence races. A delayed close targeted a different window after a reorder. During a delayed selection the UI highlighted the new window while the previous pane still received input. Both required controlled timing in the lab. Fix target identity and input readiness alongside visual stability.

### Files and versions behind each source

All paths are repository relative. The short revision below identifies the full revision above.

| ID | Source | Type | Version / Commit / Date | Role in Analysis |
| --- | --- | --- | --- | --- |
| REF-001 | `docs/features/tmux-workspace.md`, `docs/guide/architecture.md`, `docs/reference/{http-api,websockets-events}.md` | Internal contract | 3262e7c | Optimism, owner boundaries, actions and attachment semantics. |
| REF-002 | `web/src/routes/tmux.tsx`, `web/src/tabsReducer.ts`, `web/src/hooks/{useSessionCRUD,useInspector,useInspectorMutations,useInspectorRename}.ts` | SPA | 3262e7c | State changes, pending operations, cache and focus. |
| REF-003 | `web/src/hooks/{useSeenTracking,usePresence,useTmuxEventsSocket,useSharedOpsEventsSocket,useTerminalTmux}.ts`, `web/src/lib/tmux*.ts` | SPA | 3262e7c | Events, input, projection merging and recovery. |
| REF-004 | `web/src/components/{SessionTabs,SessionSidebar,TmuxTerminalPanel}.tsx`, `web/src/components/tmux/{WindowStrip,PaneStrip,TerminalHost}.tsx` | UI | 3262e7c | Mounted controls, hotkeys, scrolling and terminal lifetime. |
| REF-005 | `internal/api/{routes_tmux,handler_tmux,handler_tmux_windows_panes,handler_tmux_order,handler_tmux_projection,handler_presence}.go`, `internal/tmux/{tmux,helpers,service}.go` | Runtime | 3262e7c | Live reads, mutation results, targets and projection overlays. |
| REF-006 | `internal/ui/ui.go`, `internal/term/tmux_attach.go`, `internal/events/hub.go`, `internal/watchtower/{ops,service,collect_session}.go`, `internal/store/wt_*.go`, `internal/config/config.go` | Runtime | 3262e7c | PTY status, sampling, journal and acknowledgements. |
| REF-007 | Colocated tests, `Makefile`, `scripts/{frontend-terminal-smoke,go-test-nonempty,test-isolation-check}.sh` | Local verification | 3262e7c | Existing guarantees and gaps. |
| REF-008 | Production SPA and Go build from a clean archive, loopback daemon, private tmux socket, data directory and browser session | Observation | 2026-12-11, Go 1.27.4, Node 26.14.0, tmux 3.8, agent-browser 0.45.0 | Reproducible lab timings and controlled interleavings, single account. |

### State of the project at the examined commit

#### What the operator sees

The expanded desktop sidebar replaces the session tab strip. Collapsing it or using the compact layout mounts `SessionTabs` (`TmuxTerminalPanel.tsx:152-154,449-464`). Both use the same active session. Closing an active tab picks the last remaining entry in tab order (`tabsReducer.ts:74-95`). Window and pane closes predict a neighbor by index (`tmuxCloseTransition.ts:24-56,145-202`). This difference matters when tmux returns to the previously used window.

#### Measured baseline

At 1440 × 900 with the default one-second collection interval, record the session, selected controls, window count, real pane count, focus, HTTP timings and WS event identities in the browser. Count desktop close controls to exclude provisional panes. Window counts include the provisional window. Observe DOM mutations throughout each action for approximately 1.45–1.63 seconds. The settlement time is the last change to the indicated count or selection in that interval. HTTP duration comes from browser resource timing for the mutation. Request totals include related tmux API reads in the same observation interval. A reversal means it changed toward the intended result and then went back. These are DOM observations. They do not measure every painted frame, network conditions on other machines or time to first usable shell prompt.

The first 100 actions were ten rounds of new window → select original → close new → split → select original pane → close new pane, then ten rounds without the two selections. In ten separate trials, the operator selected the left window, then the middle one, then closed the middle one with a right neighbor present. Setup actions are excluded. The repeated series used DOM clicks on the mounted controls. Pointer and keyboard checks were separate.

| Action and observed property | n | Median HTTP duration | Median settlement | Settlement range | Reversals | Tmux HTTP requests per action |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Create window, count | 20 | 14 ms | 373 ms | 92–890 ms | 20/20 | 7 |
| Split pane, real count | 20 | 10 ms | 521.5 ms | 49–1,003 ms | 20/20 | 5 |
| Select original window, highlight | 10 | 4 ms | 6 ms | 4–11 ms | 0/10 | 5 |
| Select original pane, highlight | 10 | 6 ms | 4 ms | 4–6 ms | 0/10 | 3 |
| Close second of two windows, count | 20 | 8 ms | 6 ms | 4–7 ms | 0/20 | 7–9 |
| Close second of two panes, count | 20 | 7.5 ms | 5 ms | 4–9 ms | 0/20 | 7 |
| Close active middle window, count | 10 | 12.5 ms | 498 ms | 129–911 ms | 10/10 | 7–9 |

All requests in the first 100 actions succeeded. A separate pointer click on the active middle window removed it at 9 ms. It reappeared at 18, 38 and 216 ms and disappeared for the last time at 987 ms. The POST took 6 ms. The UI initially chose the right neighbor. tmux selected the left one.

In a separate manual session creation, the POST took 26 ms. A PTY attempt began at 11 ms, failed and was retried. Window and pane controls appeared at 82 ms, disappeared at 85 ms after an empty read acknowledgement and returned at 829 ms. In contrast, 50 warm switches between two open session tabs ended with the expected selected tab and input focus in 50/50 samples. Each opened one socket and made two inspector reads. The median time to the first PTY socket message was 37 ms (23–58 ms). Two terminal elements remained mounted and one tmux client was attached at the end. This short test cannot establish memory stability over a workday.

#### Why the tab returns

1. A click changes the optimistic selection. `routes/tmux.tsx:769-803` sends it to `useSeenTracking.ts:134-169` and `usePresence.ts:43-53,149-152`. Every sampled creation and split in the first series sent a provisional pane identifier to those channels.
2. The mutation changes tmux. The service emits events. The browser loads live windows and panes (`useInspector.ts:553-590`). The two reads are sequential. The server can also return stored projections after live read errors (`handler_tmux_windows_panes.go:28-59,106-125`). The response does not identify that distinction.
3. Marking a pane seen reads the latest **stored** session and inspector lists even when the mark changes nothing (`internal/watchtower/ops.go:145-188`, `internal/ui/ui.go:549-572`). At the default tick (`internal/config/config.go:203-209`) those lists can predate the live command. An event ID identifies the publication order. It does not date the underlying tmux observation.
4. `useTmuxEventsSocket.ts:320-373` feeds acknowledgements and activity into the same projection replacement path. `useInspector.ts:444-516` accepts even empty arrays. The cache, controls, selected targets and subsequent seen calls can all move backwards. Window and pane close protections are dropped at HTTP success (`useInspectorMutations.ts:538-543,640-648`). A subsequent collection can repair the screen.

For a controlled comparison, alternate the order of two browser conditions on the same disposable service. Pass all traffic through unchanged in the control. In the other condition remove only `inspectorPatches` from inbound `tmux.seen.ack` and `tmux.sessions.updated` with action `seen`. Preserve settlement, session patches, all activity events and the real commands. This is a diagnostic intervention in the page, with no source changes.

| Paired trials | Control reversals | Filtered reversals | Median settlement, control → filtered |
| --- | ---: | ---: | ---: |
| Window count after creation | 6/6 | 0/6 | 527.5 → 5 ms |
| Real pane count after split | 6/6 | 0/6 | 411 → 26.5 ms |
| Active middle window count after close | 4/4 | 0/4 | 545 → 7 ms |

Even with filtering, all four middle closes still highlighted the right neighbor first and moved left 22–27 ms after the click. Removing stale data and choosing the correct successor are separate problems.

The 5 ms figure includes the provisional window. Its actual name and pane first appeared at a median of 32.5 ms under filtering. Request counts remained seven and five respectively. The comparison implicates structural data in read notifications for this workload. It does not validate ignoring all activity or prove that any particular implementation is correct.

#### Failures beyond flicker

| Priority | Trigger and evidence | Mechanism |
| --- | --- | --- |
| P0 | Hold the browser's close POST before sending. Swap the disposable windows at indices 2 and 3 with a second tmux command. Release the request. The intended window `@2` survived and `@5` was killed. | `useInspectorMutations.ts:493-498` sends only the index. `handler_tmux_windows_panes.go:495-535` and `internal/tmux/helpers.go:155-158` operate on its current occupant. Selection and rename share this addressing risk. |
| P0 | Hold the select-window POST before sending. The strip highlighted window 2 and pane `%3` with a connected badge. An inert text marker typed without Enter was found in the old pane `%6`. A separate settled pane selection delivered its marker correctly. | `TmuxTerminalPanel.tsx:487-491,576-580` restores focus immediately. `useTerminalTmux.ts:164-184` tests socket openness. Neither proves that the new target receives input. |
| P1 | Delay the successful response from A, switch to B, let B load, then release A. B's DOM briefly contained A's bars for 4 ms before a later update repaired them. Two independent hook probes also reproduced persistent foreign lists or empty B after a final close with no repairing event. | `useInspector.ts:521-590` shares a generation and abort controller. A late callback can start a newer request for A. `useInspectorMutations.ts:440-456` names the terminal but clears both shared lists unconditionally. |
| P1 | Hold closing the only known window. Create another in that session externally. Release the close. The UI dropped the tab and hid the session even though tmux and the API still showed its survivor after 2.3 s. | `useInspectorMutations.ts:513-518,607-622` infers session death from the pre-command list. `tmuxSessionCreate.ts:100-115` filters pending kills by name. A 204 only confirms the command. |
| P1 | With the compact tab strip visible, Enter on an inactive session's close button activated it and kept both tabs. A desktop split left focus on the split button. With 15 windows the active item started at x=2,104 while the visible strip ended at x=1,403. | `SessionTabs.tsx:120-124,147-171` handles bubbled keydown. `PaneStrip.tsx:274-292` and `TmuxTerminalPanel.tsx:569-585` do not restore focus after split. `WindowStrip.tsx:326-341,415-426` handles wheel motion without revealing a newly active item. |
| P1 | An external removal of an idle session left it visible after 3.55 s with no matching event or browser read. An independent API read already excluded it. The UI later dropped it. | `internal/watchtower/service.go:255-276,333-359,397-427` purges missing rows and emits changes for collected sessions. `handler_tmux_projection.go:235-270` also admits projected rows ahead of live membership. The two effects can occur independently. |

P0 denotes a possible misdirected command or input. P1 denotes a visible correctness or recovery failure. The induced races demonstrate impact and reachability. Their frequency on the operator's host is unknown.

#### Independent probes and limits

Reviewers exercised real hooks or components with simulated ordering in memory. The following are simulated or code-derived findings, separate from the browser timings.

- Manual creation activates the requested name before the POST and activates the returned name again. A late completion can reclaim focus. With no correlated event, a connected terminal can satisfy the four-second timeout while the pending name still suppresses inspector reads (`useSessionCRUD.ts:209-242,401-467,500-544`, `useInspector.ts:544-549`). Presets and launchers use distinct activation paths in `routes/tmux.tsx:501-511,598-609,739-754`.
- A pane may be active in each window. Confirmation uses the first active pane in the session (`useInspector.ts:592-620`). Selecting in a second window could leave the override stuck after an external change. A second split could send the pending ID. The window baseline is computed from the incoming list minus pending creates, so even an unchanged list can appear to confirm growth (`useInspector.ts:374-400`, `tmuxInspectorOptimistic.ts:285-301`, `useInspectorMutations.ts:695-720,777-780`).
- The lock lives in `WindowStrip.tsx:274-312`. The enclosing panel handles create, close and reorder shortcuts independently (`TmuxTerminalPanel.tsx:291-355`). Component probes reached locked actions, repeated close and Enter-triggered drag. Browser-reserved shortcuts depend on the host. In a touch simulation the pane strip missed horizontal movement when mounted through its loading state (`PaneStrip.tsx:125-129,209-245`).
- A simulated event gap after revision 10 requested a delta from 12 when revision 12 arrived. SQL reads strictly greater revisions. A late delta could then overwrite revision 13. See `useTmuxEventsSocket.ts:95-144,302-403`, `handler_presence.go:75-99` and `internal/store/wt_journal.go:42-55,86-100`. The Hub may drop messages for slow clients (`internal/events/hub.go:116-126`). A dropped final event leaves no next ID to expose the gap.
- A socket can open before the server reports the PTY attached. A pending reconnect can survive switching away while no socket is open (`useTerminalTmux.ts:519-565,612-621,1016-1034`, `internal/ui/ui.go:218-240,636-660`). Hidden reconnection, long-term memory growth and the two-client input behavior of `active-pane,ignore-size` still need dedicated measurements.

#### Existing validation

The archived frontend typecheck, production build, Go build and `make test-isolation` succeeded. A focused Vitest run passed 325 tests in 20 files across the route, reducer, strips, sidebar, panel, inspector, session CRUD, sockets, terminal, presence, seen and optimistic helpers. Ten Go test groups passed through `scripts/go-test-nonempty.sh` with exact filters.

| Package | Named groups |
| --- | --- |
| `internal/api` | `TestCreateSessionHandler`, `TestNewWindowHandler`, `TestKillWindowHandler`, `TestSplitPaneHandler`, `TestKillPaneHandler`, `TestSelectWindowHandler`, `TestSelectPaneHandler` |
| `internal/watchtower` | `TestMarkSeenScopesAndEventPublishing`, `TestCollectPublishesInspectorEventOnActiveWindowChange` |
| `internal/store` | `TestGetWatchtowerInspectorPatch` |

`useInspector.test.ts:1331-1384` checks which runtime is torn down without rendering the second session. The pane confirmation test at lines 772–840 uses one window. `useTmuxEventsSocket.test.ts:1569-1607` checks a request on a gap. `TmuxTerminalPanel.test.tsx:28-57` substitutes the strips. The current terminal soak increases output volume to 4,000 initial and 12,000 live lines. None of these checks measures a workday or enforces the entire click → command → event → next keystroke chain.

### Comparison by topic

| Topic | Reference | Current Project | Delta | Recommendation |
| --- | --- | --- | --- | --- |
| Structure and activity | REF-001, REF-006 | Stored read receipts can replace live lists. | Membership and selection need a live owner. | Adopt live structural reads. Adapt activity to enrich matched IDs and invalidate genuine divergence. |
| Runtime identity | REF-005 | Reorder uses runtime IDs. Three window actions use indices. | Position can refer to a different resource. | Adopt validated ID targeting through execution, with explicit stale conflicts. |
| Interactive readiness | REF-001, REF-003 | The client treats socket open as ready and refocuses on intent. | Attachment and accepted selection are separate facts. | Adapt input and focus to the active, confirmed target. |
| Refresh work | REF-002, REF-003, REF-008 | A command, its events and later collection can each start a refresh. | Extra requests and opportunities for stale writes. | Group related reads and validate the pair. Defer a new endpoint pending evidence. |
| Daily operation | REF-004, REF-007 | Hotkeys, lock, touch, real input and resume are tested in pieces. | The visible state can disagree with the next action. | Adopt integrated checks with real controls, two clients and a long run. |

Three independent reviewers covered state ownership, runtime failure modes and operator experience. One cross-examination round challenged the need for contract changes, an aggregate read endpoint, early focus and a faster collector. The common position and conditions for revisiting it are below.

### Prerequisites and risks

- A window index and a session name are mutable. A runtime ID is meaningful within a tmux server lifetime and account. The current panes response omits the parent runtime window ID. Even equal counts and indices cannot detect two equally sized windows exchanged between reads. Surface parent identity and distinguish live from degraded responses before treating them as confirmation.
- The session projection is shared with Now. Preserve freshness reporting, persisted sort order, launcher presentation, unread state, pinned sessions and MCP lifecycle isolation. A failed account lookup cannot prove that its sessions disappeared. Watchtower qualifies pane IDs by user while tmux expects raw IDs (`collect_session.go:226-245`, `internal/store/wt_panes.go:20-25`). Verify the boundary using isolated fakes.
- Status and input need independent tests. A `status.attached` message follows PTY startup and precedes its read loop. It does not confirm the selected pane after a later command. Do not replay buffered text into a different target.
- Measurements cover one local machine, small synthetic workloads and one OS account. Timer costs, per-pane collection and retained xterm resources under load remain to be quantified. No production memory leak, multi-user incident or host-wide performance diagnosis is established.

### Consensus behind the recommendations

#### Positions of the three reviewers

- **Isolation Tier** — Tier 1, three parallel isolated reviews and one bounded cross-examination.
- **Decision** — Keep one foreground PTY per browser view. Render confirmed state plus explicitly pending operations. Scope reads, cache writes and errors to their owner. Make live tmux authoritative for structure and input destinations. Let activity update metadata. Reconcile once after a command and recheck if a distinct change arrived during the read.
- **Rejected Alternatives** — A faster tick increases background work and leaves races intact. A fixed delay or a longer timeout cannot order independent observations. Blanket suppression of events loses external changes. Keeping all sockets open or replacing the frontend store has no demonstrated benefit here.
- **Accepted Trade-offs and Mitigations** — Stable-ID commands change the HTTP contract. Update every caller together. Feedback stays immediate while a visibly pending target cannot receive input or dependent actions. Validate paired reads by parent ID and session identity. Bound retries and surface unresolved state.
- **Residual Dissent and Falsifiers** — No unresolved vote on the direction. An aggregate inspector read becomes justified if validated pairs still mix runtime generations or repeated re-reads miss the budget. Incorrect input in a two-client test requires client-specific selection confirmation. Any external change left stale after recovery invalidates the proposed event handling.

### How the plan takes up the open questions

How much do command preparation, output volume and retained terminals cost at the end of a workday? Can two clients with independent active panes use the current selection path reliably? Are there external consumers of index-only window commands outside this repository? The plan defines checks for the first two and calls out the release impact of the third.
