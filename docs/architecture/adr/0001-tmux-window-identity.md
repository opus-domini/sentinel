# ADR 0001 — Bind window actions to live tmux identities

- **Status:** Accepted
- **Date:** 2026-12-11

## 1. Context

Window positions change during drag, renumbering and external operations.
A close submitted by position could reach a different shell by the time the
request ran. The activity collector can also lag a successful command.

## 2. Decision

Use live tmux membership for session and inspector structure. Bind a window
command to the observed account, server process and start time, runtime session
and window ID. Keep the session precondition opaque. Validate it at the HTTP
boundary and check the runtime identifiers inside the tmux command queue.
Pane commands also validate their parent window and pane ID. Apply the
same lifetime check to session rename and deletion, window creation, launchers,
reorder and managed window restoration. Watchtower provides account-scoped
activity metadata and hints for reconciliation.

## 3. Alternatives Considered

A shorter collection interval still leaves a race. Looking up an index before
execution introduces a second race. A bare window ID can be reused after a
server restart. The existing list endpoints carry the required identity.

## 4. Consequences

### Positive

Moving a window preserves the command target. A stale target fails closed.
Removing the apparent last window requires a live membership check before
retiring its session.

### Trade-offs

External HTTP clients must capture the new fields. A degraded projection can
display activity while actions wait for live state. A name shared by multiple
accounts cannot uniquely identify a session in the current route.

[ADR Index](./)
