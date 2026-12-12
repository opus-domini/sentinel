package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/opus-domini/sentinel/internal/security"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
)

func targetWindows(_ context.Context, session string) ([]tmux.Window, error) {
	return []tmux.Window{{ID: "@9", Runtime: "1/1/$1", Session: session, Index: 1}}, nil
}

func TestWindowTargetSurvivesReorder(t *testing.T) {
	t.Parallel()
	identity := tmux.SessionIdentity("", "1/1/$1")
	for _, tc := range []struct {
		id, identity string
		status       int
	}{
		{"@9", identity, 204}, {"@9", tmux.SessionIdentity("other", "1/1/$1"), 409}, {"@9", tmux.SessionIdentity("", "2/2/$1"), 409}, {"@9", tmux.SessionIdentity("", "1/1/$2"), 409}, {"@17", identity, 409}, {"@09", identity, 400}, {"", identity, 400}, {"@9", "", 400}, {"not-an-id", identity, 400},
	} {
		windows := []tmux.Window{{ID: "@9", Runtime: "1/1/$1", Session: "dev", Index: 0}, {ID: "@5", Runtime: "1/1/$1", Session: "dev", Index: 1}}
		killed := ""
		h, _ := newTestHandler(t, &mockTmux{
			listWindowsFn: func(context.Context, string) ([]tmux.Window, error) {
				windows[0].Index, windows[1].Index = 1, 0
				return windows, nil
			},
			killWindowFn: func(_ context.Context, w tmux.Window) error {
				windows[0].Index, windows[1].Index = 0, 1
				killed = w.ID
				return nil
			},
		})
		r := httptest.NewRequest(http.MethodPost, "/api/tmux/sessions/dev/kill-window", strings.NewReader(fmt.Sprintf(`{"tmuxWindowId":%q,"sessionIdentity":%q}`, tc.id, tc.identity)))
		r.SetPathValue("session", "dev")
		w := httptest.NewRecorder()
		h.killWindow(w, r)
		if w.Code != tc.status || (tc.status == 204 && killed != "@9") || (tc.status != 204 && killed != "") {
			t.Fatalf("id=%s status=%d want %d, killed=%q", tc.id, w.Code, tc.status, killed)
		}
	}
}

func TestLiveSessionMembership(t *testing.T) {
	t.Parallel()
	live := []tmux.Session{{Name: "dev", ID: "$1", Runtime: "1/1/$1", Attached: 1, Windows: 2}}
	var failure error
	h, st := newTestHandler(t, &mockTmux{listSessionsFn: func(context.Context) ([]tmux.Session, error) { return live, failure }})
	ctx := context.Background()
	if err := st.UpsertWatchtowerSession(ctx, store.WatchtowerSessionWrite{SessionName: "dev", Windows: 1}); err != nil {
		t.Fatal(err)
	}
	snapshot := h.loadEnrichedSessions(ctx)
	if len(snapshot.Sessions) != 1 || snapshot.Sessions[0].Windows != 2 || snapshot.Sessions[0].Attached != 1 || snapshot.Sessions[0].SessionIdentity == "" {
		t.Fatal("live membership was not authoritative")
	}
	live = nil
	failure = fmt.Errorf("offline")
	snapshot = h.loadEnrichedSessions(ctx)
	if len(snapshot.Sessions) != 1 || !snapshot.Sessions[0].Degraded || len(snapshot.UnavailableUsers) != 1 {
		t.Fatal("missing degraded membership")
	}
	failure = nil
	if len(h.loadEnrichedSessions(ctx).Sessions) != 0 {
		t.Fatal("confirmed empty list resurrected a session")
	}
}

func TestStaleSessionNeverMutatesReplacement(t *testing.T) {
	t.Parallel()
	calls := 0
	h, _ := newTestHandler(t, &mockTmux{
		killSessionFn:   func(context.Context, string) error { calls++; return nil },
		renameSessionFn: func(context.Context, string, string) error { calls++; return nil },
		newWindowFn: func(context.Context, string) (tmux.NewWindowResult, error) {
			calls++
			return tmux.NewWindowResult{}, nil
		},
	})
	for _, tc := range []struct {
		method, body string
		handle       http.HandlerFunc
	}{
		{http.MethodDelete, `{"sessionIdentity":"%s"}`, h.deleteSession},
		{http.MethodPatch, `{"sessionIdentity":"%s","newName":"next"}`, h.renameSession},
		{http.MethodPost, `{"sessionIdentity":"%s"}`, h.newWindow},
	} {
		for _, identity := range []string{tmux.SessionIdentity("", "2/2/$1"), tmux.SessionIdentity("alice", "1/1/$1")} {
			r := httptest.NewRequest(tc.method, "/api/tmux/sessions/dev", strings.NewReader(fmt.Sprintf(tc.body, identity)))
			r.SetPathValue("session", "dev")
			w := httptest.NewRecorder()
			tc.handle(w, r)
			if w.Code != http.StatusConflict || calls != 0 {
				t.Fatalf("status=%d, mutations=%d", w.Code, calls)
			}
		}
	}
}

func TestLiveSessionUsesOnlyOwnerMetadata(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	h, st := newTestHandler(t, &mockTmux{listSessionsFn: func(context.Context) ([]tmux.Session, error) {
		return []tmux.Session{{Name: "dev", ID: "$1", Runtime: "1/1/$1", Windows: 1}}, nil
	}})
	if err := st.UpsertSessionForUser(ctx, "alice", "dev", "old", "foreign"); err != nil {
		t.Fatal(err)
	}
	if err := st.UpsertWatchtowerSession(ctx, store.WatchtowerSessionWrite{User: "alice", SessionName: "old", LastPreview: "unavailable"}); err != nil {
		t.Fatal(err)
	}
	rows := h.loadEnrichedSessions(ctx).Sessions
	if len(rows) != 1 || rows[0].Name != "dev" || rows[0].LastContent != "" || rows[0].Hash == "old" {
		t.Fatalf("unexpected projection %+v", rows)
	}
}

func TestCrossAccountSessionNames(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	missing := func(context.Context, string) (tmux.Session, error) {
		return tmux.Session{}, &tmux.Error{Kind: tmux.ErrKindSessionNotFound}
	}
	h, st := newTestHandler(t, &mockTmux{getSessionFn: missing})
	h.guard = security.NewWithMultiUser("", nil, security.CookieSecureAuto, security.MultiUserConfig{
		SystemUsers: []string{"alice", "bob"},
	})
	h.sessions.Register(ctx, "dev", "alice")
	alice := &mockTmux{
		getSessionFn: missing,
		listSessionsFn: func(context.Context) ([]tmux.Session, error) {
			return []tmux.Session{{Name: "dev"}, {Name: "dev-2"}}, nil
		},
	}
	var created []string
	bob := &mockTmux{
		createSessionFn: func(_ context.Context, name, _ string) error {
			for _, prev := range created {
				if prev == name {
					return &tmux.Error{Kind: tmux.ErrKindSessionExists}
				}
			}
			created = append(created, name)
			return nil
		},
		renameSessionFn: func(context.Context, string, string) error {
			t.Fatal("renamed over a different account")
			return nil
		},
	}
	h.tmuxAsUser = func(user string) tmuxService {
		switch user {
		case "alice":
			return alice
		case "bob":
			return bob
		default:
			t.Fatalf("unexpected account %q", user)
			return nil
		}
	}

	w := httptest.NewRecorder()
	h.createSession(w, httptest.NewRequest(http.MethodPost, "/api/tmux/sessions", strings.NewReader(`{"name":"dev","user":"bob","cwd":"/srv/dev"}`)))
	if w.Code != http.StatusCreated || len(created) != 1 || created[0] != "dev-1" {
		t.Fatalf("create status=%d created=%v", w.Code, created)
	}

	launcher, err := st.CreateSessionLauncher(ctx, store.SessionLauncherWrite{Name: "dev", User: "bob", Cwd: "/srv/dev", Icon: "server"})
	if err != nil {
		t.Fatal(err)
	}
	w = httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/tmux/session-launchers/"+launcher.ID+"/launch", nil)
	request.SetPathValue("launcher", launcher.ID)
	h.launchSessionLauncher(w, request)
	if w.Code != http.StatusOK || len(created) != 2 || created[1] != "dev-3" {
		t.Fatalf("launch status=%d created=%v", w.Code, created)
	}
	for _, name := range []string{"dev", "dev-2"} {
		w = httptest.NewRecorder()
		body := fmt.Sprintf(`{"newName":%q,"sessionIdentity":%q}`, name, tmux.SessionIdentity("bob", "1/1/$1"))
		request = httptest.NewRequest(http.MethodPatch, "/api/tmux/sessions/dev-1", strings.NewReader(body))
		request.SetPathValue("session", "dev-1")
		h.renameSession(w, request)
		if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), string(tmux.ErrKindSessionExists)) {
			t.Fatalf("rename to %q returned %d %s", name, w.Code, w.Body.String())
		}
	}
	if _, err = st.CreateSessionPreset(ctx, store.SessionPresetWrite{Name: "dev", User: "bob", Cwd: "/srv/dev", Icon: "server"}); err != nil {
		t.Fatal(err)
	}
	w = httptest.NewRecorder()
	request = httptest.NewRequest(http.MethodPost, "/api/tmux/session-presets/dev/launch", nil)
	request.SetPathValue("preset", "dev")
	h.launchSessionPreset(w, request)
	if w.Code != http.StatusConflict || len(created) != 2 {
		t.Fatalf("preset status=%d created=%v", w.Code, created)
	}

	saved, err := st.ListSessionUsers(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for name, user := range map[string]string{"dev": "alice", "dev-1": "bob", "dev-3": "bob"} {
		if saved[name] != user || h.sessions.User(name) != user {
			t.Fatalf("owner of %s changed, saved=%v active=%s", name, saved, h.sessions.User(name))
		}
	}
}

func TestSessionMutationPreservesAnotherOwnersPreset(t *testing.T) {
	t.Parallel()
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		t.Run(method, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			missing := func(context.Context, string) (tmux.Session, error) {
				return tmux.Session{}, &tmux.Error{Kind: tmux.ErrKindSessionNotFound}
			}
			h, st := newTestHandler(t, &mockTmux{getSessionFn: missing})
			h.guard = security.NewWithMultiUser("", nil, security.CookieSecureAuto, security.MultiUserConfig{SystemUsers: []string{"alice", "bob"}})
			h.sessions.Register(ctx, "dev", "alice")
			h.tmuxAsUser = func(user string) tmuxService {
				if user != "alice" {
					t.Fatalf("wrong account %q", user)
				}
				return &mockTmux{}
			}
			if _, err := st.CreateSessionPreset(ctx, store.SessionPresetWrite{Name: "dev", User: "bob", Cwd: "/srv/dev", Icon: "server"}); err != nil {
				t.Fatal(err)
			}
			body := `{"sessionIdentity":"` + tmux.SessionIdentity("alice", "1/1/$1") + `"`
			if method == http.MethodPatch {
				body += `,"newName":"work"`
			}
			w := httptest.NewRecorder()
			request := httptest.NewRequest(method, "/api/tmux/sessions/dev", strings.NewReader(body+"}"))
			request.SetPathValue("session", "dev")
			if method == http.MethodPatch {
				h.renameSession(w, request)
			} else {
				h.deleteSession(w, request)
			}
			if w.Code != map[string]int{http.MethodPatch: http.StatusOK, http.MethodDelete: http.StatusNoContent}[method] {
				t.Fatalf("status=%d: %s", w.Code, w.Body.String())
			}
			preset, err := st.GetSessionPreset(ctx, "dev")
			if err != nil || preset.User != "bob" {
				t.Fatalf("other user's preset changed: %+v err=%v", preset, err)
			}
		})
	}
}
