package store

import (
	"context"
	"errors"
	"strings"
)

// DeleteTmuxSessionRuntimeState removes projections tied to one runtime session.
// Durable presets, launchers, journal entries and runbook history are preserved.
func (s *Store) DeleteTmuxSessionRuntimeState(ctx context.Context, user, sessionName string) error {
	sessionName = strings.TrimSpace(sessionName)
	if sessionName == "" {
		return errors.New("tmux session name is required")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	for _, item := range sessionScopedTables {
		query := "DELETE FROM " + item.table + " WHERE " + item.column + " = ? AND " + item.owner + " = ?" //nolint:gosec // fixed table and column literals
		if _, err := tx.ExecContext(ctx, query, sessionName, user); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// sessionScopedTable is one table keyed by a tmux session name.
type sessionScopedTable struct {
	table  string
	column string
	owner  string
}

// Watchtower qualifies a non-default pane ID as user:%id.
const paneOwnerSQL = "substr(pane_id, 1, max(instr(pane_id, ':')-1, 0))"

// sessionScopedTables lists every table keyed by a tmux session name. Delete
// and rename share it so the two cannot drift: they did, and a rename that
// updated only the sessions row left the watchtower projection and the managed
// windows stranded on a name tmux no longer knew.
var sessionScopedTables = []sessionScopedTable{
	{table: "wt_panes", column: wtColSessionName, owner: paneOwnerSQL},
	{table: "wt_windows", column: wtColSessionName, owner: wtKeyUser},
	{table: "wt_sessions", column: wtColSessionName, owner: wtKeyUser},
	{table: "wt_presence", column: wtColSessionName, owner: paneOwnerSQL},
	{table: "managed_tmux_windows", column: wtColSessionName, owner: wtKeyUser},
	{table: "session_users", column: wtColSessionName, owner: wtKeyUser},
	{table: "sessions", column: wtColName, owner: wtKeyUser},
}
