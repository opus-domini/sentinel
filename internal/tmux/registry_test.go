package tmux

import (
	"context"
	"errors"
	"slices"
	"testing"
)

type stubSessionUserStore struct {
	rows map[string]string
}

func (s *stubSessionUserStore) SetSessionUser(_ context.Context, session, user string) error {
	if s.rows == nil {
		s.rows = make(map[string]string)
	}
	s.rows[session] = user
	return nil
}

func (s *stubSessionUserStore) DeleteSessionUser(_ context.Context, session string) error {
	delete(s.rows, session)
	return nil
}

func (s *stubSessionUserStore) ListSessionUsers(_ context.Context) (map[string]string, error) {
	out := make(map[string]string, len(s.rows))
	for k, v := range s.rows {
		out[k] = v
	}
	return out, nil
}

func TestSessionRegistryEnforcesPolicyOnWriteAndRead(t *testing.T) {
	t.Parallel()

	allowed := map[string]bool{"deploy": true, "postgres": true}
	st := &stubSessionUserStore{
		rows: map[string]string{
			"api":   "deploy",
			"db":    "postgres",
			"rogue": "root",
		},
	}
	reg := NewSessionRegistry(st, func(user string) error {
		if !allowed[user] {
			return errors.New("not allowed")
		}
		return nil
	})
	reg.Load(context.Background(), map[string]string{
		"preset": "postgres",
		"api":    "postgres",
		"denied": "root",
	})

	if got := reg.User("api"); got != "deploy" {
		t.Fatalf("User(api) = %q, want deploy", got)
	}
	if got := reg.User("rogue"); got != "" {
		t.Fatalf("User(rogue) = %q, want empty", got)
	}
	if got := reg.User("denied"); got != "" {
		t.Fatalf("User(denied) = %q, want empty", got)
	}
	if want := []string{"deploy", "postgres"}; !slices.Equal(reg.KnownUsers(), want) {
		t.Fatalf("KnownUsers() = %v, want %v", reg.KnownUsers(), want)
	}

	// Narrow policy: cached mapping for postgres must immediately stop resolving.
	delete(allowed, "postgres")
	if got := reg.User("db"); got != "" {
		t.Fatalf("User(db) after policy narrowing = %q, want empty", got)
	}
	if want := []string{"deploy"}; !slices.Equal(reg.KnownUsers(), want) {
		t.Fatalf("KnownUsers() after policy narrowing = %v, want %v", reg.KnownUsers(), want)
	}

	reg.RenameInMemory("api", "api-v2")
	if got := reg.User("api"); got != "" {
		t.Fatalf("User(api) after rename = %q, want empty", got)
	}
	if got := reg.User("api-v2"); got != "deploy" {
		t.Fatalf("User(api-v2) after rename = %q, want deploy", got)
	}

	reg.Unregister(context.Background(), "api-v2")
	if got := reg.User("api-v2"); got != "" {
		t.Fatalf("User(api-v2) after unregister = %q, want empty", got)
	}
}
