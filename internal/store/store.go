package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite" // register the sqlite driver used by sql.Open
)

// SessionMeta represents session meta data.
type SessionMeta struct {
	User        string
	Hash        string
	LastContent string
	Icon        string
	SortOrder   int
}

// Store represents store data.
type Store struct {
	db     *sql.DB
	dbPath string
}

// New creates a new service value.
func New(dbPath string) (*Store, error) {
	dir := filepath.Dir(dbPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	// SQLite only supports one concurrent writer. Limit the pool to a
	// single connection so all access is serialized at the Go level,
	// preventing SQLITE_BUSY errors from concurrent HTTP handlers.
	db.SetMaxOpenConns(1)

	ctx := context.Background()
	for _, pragma := range []string{
		"PRAGMA journal_mode=WAL",
		// NORMAL is the durability level WAL is designed for: commits no longer
		// fsync the WAL, so the single connection stops stalling every writer
		// and reader behind a disk flush. The trade is that an OS crash or power
		// cut can lose the most recent commits (the database itself stays
		// consistent — only a WAL checkpoint fsyncs). Accepted here: the hot
		// tables are a rebuildable projection of tmux state, and the durable
		// tables are edited by hand at human rates.
		"PRAGMA synchronous=NORMAL",
		"PRAGMA busy_timeout=5000",
	} {
		if _, err := db.ExecContext(ctx, pragma); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("set %s: %w", pragma, err)
		}
	}

	if err := runMigrations(ctx, db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	return &Store{db: db, dbPath: dbPath}, nil
}

// GetAll returns all.
func (s *Store) GetAll(ctx context.Context) (map[string]SessionMeta, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT user, name, hash, last_content, icon, sort_order FROM sessions")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	result := make(map[string]SessionMeta)
	for rows.Next() {
		var (
			user, name, hash, content, icon string
			sortOrder                       int
		)
		if err := rows.Scan(&user, &name, &hash, &content, &icon, &sortOrder); err != nil {
			return nil, err
		}
		result[name] = SessionMeta{
			User:        user,
			Hash:        hash,
			LastContent: content,
			Icon:        icon,
			SortOrder:   sortOrder,
		}
	}
	return result, rows.Err()
}

// GetSessionsByUser returns session metadata scoped to a single OS user
// ("" for the default Sentinel user).
func (s *Store) GetSessionsByUser(ctx context.Context, user string) (map[string]SessionMeta, error) {
	rows, err := s.db.QueryContext(
		ctx,
		"SELECT user, name, hash, last_content, icon, sort_order FROM sessions WHERE user = ?",
		strings.TrimSpace(user),
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	result := make(map[string]SessionMeta)
	for rows.Next() {
		var (
			rowUser, name, hash, content, icon string
			sortOrder                          int
		)
		if err := rows.Scan(&rowUser, &name, &hash, &content, &icon, &sortOrder); err != nil {
			return nil, err
		}
		result[name] = SessionMeta{
			User:        rowUser,
			Hash:        hash,
			LastContent: content,
			Icon:        icon,
			SortOrder:   sortOrder,
		}
	}
	return result, rows.Err()
}

func (s *Store) resolveSessionUser(ctx context.Context, name string) string {
	var user string
	if err := s.db.QueryRowContext(
		ctx,
		"SELECT user FROM session_users WHERE session_name = ?",
		strings.TrimSpace(name),
	).Scan(&user); err != nil {
		return ""
	}
	return strings.TrimSpace(user)
}

// UpsertSession upserts session metadata under the session's registered user
// (defaulting to "" when no user mapping exists).
func (s *Store) UpsertSession(ctx context.Context, name, hash, content string) error {
	return s.UpsertSessionForUser(ctx, s.resolveSessionUser(ctx, name), name, hash, content)
}

// UpsertSessionForUser upserts session metadata scoped to a specific OS user.
func (s *Store) UpsertSessionForUser(ctx context.Context, user, name, hash, content string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO sessions (user, name, hash, last_content, sort_order, updated_at)
		 VALUES (
		   ?, ?, ?, ?,
		   COALESCE((SELECT MAX(sort_order) + 1 FROM sessions), 1),
		   datetime('now')
		 )
		 ON CONFLICT(user, name) DO UPDATE SET
		   hash = excluded.hash,
		   last_content = excluded.last_content,
		   updated_at = excluded.updated_at`,
		strings.TrimSpace(user), name, hash, content,
	)
	return err
}

// Purge purges value.
func (s *Store) Purge(ctx context.Context, activeNames []string) error {
	if len(activeNames) == 0 {
		_, err := s.db.ExecContext(ctx, "DELETE FROM sessions")
		return err
	}
	placeholders := make([]string, len(activeNames))
	args := make([]any, len(activeNames))
	for i, name := range activeNames {
		placeholders[i] = "?"
		args[i] = name
	}
	query := "DELETE FROM sessions WHERE name NOT IN (" + strings.Join(placeholders, ", ") + ")" //nolint:gosec // placeholders are "?" literals, not user input
	_, err := s.db.ExecContext(ctx, query, args...)
	return err
}

// Rename moves the session rows and matching preset in a single transaction.
// Keep unread counts and managed windows attached to the same account.
func (s *Store) Rename(ctx context.Context, user, oldName, newName string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	for _, item := range sessionScopedTables {
		// OR REPLACE because a rename onto an existing name must not fail the
		// whole transaction; the surviving row is the one being renamed.
		query := "UPDATE OR REPLACE " + item.table + " SET " + item.column + " = ? WHERE " + item.column + " = ? AND " + item.owner + " = ?" //nolint:gosec // fixed table and column literals
		if _, err := tx.ExecContext(ctx, query, newName, oldName, user); err != nil {
			return fmt.Errorf("rename %s: %w", item.table, err)
		}
	}
	// Keep a conflicting destination preset intact while moving live state.
	if _, err := tx.ExecContext(ctx, `UPDATE OR IGNORE session_presets
        SET name = ?, updated_at = datetime('now') WHERE name = ? AND user = ?`, newName, oldName, user); err != nil {
		return fmt.Errorf("rename session preset: %w", err)
	}
	return tx.Commit()
}

// SetIcon sets icon under the session's registered user.
func (s *Store) SetIcon(ctx context.Context, name, icon string) error {
	return s.SetIconForUser(ctx, s.resolveSessionUser(ctx, name), name, icon)
}

// SetIconForUser sets icon for a user-scoped session row.
func (s *Store) SetIconForUser(ctx context.Context, user, name, icon string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO sessions (user, name, hash, icon, sort_order, updated_at)
		 VALUES (
		   ?, ?, '', ?,
		   COALESCE((SELECT MAX(sort_order) + 1 FROM sessions), 1),
		   datetime('now')
		 )
		 ON CONFLICT(user, name) DO UPDATE SET
		   icon = excluded.icon,
		   updated_at = excluded.updated_at`,
		strings.TrimSpace(user), name, icon,
	)
	return err
}

// MoveSessionToFront moves session to front.
func (s *Store) MoveSessionToFront(ctx context.Context, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("session name is required")
	}
	user := s.resolveSessionUser(ctx, name)
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO sessions (user, name, hash, last_content, sort_order, updated_at)
		 VALUES (
		   ?, ?, '', '',
		   COALESCE((SELECT MIN(sort_order) - 1 FROM sessions), 1),
		   datetime('now')
		 )
		 ON CONFLICT(user, name) DO UPDATE SET
		   sort_order = COALESCE((SELECT MIN(sort_order) - 1 FROM sessions WHERE NOT (user = excluded.user AND name = excluded.name)), 1),
		   updated_at = datetime('now')`,
		user, name,
	)
	return err
}

// ReorderSessions reorders sessions.
func (s *Store) ReorderSessions(ctx context.Context, names []string) error {
	normalized, err := normalizeSessionOrderNames(names)
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	for index, name := range normalized {
		if _, err := tx.ExecContext(ctx,
			`UPDATE sessions
			    SET sort_order = ?, updated_at = datetime('now')
			  WHERE name = ?`,
			index+1, name,
		); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// AllocateNextWindowSequence allocates next window sequence.
func (s *Store) AllocateNextWindowSequence(ctx context.Context, name string, minimum int) (int, error) {
	if minimum < 1 {
		minimum = 1
	}
	user := s.resolveSessionUser(ctx, name)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO sessions (user, name, hash, last_content, updated_at)
		 VALUES (?, ?, '', '', datetime('now'))
		 ON CONFLICT(user, name) DO NOTHING`,
		user, name,
	); err != nil {
		return 0, err
	}

	var current int
	if err := tx.QueryRowContext(ctx,
		"SELECT next_window_seq FROM sessions WHERE user = ? AND name = ?",
		user, name,
	).Scan(&current); err != nil {
		return 0, err
	}
	if current < minimum {
		current = minimum
	}
	next := current + 1

	if _, err := tx.ExecContext(ctx,
		"UPDATE sessions SET next_window_seq = ? WHERE user = ? AND name = ?",
		next, user, name,
	); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return current, nil
}

// RecordSessionDirectory records session directory.
func (s *Store) RecordSessionDirectory(ctx context.Context, path string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO session_directories (path, use_count, last_used)
		 VALUES (?, 1, datetime('now'))
		 ON CONFLICT(path) DO UPDATE SET
		   use_count = use_count + 1,
		   last_used = datetime('now')`,
		path,
	)
	return err
}

// ListFrequentDirectories lists frequent directories.
func (s *Store) ListFrequentDirectories(ctx context.Context, limit int) ([]string, error) {
	rows, err := s.db.QueryContext(ctx,
		"SELECT path FROM session_directories ORDER BY use_count DESC, last_used DESC LIMIT ?",
		limit,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	var dirs []string
	for rows.Next() {
		var path string
		if err := rows.Scan(&path); err != nil {
			return nil, err
		}
		dirs = append(dirs, path)
	}
	return dirs, rows.Err()
}

// Ping checks the shared SQLite pool without loading any session data.
func (s *Store) Ping(ctx context.Context) error {
	if s == nil || s.db == nil {
		return errors.New("store is unavailable")
	}
	return s.db.PingContext(ctx)
}

// Close closes value.
func (s *Store) Close() error {
	return s.db.Close()
}

func normalizeSessionOrderNames(names []string) ([]string, error) {
	if len(names) == 0 {
		return nil, errors.New("names are required")
	}
	return normalizeUniqueIDs(names, "session name is required", "session names must be unique")
}
