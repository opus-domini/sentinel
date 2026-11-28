package api

import (
	"context"
	"testing"

	"github.com/opus-domini/sentinel/internal/security"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
)

func loadPresetSessionUsers(ctx context.Context, t *testing.T, st *store.Store, reg *tmux.SessionRegistry) {
	t.Helper()
	presets, err := st.ListSessionPresets(ctx)
	if err != nil {
		t.Fatalf("ListSessionPresets: %v", err)
	}
	presetUsers := make(map[string]string, len(presets))
	for _, p := range presets {
		if p.User != "" {
			presetUsers[p.Name] = p.User
		}
	}
	reg.Load(ctx, presetUsers)
}

func TestPopulateSessionUsersFromPresets(t *testing.T) {
	t.Parallel()

	h, st := newTestHandler(t, nil)
	h.guard = security.NewWithMultiUser("", nil, security.CookieSecureAuto, security.MultiUserConfig{
		SystemUsers: []string{"deploy", "postgres"},
	})
	ctx := context.Background()
	if err := st.SetSessionUser(ctx, "api", "deploy"); err != nil {
		t.Fatalf("SetSessionUser: %v", err)
	}
	if _, err := st.CreateSessionPreset(ctx, store.SessionPresetWrite{
		Name: "preset-api",
		Cwd:  "/srv/preset",
		Icon: "server",
		User: "postgres",
	}); err != nil {
		t.Fatalf("CreateSessionPreset: %v", err)
	}

	loadPresetSessionUsers(ctx, t, st, h.sessions)
	if got := h.sessions.User("api"); got != "deploy" {
		t.Fatalf("sessions.User(api) = %q, want deploy", got)
	}
	if got := h.sessions.User("preset-api"); got != "postgres" {
		t.Fatalf("sessions.User(preset-api) = %q, want postgres", got)
	}
}

// Narrowing allowed_users (or turning off allow_root_target) and restarting is
// the flow the Settings UI prescribes, so rows persisted under the old policy
// must not be promoted back into executable capabilities at boot.
func TestPopulateSessionUsersDropsMappingsThePolicyRejects(t *testing.T) {
	t.Parallel()

	h, st := newTestHandler(t, nil)
	h.guard = security.NewWithMultiUser("", nil, security.CookieSecureAuto, security.MultiUserConfig{
		AllowedUsers: []string{"deploy"},
		SystemUsers:  []string{"deploy", "postgres", "root"},
	})
	ctx := context.Background()
	if err := st.SetSessionUser(ctx, "api", "deploy"); err != nil {
		t.Fatalf("SetSessionUser(api): %v", err)
	}
	if err := st.SetSessionUser(ctx, "db", "postgres"); err != nil {
		t.Fatalf("SetSessionUser(db): %v", err)
	}
	if _, err := st.CreateSessionPreset(ctx, store.SessionPresetWrite{
		Name: "rooted",
		Cwd:  "/root",
		Icon: "server",
		User: "root",
	}); err != nil {
		t.Fatalf("CreateSessionPreset: %v", err)
	}

	loadPresetSessionUsers(ctx, t, st, h.sessions)

	if got := h.sessions.User("api"); got != "deploy" {
		t.Fatalf("sessions.User(api) = %q, want deploy", got)
	}
	if got := h.sessions.User("db"); got != "" {
		t.Fatalf("sessions.User(db) = %q, want empty (postgres is off the allowlist)", got)
	}
	if got := h.sessions.User("rooted"); got != "" {
		t.Fatalf("sessions.User(rooted) = %q, want empty (root is off the allowlist)", got)
	}
	// A dropped mapping must not leak into the probe fallback either.
	for _, user := range h.sessions.KnownUsers() {
		if user != "deploy" {
			t.Fatalf("KnownUsers = %#v, want only [deploy]", h.sessions.KnownUsers())
		}
	}
}

// tmuxForSession is where a stored name becomes a command runner, so it is the
// point that must refuse a mapping the policy no longer permits.
func TestTmuxForSessionRefusesMappingThePolicyRejects(t *testing.T) {
	t.Parallel()

	h, _ := newTestHandler(t, &mockTmux{})
	h.guard = security.NewWithMultiUser("", nil, security.CookieSecureAuto, security.MultiUserConfig{
		AllowedUsers: []string{"deploy"},
		SystemUsers:  []string{"deploy", "postgres"},
	})
	// Simulate a row that predates the allowlist being narrowed.
	h.sessions.SeedInMemory("db", "postgres")

	svc := h.tmuxForSession(context.Background(), "db")
	if wrapped, ok := svc.(tmux.Service); ok && wrapped.User != "" {
		t.Fatalf("tmuxForSession returned a service for %q, want the default service", wrapped.User)
	}
}
