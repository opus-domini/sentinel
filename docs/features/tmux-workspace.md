# Tmux Workspace

![Tmux attached to an isolated flight-control session, with two real panes showing fictitious orbital telemetry, recovery evidence, and guidance context](../assets/images/desktop-tmux-mission-control.png)

The Orbital Station terminal output is fictitious showcase data running in
disposable tmux sessions; Sentinel has no satellite-specific behavior.

Sentinel models tmux as:

- Session
- Window
- Pane

The UI and API are built to keep this hierarchy consistent with realtime updates.

## Core Capabilities

- List/create/rename/kill sessions.
- Create sessions from reusable session launchers in the sidebar `+` menu.
- List/select/create/kill windows.
- Create windows from reusable launchers in the window-strip `+` menu.
- List/select/split/kill panes.
- Attach to any session over WebSocket PTY stream.
- Rename window and pane labels.
- Session icon metadata.
- Frequent directories endpoint (`GET /api/tmux/frequent-dirs`) powers quick-pick suggestions in the session creation dialog.

## Realtime Interaction

- `/ws/tmux?session=<name>` streams the active tmux PTY.
- `/ws/events` carries projection updates for lists, unread state, and pane activity.

Mouse stability in browser terminals is enforced server-side by tmux binding patches and mouse-mode enablement.

## Session Lifecycle

Sessions created by people in the SPA, including sessions started from pinned
presets and launchers, are always persistent. The web interface has no lifetime
selector and does not offer keep, extend, or lifecycle-close actions.

The MCP integration can create ephemeral sessions. Sentinel identifies those
sessions with a static hourglass in the sessions sidebar and in open session
tabs, including the compact mobile layout. Its tooltip describes the current
state, absolute deadline, and remaining time at minute/hour granularity. The
marker does not animate or run a local countdown; lifecycle events refresh the
server projection.

An hourglass can report `active`, a cleanup grace period, or cleanup blocked by
an attached client. The blocked state means a human or external tmux client is
still attached after Sentinel drained its MCP attachments, so automatic cleanup
will not kill the session. Sessions without the marker are persistent or
otherwise unmanaged by the MCP lifecycle.

## Optimistic UX

The strips show pending changes immediately. The inspector caches confirmed
windows and panes together for the session. Switching tabs invalidates outstanding
reads for the previous view, including after a switch back to the same name.

Seen receipts and activity projections update matching unread and preview fields.
Only a live read can replace the list or confirm a selection. A pending split is
excluded from seen and presence targets. Closing a session tab detaches that
view and leaves the tmux session running.

### When typing is safe

Creating a session opens the final name returned by the server. A later manual
choice keeps focus. While switching, the highlight can move immediately.
Input stays paused until the terminal reports attachment and the inspector
confirms a live target. Blocked keystrokes are discarded and a notice appears.
Automatic focus and terminal negotiation reports are dropped silently while
the target is pending. You can leave tmux `focus-events` enabled.
Closing the selected window or pane waits for tmux to choose its successor.
The session tab survives when another window remains.

If you select several targets quickly, the last selection wins. The previous
command finishes before Sentinel sends the next one. Keystrokes and ongoing
keyboard compositions cannot carry over to another target. Input resumes
after a fresh check on reconnect. If a live check fails, use Resync to refresh
the view. A delayed command can have succeeded even when its response times
out, so check the live tabs before repeating an action.

### Navigating the strips

Enter activates a focused tab. On draggable session and window tabs, Space
starts a move, the arrow keys choose a position, Space drops and Escape cancels.
Ctrl + Page Up and Ctrl + Page Down select adjacent windows. Add Shift to move
the current window. Ctrl + T creates a window and Ctrl + W closes one when
the browser forwards the shortcut. Holding those keys does not repeat the action.

The window lock covers Sentinel's create, window launcher, close and reorder
controls, including closing the last pane. It leaves navigation and renaming
available. It does not prevent direct tmux commands from other clients.
The active chip scrolls into view on selection, reorder and resize. Activity
updates preserve manual scrolling. On touch screens use an explicit terminal
or keyboard gesture to type.

## Default Naming Rules

When creating entities without custom names:

- New window: `win-<sequence>` where sequence is monotonic per session.
- New pane title: `pan-<pane-id-suffix>`.

This avoids repeated ambiguous names after tmux index reuse.

When creating a session with a name that already exists, the server auto-suffixes the name with `-1`, `-2`, ... up to `-99` to resolve the collision. The response `name` field may differ from the requested name.

## Pinned Sessions and Launchers

Sentinel uses the same split-button pattern for reusable tmux entrypoints at both workspace levels:

- The window-strip `+` button opens a blank window immediately. Its dropdown exposes the last used launcher, saved window launchers, and `Manage launchers...`.
- The sessions sidebar `+` button opens a blank session immediately. Its dropdown exposes `New blank session`, `Last used`, saved session launchers, and `Manage session launchers...`.

Pinned sessions are separate from launchers. They are backed by `/api/tmux/session-presets`, render in the `Pinned` panel, and are restored on Sentinel startup so important workspaces come back after an unexpected host restart.

Session launchers are backed by `/api/tmux/session-launchers`. They are reusable session creation presets stored in the session launcher manager. Saving a launcher does not start tmux. Launching one creates a new session from the launcher name seed, working directory, icon, and optional target user. Launching the same preset repeatedly creates numbered sessions (`api`, `api-1`, `api-2`, ...).

## OS Account Targeting

Sessions can be created under a selected operating-system account via the
`user` field. This changes the host identity of the Tmux process; it does not
create a Sentinel user, login, role, or tenant.

- Launchers support `userMode` (`session` or `fixed`) and `userValue` for
  per-launcher account targeting.
- The sidebar shows an account indicator when a session runs as someone other
  than the Sentinel process user.
- The `[multi_user]` configuration key has no enable flag. Its allowlist, root
  gate, known OS accounts, and switch method determine which targets are valid.

See [OS Account Targeting](/extensions/os-account-targeting.md) for the complete
host-execution and sudo/systemd requirements.

## Unread and Activity Semantics

The internal Tmux activity projection, implemented by the `watchtower` package,
tracks revisions per pane and seen revisions per focus scope. Watchtower is not
a separate product module or navigation destination.

- Pane receives new output -> pane can become unread.
- Window is considered unread when any pane in it is unread.
- Session summary aggregates unread windows/panes.
- Unread activity is indicated by the session icon colour in the sidebar (amber), not by a window badge.

Seen operations happen via WS events channel (`type: "seen"`) and emit patch updates immediately.

## Sidebar Density

The sidebar adapts to 3 tiers based on available width:

- Minimal (<=250px): icon + name, plus the lifecycle hourglass when applicable.
- Compact (<=300px): badges visible.
- Full (>300px): content preview visible.

Sidebar header actions use compact icon controls for add, help, and auth so the same pattern fits tmux and the operational sidebars on narrow layouts.

## Verifying tab behavior locally

Run the following from the repository root with Go, Node, the web dependencies,
tmux, Bash and `agent-browser` available. Use the first command for a short
two-client check. The larger runs are separate from normal CI.

```bash
./scripts/tmux-tab-smoke.sh --samples 1
./scripts/tmux-tab-smoke.sh --samples 100
./scripts/tmux-tab-smoke.sh --duration 8h
make smoke-frontend-terminal
make smoke-frontend-terminal-soak
```

The tab runner builds a private executable, binds loopback and starts a
disposable tmux server, data directory and named browser clients. It checks
the socket and fixture membership before changing tmux. It writes aggregate
JSON lines under `.work/tmp/` and removes the temporary runtime on exit.
Avoid running `make clean` during a measurement.

The short check covers delayed and rejected commands, concurrent reorder,
input recipients, external removal, reconnect and resume. The 100-sample run
checks the first animation frame, stable identities and selection, attachment,
rendered shell markers and the number of requests over two collection intervals.
Timing arrays contain the median, 95th percentile and maximum in milliseconds.
Request counts use mutation, windows, panes and sessions in that order.

The eight-hour run alternates input, output and idle time across twelve tabs.
It returns to four tabs hourly, checks socket, terminal and queue counts, and
compares the final hour with the first at matched load. A shorter duration
only verifies the exercise itself. Keep captured terminal content out of reports.
