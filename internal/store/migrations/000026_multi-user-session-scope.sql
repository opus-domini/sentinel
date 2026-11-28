-- ============================================================
-- multi-user session scope: key session-scoped tables by (user, session_name)
-- ============================================================
-- Multi-user tmux deployments can host independent tmux servers per OS user,
-- where two users may run identically named sessions (e.g. "dev"). Keying
-- sessions, watchtower projections, and managed window runtime bindings on
-- session_name alone caused cross-user row overwrites.
--
-- Backfill existing rows from session_users (defaulting to '' for the
-- Sentinel process user) so existing deployments migrate without data loss.

-- 1. sessions: PRIMARY KEY (user, name)
CREATE TABLE sessions_new (
    user            TEXT NOT NULL DEFAULT '',
    name            TEXT NOT NULL,
    hash            TEXT NOT NULL,
    last_content    TEXT DEFAULT '',
    icon            TEXT DEFAULT '',
    next_window_seq INTEGER NOT NULL DEFAULT 1,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (user, name)
);

INSERT INTO sessions_new (
    user, name, hash, last_content, icon, next_window_seq, sort_order, updated_at
)
SELECT
    COALESCE((SELECT su.user FROM session_users su WHERE su.session_name = s.name), ''),
    s.name,
    s.hash,
    s.last_content,
    s.icon,
    s.next_window_seq,
    s.sort_order,
    s.updated_at
FROM sessions s;

DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;

CREATE INDEX IF NOT EXISTS idx_sessions_name
    ON sessions (name);

-- 2. wt_sessions: PRIMARY KEY (user, session_name)
CREATE TABLE wt_sessions_new (
    user                 TEXT NOT NULL DEFAULT '',
    session_name         TEXT NOT NULL,
    attached             INTEGER NOT NULL DEFAULT 0,
    windows              INTEGER NOT NULL DEFAULT 0,
    panes                INTEGER NOT NULL DEFAULT 0,
    activity_at          TEXT NOT NULL DEFAULT '',
    last_preview         TEXT NOT NULL DEFAULT '',
    last_preview_at      TEXT NOT NULL DEFAULT '',
    last_preview_pane_id TEXT NOT NULL DEFAULT '',
    unread_windows       INTEGER NOT NULL DEFAULT 0,
    unread_panes         INTEGER NOT NULL DEFAULT 0,
    rev                  INTEGER NOT NULL DEFAULT 0,
    updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user, session_name)
);

INSERT INTO wt_sessions_new (
    user, session_name, attached, windows, panes, activity_at,
    last_preview, last_preview_at, last_preview_pane_id,
    unread_windows, unread_panes, rev, updated_at
)
SELECT
    COALESCE((SELECT su.user FROM session_users su WHERE su.session_name = ws.session_name), ''),
    ws.session_name,
    ws.attached,
    ws.windows,
    ws.panes,
    ws.activity_at,
    ws.last_preview,
    ws.last_preview_at,
    ws.last_preview_pane_id,
    ws.unread_windows,
    ws.unread_panes,
    ws.rev,
    ws.updated_at
FROM wt_sessions ws;

DROP TABLE wt_sessions;
ALTER TABLE wt_sessions_new RENAME TO wt_sessions;

CREATE INDEX IF NOT EXISTS idx_wt_sessions_name
    ON wt_sessions (session_name);

-- 3. wt_windows: PRIMARY KEY (user, session_name, window_index)
CREATE TABLE wt_windows_new (
    user               TEXT NOT NULL DEFAULT '',
    session_name       TEXT NOT NULL,
    tmux_window_id     TEXT NOT NULL DEFAULT '',
    window_index       INTEGER NOT NULL,
    name               TEXT NOT NULL DEFAULT '',
    active             INTEGER NOT NULL DEFAULT 0,
    layout             TEXT NOT NULL DEFAULT '',
    window_activity_at TEXT NOT NULL DEFAULT '',
    unread_panes       INTEGER NOT NULL DEFAULT 0,
    has_unread         INTEGER NOT NULL DEFAULT 0,
    rev                INTEGER NOT NULL DEFAULT 0,
    updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user, session_name, window_index)
);

INSERT INTO wt_windows_new (
    user, session_name, tmux_window_id, window_index, name, active, layout,
    window_activity_at, unread_panes, has_unread, rev, updated_at
)
SELECT
    COALESCE((SELECT su.user FROM session_users su WHERE su.session_name = ww.session_name), ''),
    ww.session_name,
    ww.tmux_window_id,
    ww.window_index,
    ww.name,
    ww.active,
    ww.layout,
    ww.window_activity_at,
    ww.unread_panes,
    ww.has_unread,
    ww.rev,
    ww.updated_at
FROM wt_windows ww;

DROP TABLE wt_windows;
ALTER TABLE wt_windows_new RENAME TO wt_windows;

CREATE INDEX IF NOT EXISTS idx_wt_windows_session_window
    ON wt_windows (session_name, window_index);

-- 4. managed_tmux_windows: user scope + launcher user_mode/user_value
ALTER TABLE managed_tmux_windows ADD COLUMN user TEXT NOT NULL DEFAULT '';
ALTER TABLE managed_tmux_windows ADD COLUMN user_mode TEXT NOT NULL DEFAULT 'session';
ALTER TABLE managed_tmux_windows ADD COLUMN user_value TEXT NOT NULL DEFAULT '';

UPDATE managed_tmux_windows
   SET user = COALESCE(
       (SELECT su.user FROM session_users su WHERE su.session_name = managed_tmux_windows.session_name),
       ''
   );

DROP INDEX IF EXISTS idx_managed_tmux_windows_session_sort;
DROP INDEX IF EXISTS idx_managed_tmux_windows_runtime;

CREATE INDEX IF NOT EXISTS idx_managed_tmux_windows_session_sort
    ON managed_tmux_windows (user, session_name, sort_order ASC, created_at ASC, id ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_managed_tmux_windows_runtime
    ON managed_tmux_windows (user, session_name, tmux_window_id)
    WHERE tmux_window_id != '';
