package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

const wtKeyUser = "user"

// BuildWatchtowerSessionActivityPatch returns the compact projection pushed to
// clients for session-list reconciliation without requiring full list reloads.
func BuildWatchtowerSessionActivityPatch(row WatchtowerSession) map[string]any {
	activityAt := ""
	if !row.ActivityAt.IsZero() {
		activityAt = row.ActivityAt.UTC().Format(time.RFC3339)
	}
	return map[string]any{
		wtColName:       row.SessionName,
		wtKeyUser:       row.User,
		"attached":      row.Attached,
		"windows":       row.Windows,
		wtKeyPanes:      row.Panes,
		"activityAt":    activityAt,
		"lastContent":   row.LastPreview,
		"unreadWindows": row.UnreadWindows,
		"unreadPanes":   row.UnreadPanes,
		"rev":           row.Rev,
	}
}

// BuildWatchtowerInspectorPatchWithManaged builds watchtower inspector patch with managed.
func BuildWatchtowerInspectorPatchWithManaged(
	sessionName string,
	windows []WatchtowerWindow,
	panes []WatchtowerPane,
	managedByRuntime map[string]ManagedTmuxWindow,
) map[string]any {
	sessionName = strings.TrimSpace(sessionName)
	if sessionName == "" {
		if len(windows) > 0 {
			sessionName = strings.TrimSpace(windows[0].SessionName)
		} else if len(panes) > 0 {
			sessionName = strings.TrimSpace(panes[0].SessionName)
		}
	}
	user := ""
	if len(windows) > 0 {
		user = windows[0].User
	}
	for _, window := range windows {
		if window.User != user {
			return map[string]any{wtKeySession: sessionName}
		}
	}
	scopedPanes := make([]WatchtowerPane, 0, len(panes))
	for _, pane := range panes {
		owner, id, qualified := strings.Cut(pane.PaneID, ":")
		if !qualified {
			owner, id = "", pane.PaneID
		}
		if owner == user {
			pane.PaneID = id
			scopedPanes = append(scopedPanes, pane)
		}
	}
	return map[string]any{
		wtKeyUser:    user,
		wtKeySession: sessionName,
		"windows":    BuildWatchtowerWindowPatchesWithManaged(windows, scopedPanes, managedByRuntime),
		wtKeyPanes:   BuildWatchtowerPanePatches(scopedPanes),
	}
}

// UpsertWatchtowerSession upserts watchtower session.
func (s *Store) UpsertWatchtowerSession(ctx context.Context, row WatchtowerSessionWrite) error {
	return upsertWatchtowerSession(ctx, s.db, row)
}

func upsertWatchtowerSession(ctx context.Context, ex sqlExecer, row WatchtowerSessionWrite) error {
	name := strings.TrimSpace(row.SessionName)
	if name == "" {
		return errors.New("session name is required")
	}
	user := strings.TrimSpace(row.User)
	updatedAt := row.UpdatedAt.UTC()
	if updatedAt.IsZero() {
		updatedAt = time.Now().UTC()
	}

	_, err := ex.ExecContext(ctx,
		`INSERT INTO wt_sessions (
			user, session_name, attached, windows, panes, activity_at,
			last_preview, last_preview_at, last_preview_pane_id,
			unread_windows, unread_panes, rev, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user, session_name) DO UPDATE SET
			attached = excluded.attached,
			windows = excluded.windows,
			panes = excluded.panes,
			activity_at = excluded.activity_at,
			last_preview = excluded.last_preview,
			last_preview_at = excluded.last_preview_at,
			last_preview_pane_id = excluded.last_preview_pane_id,
			unread_windows = excluded.unread_windows,
			unread_panes = excluded.unread_panes,
			rev = excluded.rev,
			updated_at = excluded.updated_at
		 -- Same per-tick write elision as wt_panes: skip the update when no
		 -- observable column moved. updated_at is excluded from the comparison
		 -- because the collector always sends "now" and nothing reads it.
		 WHERE (attached, windows, panes, activity_at, last_preview,
		        last_preview_at, last_preview_pane_id, unread_windows,
		        unread_panes, rev)
		    IS NOT (excluded.attached, excluded.windows, excluded.panes,
		        excluded.activity_at, excluded.last_preview, excluded.last_preview_at,
		        excluded.last_preview_pane_id, excluded.unread_windows,
		        excluded.unread_panes, excluded.rev)`,
		user,
		name,
		row.Attached,
		row.Windows,
		row.Panes,
		formatStoreValueTime(row.ActivityAt),
		strings.TrimSpace(row.LastPreview),
		formatStoreValueTime(row.LastPreviewAt),
		strings.TrimSpace(row.LastPreviewPaneID),
		row.UnreadWindows,
		row.UnreadPanes,
		row.Rev,
		updatedAt.Format(time.RFC3339),
	)
	return err
}

// GetWatchtowerSession returns watchtower session.
func (s *Store) GetWatchtowerSession(ctx context.Context, sessionName string) (WatchtowerSession, error) {
	return s.scanWatchtowerSessionRow(s.db.QueryRowContext(ctx,
		`SELECT user, session_name, attached, windows, panes, activity_at,
		        last_preview, last_preview_at, last_preview_pane_id,
		        unread_windows, unread_panes, rev, updated_at
		   FROM wt_sessions
		  WHERE session_name = ?
		  ORDER BY CASE WHEN user = '' THEN 0 ELSE 1 END, user ASC
		  LIMIT 1`,
		strings.TrimSpace(sessionName),
	))
}

// GetWatchtowerSessionForUser returns a watchtower session scoped to a specific OS user.
func (s *Store) GetWatchtowerSessionForUser(ctx context.Context, user, sessionName string) (WatchtowerSession, error) {
	return s.scanWatchtowerSessionRow(s.db.QueryRowContext(ctx,
		`SELECT user, session_name, attached, windows, panes, activity_at,
		        last_preview, last_preview_at, last_preview_pane_id,
		        unread_windows, unread_panes, rev, updated_at
		   FROM wt_sessions
		  WHERE user = ? AND session_name = ?`,
		strings.TrimSpace(user),
		strings.TrimSpace(sessionName),
	))
}

func (s *Store) scanWatchtowerSessionRow(scanner rowScanner) (WatchtowerSession, error) {
	var (
		row                                     WatchtowerSession
		activityAtRaw, previewAtRaw, updatedRaw string
	)
	if err := scanner.Scan(
		&row.User,
		&row.SessionName,
		&row.Attached,
		&row.Windows,
		&row.Panes,
		&activityAtRaw,
		&row.LastPreview,
		&previewAtRaw,
		&row.LastPreviewPaneID,
		&row.UnreadWindows,
		&row.UnreadPanes,
		&row.Rev,
		&updatedRaw,
	); err != nil {
		return WatchtowerSession{}, err
	}
	row.ActivityAt = parseStoreTime(activityAtRaw)
	row.LastPreviewAt = parseStoreTime(previewAtRaw)
	row.UpdatedAt = parseStoreTime(updatedRaw)
	return row, nil
}

// GetWatchtowerSessionActivityPatch returns watchtower session activity patch.
func (s *Store) GetWatchtowerSessionActivityPatch(ctx context.Context, user, sessionName string) (map[string]any, error) {
	row, err := s.GetWatchtowerSessionForUser(ctx, user, sessionName)
	if err != nil {
		return nil, err
	}
	return BuildWatchtowerSessionActivityPatch(row), nil
}

// GetWatchtowerInspectorPatch returns watchtower inspector patch.
func (s *Store) GetWatchtowerInspectorPatch(ctx context.Context, user, sessionName string) (map[string]any, error) {
	sessionName = strings.TrimSpace(sessionName)
	if sessionName == "" {
		return nil, errors.New("session name is required")
	}
	windows, err := s.ListWatchtowerWindowsForUser(ctx, user, sessionName)
	if err != nil {
		return nil, err
	}
	panes, err := s.ListWatchtowerPanesForUser(ctx, user, sessionName)
	if err != nil {
		return nil, err
	}
	managed, err := s.ListManagedTmuxWindowsBySessionForUser(ctx, user, sessionName)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return BuildWatchtowerInspectorPatchWithManaged(sessionName, windows, panes, ManagedWindowsByRuntime(managed)), nil
}

// ListWatchtowerSessions lists watchtower sessions.
func (s *Store) ListWatchtowerSessions(ctx context.Context) ([]WatchtowerSession, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT user, session_name, attached, windows, panes, activity_at,
		        last_preview, last_preview_at, last_preview_pane_id,
		        unread_windows, unread_panes, rev, updated_at
		   FROM wt_sessions
		  ORDER BY session_name ASC, user ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]WatchtowerSession, 0, 16)
	for rows.Next() {
		row, err := s.scanWatchtowerSessionRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func deleteAllWatchtowerProjectionTx(ctx context.Context, tx *sql.Tx) error {
	for _, stmt := range []string{
		"DELETE FROM wt_panes",
		"DELETE FROM wt_windows",
		"DELETE FROM wt_sessions",
	} {
		if _, err := tx.ExecContext(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}

// PurgeWatchtowerSessionsByScope purges watchtower session, window, and pane
// projections that are not present in active (user, session_name) scopes.
func (s *Store) PurgeWatchtowerSessionsByScope(ctx context.Context, active []WatchtowerSessionScope, unavailable map[string]bool) ([]WatchtowerSessionScope, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	activeSet := make(map[WatchtowerSessionScope]struct{}, len(active))
	for _, scope := range active {
		activeSet[WatchtowerSessionScope{User: strings.TrimSpace(scope.User), SessionName: strings.TrimSpace(scope.SessionName)}] = struct{}{}
	}
	stale, err := collectStaleWatchtowerScopes(ctx, tx, activeSet)
	if err != nil {
		return nil, err
	}
	removed := stale[:0]
	for _, scope := range stale {
		if unavailable[scope.User] {
			continue
		}
		if err := deleteWatchtowerScopeTx(ctx, tx, scope); err != nil {
			return nil, err
		}
		removed = append(removed, scope)
	}
	return removed, tx.Commit()
}

func collectStaleWatchtowerScopes(
	ctx context.Context,
	tx *sql.Tx,
	activeSet map[WatchtowerSessionScope]struct{},
) ([]WatchtowerSessionScope, error) {
	rows, err := tx.QueryContext(ctx,
		`SELECT user, session_name FROM wt_sessions
		 UNION
		 SELECT user, session_name FROM wt_windows
		 UNION
		 SELECT CASE
		          WHEN instr(pane_id, ':') > 0 THEN substr(pane_id, 1, instr(pane_id, ':') - 1)
		          ELSE ''
		        END AS user,
		        session_name
		   FROM wt_panes`,
	)
	if err != nil {
		return nil, err
	}

	var stale []WatchtowerSessionScope
	for rows.Next() {
		var scope WatchtowerSessionScope
		if err := rows.Scan(&scope.User, &scope.SessionName); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if _, ok := activeSet[scope]; !ok {
			stale = append(stale, scope)
		}
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	return stale, nil
}

func deleteWatchtowerScopeTx(ctx context.Context, tx *sql.Tx, scope WatchtowerSessionScope) error {
	if err := purgeWatchtowerPanesForUser(ctx, tx, scope.User, scope.SessionName, nil); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		"DELETE FROM wt_windows WHERE user = ? AND session_name = ?",
		scope.User, scope.SessionName,
	); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx,
		"DELETE FROM wt_sessions WHERE user = ? AND session_name = ?",
		scope.User, scope.SessionName,
	)
	return err
}

// PurgeWatchtowerSessions purges watchtower sessions.
func (s *Store) PurgeWatchtowerSessions(ctx context.Context, activeSessions []string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if len(activeSessions) == 0 {
		if err := deleteAllWatchtowerProjectionTx(ctx, tx); err != nil {
			return err
		}
		return tx.Commit()
	}

	placeholders := sqlPlaceholders(len(activeSessions))
	args := stringsToAny(activeSessions)
	for _, item := range []struct {
		table  string
		column string
	}{
		{table: "wt_panes", column: wtColSessionName},
		{table: "wt_windows", column: wtColSessionName},
		{table: "wt_sessions", column: wtColSessionName},
	} {
		query := "DELETE FROM " + item.table + " WHERE " + item.column + " NOT IN (" + placeholders + ")" //nolint:gosec // table/column values are fixed literals
		if _, err := tx.ExecContext(ctx, query, args...); err != nil {
			return err
		}
	}
	return tx.Commit()
}
