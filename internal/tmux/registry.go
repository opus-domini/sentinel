package tmux

import (
	"context"
	"log/slog"
	"sort"
	"strings"
	"sync"
)

// SessionUserStore persists multi-user tmux session ownership across restarts.
type SessionUserStore interface {
	SetSessionUser(ctx context.Context, session, user string) error
	DeleteSessionUser(ctx context.Context, session string) error
	ListSessionUsers(ctx context.Context) (map[string]string, error)
}

// SessionRegistry is the single domain-owned map from tmux session name to OS
// target account. Every write and every read passes through the target-user
// authorizer so narrowing allowed_users or disabling allow_root_target disarms
// persisted entries immediately.
type SessionRegistry struct {
	store        SessionUserStore
	validateUser func(string) error
	users        sync.Map // map[sessionName]string
}

// NewSessionRegistry creates a session-user registry backed by an optional
// store and target-user authorizer.
func NewSessionRegistry(store SessionUserStore, validateUser func(string) error) *SessionRegistry {
	return &SessionRegistry{
		store:        store,
		validateUser: validateUser,
	}
}

// Load populates the in-memory registry from persistent storage and optional
// extra mappings (such as pinned session presets). Any mapping rejected by the
// target-user policy is dropped and logged.
func (r *SessionRegistry) Load(ctx context.Context, extraUsers map[string]string) {
	if r == nil {
		return
	}
	if r.store != nil {
		if userMap, err := r.store.ListSessionUsers(ctx); err == nil {
			for session, user := range userMap {
				r.storeInMemory(session, user)
			}
		} else {
			slog.Warn("failed to load session users into registry", "err", err)
		}
	}
	for session, user := range extraUsers {
		// A pinned preset cannot take a name from a persisted owner.
		if r.User(session) == "" {
			r.storeInMemory(session, user)
		}
	}
}

// User returns the authorized OS user that owns session, or "" when the session
// runs under the default user or its mapping is rejected by policy.
func (r *SessionRegistry) User(session string) string {
	if r == nil {
		return ""
	}
	session = strings.TrimSpace(session)
	if session == "" {
		return ""
	}
	raw, ok := r.users.Load(session)
	if !ok {
		return ""
	}
	user, _ := raw.(string)
	user = strings.TrimSpace(user)
	if user == "" || !r.authorize(session, user) {
		return ""
	}
	return user
}

// KnownUsers returns the sorted set of unique authorized non-empty OS accounts
// currently present in the registry.
func (r *SessionRegistry) KnownUsers() []string {
	if r == nil {
		return nil
	}
	seen := make(map[string]struct{})
	r.users.Range(func(key, value any) bool {
		session, _ := key.(string)
		user := strings.TrimSpace(value.(string))
		if user != "" && r.authorize(session, user) {
			seen[user] = struct{}{}
		}
		return true
	})
	users := make([]string, 0, len(seen))
	for user := range seen {
		users = append(users, user)
	}
	sort.Strings(users)
	return users
}

// OtherSessionNames reserves names already routed to a different account
// and live names seen outside Sentinel. Probe each other server only once.
func (r *SessionRegistry) OtherSessionNames(ctx context.Context, user string, list func(context.Context, string) ([]Session, error)) (map[string]bool, error) {
	names := make(map[string]bool)
	if r != nil {
		r.users.Range(func(key, _ any) bool {
			name := key.(string)
			if owner := r.User(name); owner != "" && owner != user {
				names[name] = true
			}
			return true
		})
	}
	for _, other := range append([]string{""}, r.KnownUsers()...) {
		if other == user {
			continue
		}
		sessions, err := list(ctx, other)
		if err != nil {
			return nil, err
		}
		for _, session := range sessions {
			names[session.Name] = true
		}
	}
	return names, nil
}

// Register authorizes and records the OS account that owns session both in
// memory and in persistent storage.
func (r *SessionRegistry) Register(ctx context.Context, session, user string) {
	if r == nil {
		return
	}
	session = strings.TrimSpace(session)
	user = strings.TrimSpace(user)
	if session == "" || user == "" {
		return
	}
	if !r.authorize(session, user) {
		return
	}
	r.users.Store(session, user)
	if r.store != nil {
		if err := r.store.SetSessionUser(ctx, session, user); err != nil {
			slog.Warn("failed to persist session user mapping", "session", session, "target_user", user, "err", err)
		}
	}
}

// Unregister removes a session mapping from both memory and persistent storage.
func (r *SessionRegistry) Unregister(ctx context.Context, session string) {
	if r == nil {
		return
	}
	session = strings.TrimSpace(session)
	if session == "" {
		return
	}
	r.users.Delete(session)
	if r.store != nil {
		if err := r.store.DeleteSessionUser(ctx, session); err != nil {
			slog.Warn("failed to delete session user mapping", "session", session, "err", err)
		}
	}
}

// DeleteInMemory drops a session from memory without issuing an extra store
// write (used when a broader runtime-state cleanup already deletes the DB row).
func (r *SessionRegistry) DeleteInMemory(session string) {
	if r == nil {
		return
	}
	r.users.Delete(strings.TrimSpace(session))
}

// RenameInMemory moves an existing session mapping in memory after a rename
// (store.Rename handles the persistent session_users row atomically).
func (r *SessionRegistry) RenameInMemory(oldName, newName string) {
	if r == nil {
		return
	}
	oldName = strings.TrimSpace(oldName)
	newName = strings.TrimSpace(newName)
	if oldName == "" || newName == "" {
		return
	}
	raw, ok := r.users.LoadAndDelete(oldName)
	if !ok {
		return
	}
	user, _ := raw.(string)
	r.storeInMemory(newName, user)
}

// SeedInMemory inserts an entry directly in memory for tests simulating rows
// that predated a policy change.
func (r *SessionRegistry) SeedInMemory(session, user string) {
	if r == nil {
		return
	}
	r.users.Store(strings.TrimSpace(session), strings.TrimSpace(user))
}

func (r *SessionRegistry) storeInMemory(session, user string) {
	session = strings.TrimSpace(session)
	user = strings.TrimSpace(user)
	if session == "" || user == "" {
		return
	}
	if !r.authorize(session, user) {
		return
	}
	r.users.Store(session, user)
}

func (r *SessionRegistry) authorize(session, user string) bool {
	if r.validateUser == nil {
		return true
	}
	if err := r.validateUser(user); err != nil {
		slog.Warn("session user mapping rejected by target-user policy",
			"session", session, "target_user", user, "err", err)
		return false
	}
	return true
}
