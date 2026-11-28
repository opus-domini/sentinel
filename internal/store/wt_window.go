package store

import (
	"context"
	"errors"
	"strings"
	"time"
)

// BuildWatchtowerWindowPatchesWithManaged returns projection rows suitable for
// client-side window strip reconciliation without additional API reads.
func BuildWatchtowerWindowPatchesWithManaged(
	windows []WatchtowerWindow,
	panes []WatchtowerPane,
	managedByRuntime map[string]ManagedTmuxWindow,
) []map[string]any {
	paneCounts := make(map[int]int, len(windows))
	for _, pane := range panes {
		paneCounts[pane.WindowIndex]++
	}

	patches := make([]map[string]any, 0, len(windows))
	for _, row := range windows {
		activityAt := ""
		if !row.WindowActivityAt.IsZero() {
			activityAt = row.WindowActivityAt.UTC().Format(time.RFC3339)
		}
		managed := managedByRuntime[strings.TrimSpace(row.TmuxWindowID)]
		displayName := strings.TrimSpace(row.Name)
		if managedName := strings.TrimSpace(managed.WindowName); managedName != "" {
			displayName = managedName
		}
		patches = append(patches, map[string]any{
			wtKeySession:      row.SessionName,
			"tmuxWindowId":    strings.TrimSpace(row.TmuxWindowID),
			"index":           row.WindowIndex,
			wtColName:         row.Name,
			"displayName":     displayName,
			"displayIcon":     strings.TrimSpace(managed.Icon),
			"managed":         strings.TrimSpace(managed.ID) != "",
			"managedWindowId": strings.TrimSpace(managed.ID),
			"launcherId":      strings.TrimSpace(managed.LauncherID),
			"active":          row.Active,
			wtKeyPanes:        paneCounts[row.WindowIndex],
			"layout":          row.Layout,
			"unreadPanes":     row.UnreadPanes,
			"hasUnread":       row.HasUnread,
			"rev":             row.Rev,
			"activityAt":      activityAt,
		})
	}
	return patches
}

// UpsertWatchtowerWindow upserts watchtower window.
func (s *Store) UpsertWatchtowerWindow(ctx context.Context, row WatchtowerWindowWrite) error {
	return upsertWatchtowerWindow(ctx, s.db, row)
}

func upsertWatchtowerWindow(ctx context.Context, ex sqlExecer, row WatchtowerWindowWrite) error {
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
		`INSERT INTO wt_windows (
			user, session_name, tmux_window_id, window_index, name, active, layout,
			window_activity_at, unread_panes, has_unread, rev, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user, session_name, window_index) DO UPDATE SET
			tmux_window_id = excluded.tmux_window_id,
			name = excluded.name,
			active = excluded.active,
			layout = excluded.layout,
			window_activity_at = excluded.window_activity_at,
			unread_panes = excluded.unread_panes,
			has_unread = excluded.has_unread,
			rev = excluded.rev,
			updated_at = excluded.updated_at
		 -- Same per-tick write elision as wt_panes: skip the update when no
		 -- observable column moved. updated_at is excluded from the comparison
		 -- because the collector always sends "now" and nothing reads it.
		 WHERE (tmux_window_id, name, active, layout, window_activity_at,
		        unread_panes, has_unread, rev)
		    IS NOT (excluded.tmux_window_id, excluded.name, excluded.active,
		        excluded.layout, excluded.window_activity_at, excluded.unread_panes,
		        excluded.has_unread, excluded.rev)`,
		user,
		name,
		strings.TrimSpace(row.TmuxWindowID),
		row.WindowIndex,
		strings.TrimSpace(row.Name),
		boolToInt(row.Active),
		strings.TrimSpace(row.Layout),
		formatStoreValueTime(row.WindowActivityAt),
		row.UnreadPanes,
		boolToInt(row.HasUnread),
		row.Rev,
		updatedAt.Format(time.RFC3339),
	)
	return err
}

// ListWatchtowerWindows lists watchtower windows.
func (s *Store) ListWatchtowerWindows(ctx context.Context, sessionName string) ([]WatchtowerWindow, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT user, session_name, tmux_window_id, window_index, name, active, layout,
		        window_activity_at, unread_panes, has_unread, rev, updated_at
		   FROM wt_windows
		  WHERE session_name = ?
		  ORDER BY window_index ASC`,
		strings.TrimSpace(sessionName),
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	return scanWatchtowerWindows(rows)
}

// ListWatchtowerWindowsForUser lists watchtower windows scoped to a single OS user.
func (s *Store) ListWatchtowerWindowsForUser(ctx context.Context, user, sessionName string) ([]WatchtowerWindow, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT user, session_name, tmux_window_id, window_index, name, active, layout,
		        window_activity_at, unread_panes, has_unread, rev, updated_at
		   FROM wt_windows
		  WHERE user = ? AND session_name = ?
		  ORDER BY window_index ASC`,
		strings.TrimSpace(user),
		strings.TrimSpace(sessionName),
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	return scanWatchtowerWindows(rows)
}

func scanWatchtowerWindows(rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
}) ([]WatchtowerWindow, error) {
	out := make([]WatchtowerWindow, 0, 8)
	for rows.Next() {
		var (
			row                            WatchtowerWindow
			activeRaw, unreadRaw           int
			activityAtRaw, updatedAtRawRaw string
		)
		if err := rows.Scan(
			&row.User,
			&row.SessionName,
			&row.TmuxWindowID,
			&row.WindowIndex,
			&row.Name,
			&activeRaw,
			&row.Layout,
			&activityAtRaw,
			&row.UnreadPanes,
			&unreadRaw,
			&row.Rev,
			&updatedAtRawRaw,
		); err != nil {
			return nil, err
		}
		row.Active = activeRaw == 1
		row.HasUnread = unreadRaw == 1
		row.WindowActivityAt = parseStoreTime(activityAtRaw)
		row.UpdatedAt = parseStoreTime(updatedAtRawRaw)
		out = append(out, row)
	}
	return out, rows.Err()
}

// PurgeWatchtowerWindows purges watchtower windows.
func (s *Store) PurgeWatchtowerWindows(ctx context.Context, sessionName string, activeWindowIndices []int) error {
	return purgeWatchtowerWindows(ctx, s.db, sessionName, activeWindowIndices)
}

func purgeWatchtowerWindows(ctx context.Context, ex sqlExecer, sessionName string, activeWindowIndices []int) error {
	sessionName = strings.TrimSpace(sessionName)
	if sessionName == "" {
		return errors.New("session name is required")
	}

	if len(activeWindowIndices) == 0 {
		_, err := ex.ExecContext(ctx,
			"DELETE FROM wt_windows WHERE session_name = ?",
			sessionName,
		)
		return err
	}

	placeholders := sqlPlaceholders(len(activeWindowIndices))
	args := make([]any, 0, len(activeWindowIndices)+1)
	args = append(args, sessionName)
	for _, value := range activeWindowIndices {
		args = append(args, value)
	}
	// placeholders is a generated run of "?" literals, never caller input.
	query := "DELETE FROM wt_windows WHERE session_name = ? AND window_index NOT IN (" + placeholders + ")"
	_, err := ex.ExecContext(ctx, query, args...)
	return err
}

func purgeWatchtowerWindowsForUser(ctx context.Context, ex sqlExecer, user, sessionName string, activeWindowIndices []int) error {
	sessionName = strings.TrimSpace(sessionName)
	if sessionName == "" {
		return errors.New("session name is required")
	}
	user = strings.TrimSpace(user)

	if len(activeWindowIndices) == 0 {
		_, err := ex.ExecContext(ctx,
			"DELETE FROM wt_windows WHERE user = ? AND session_name = ?",
			user, sessionName,
		)
		return err
	}

	placeholders := sqlPlaceholders(len(activeWindowIndices))
	args := make([]any, 0, len(activeWindowIndices)+2)
	args = append(args, user, sessionName)
	for _, value := range activeWindowIndices {
		args = append(args, value)
	}
	// placeholders is a generated run of "?" literals, never caller input.
	query := "DELETE FROM wt_windows WHERE user = ? AND session_name = ? AND window_index NOT IN (" + placeholders + ")"
	_, err := ex.ExecContext(ctx, query, args...)
	return err
}
