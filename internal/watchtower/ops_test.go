package watchtower

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
)

func newOpsTestStore(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.New(filepath.Join(t.TempDir(), "watchtower-ops.db"))
	if err != nil {
		t.Fatalf("store.New: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func seedOpsSeenState(t *testing.T, st *store.Store) {
	t.Helper()
	ctx := context.Background()
	now := time.Now().UTC()
	if err := st.UpsertWatchtowerSession(ctx, store.WatchtowerSessionWrite{
		SessionName:       "dev",
		Attached:          1,
		Windows:           1,
		Panes:             1,
		ActivityAt:        now,
		LastPreview:       "output",
		LastPreviewAt:     now,
		LastPreviewPaneID: "%11",
		UnreadWindows:     1,
		UnreadPanes:       1,
		Rev:               1,
		UpdatedAt:         now,
	}); err != nil {
		t.Fatalf("UpsertWatchtowerSession: %v", err)
	}
	if err := st.UpsertWatchtowerWindow(ctx, store.WatchtowerWindowWrite{
		SessionName:      "dev",
		WindowIndex:      0,
		Name:             "main",
		Active:           true,
		WindowActivityAt: now,
		UnreadPanes:      1,
		HasUnread:        true,
		Rev:              1,
		UpdatedAt:        now,
	}); err != nil {
		t.Fatalf("UpsertWatchtowerWindow: %v", err)
	}
	if err := st.UpsertWatchtowerPane(ctx, store.WatchtowerPaneWrite{
		PaneID:         "%11",
		SessionName:    "dev",
		WindowIndex:    0,
		PaneIndex:      0,
		Title:          "shell",
		Active:         true,
		TTY:            "/dev/pts/11",
		CurrentPath:    "/tmp",
		StartCommand:   "zsh",
		CurrentCommand: "zsh",
		TailHash:       "hash",
		TailPreview:    "output",
		TailCapturedAt: now,
		Revision:       2,
		SeenRevision:   1,
		ChangedAt:      now,
		UpdatedAt:      now,
	}); err != nil {
		t.Fatalf("UpsertWatchtowerPane: %v", err)
	}
}

func TestRecordPresenceValidationAndPersistence(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	st := newOpsTestStore(t)

	invalidCases := []struct {
		name  string
		input PresenceInput
		msg   string
	}{
		{"empty_terminal", PresenceInput{SessionName: "dev"}, "terminalId is required"},
		{"invalid_session", PresenceInput{TerminalID: "t1", SessionName: "bad session!"}, "invalid session name"},
		{"invalid_window", PresenceInput{TerminalID: "t1", SessionName: "dev", WindowIndex: -2}, "windowIndex must be >= -1"},
		{"invalid_pane", PresenceInput{TerminalID: "t1", SessionName: "dev", PaneID: "11"}, "paneId must start with %"},
	}
	for _, tc := range invalidCases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			_, err := RecordPresence(ctx, st, tc.input)
			if !errors.Is(err, ErrInvalidInput) {
				t.Fatalf("RecordPresence() error = %v, want ErrInvalidInput", err)
			}
			if got := ValidationMessage(err); got != tc.msg {
				t.Fatalf("ValidationMessage() = %q, want %q", got, tc.msg)
			}
		})
	}

	expiresAt, err := RecordPresence(ctx, st, PresenceInput{
		TerminalID:  " term-1 ",
		SessionName: " dev ",
		WindowIndex: 0,
		PaneID:      " %11 ",
		Visible:     true,
		Focused:     true,
	})
	if err != nil {
		t.Fatalf("RecordPresence() valid error = %v", err)
	}
	if expiresAt.IsZero() {
		t.Fatal("expected non-zero expiresAt")
	}
	rows, err := st.ListWatchtowerPresenceBySession(ctx, "dev")
	if err != nil {
		t.Fatalf("ListWatchtowerPresenceBySession: %v", err)
	}
	if len(rows) != 1 || rows[0].TerminalID != "term-1" || rows[0].PaneID != "%11" {
		t.Fatalf("presence rows = %#v", rows)
	}
}

func TestValidateMarkSeen(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		input   MarkSeenInput
		wantErr bool
	}{
		{"valid_pane", MarkSeenInput{Session: "dev", Scope: "pane", PaneID: "%11"}, false},
		{"valid_window", MarkSeenInput{Session: "dev", Scope: "window", WindowIndex: 0}, false},
		{"valid_session", MarkSeenInput{Session: "dev", Scope: "session"}, false},
		{"invalid_session", MarkSeenInput{Session: "", Scope: "session"}, true},
		{"missing_scope", MarkSeenInput{Session: "dev", Scope: ""}, true},
		{"unknown_scope", MarkSeenInput{Session: "dev", Scope: "unknown"}, true},
		{"pane_missing_percent", MarkSeenInput{Session: "dev", Scope: "pane", PaneID: "11"}, true},
		{"window_negative", MarkSeenInput{Session: "dev", Scope: "window", WindowIndex: -1}, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			_, err := ValidateMarkSeen(tc.input)
			if tc.wantErr && !errors.Is(err, ErrInvalidInput) {
				t.Fatalf("ValidateMarkSeen() error = %v, want ErrInvalidInput", err)
			}
			if !tc.wantErr && err != nil {
				t.Fatalf("ValidateMarkSeen() unexpected error = %v", err)
			}
		})
	}
}

func TestMarkSeenScopesAndEventPublishing(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct {
		name  string
		input MarkSeenInput
	}{
		{"pane", MarkSeenInput{Session: "dev", Scope: "pane", PaneID: "%11"}},
		{"window", MarkSeenInput{Session: "dev", Scope: "window", WindowIndex: 0}},
		{"session", MarkSeenInput{Session: "dev", Scope: "session"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			st := newOpsTestStore(t)
			seedOpsSeenState(t, st)

			var published []struct {
				typ     string
				payload map[string]any
			}
			res, err := MarkSeen(ctx, st, func(eventType string, payload map[string]any) {
				published = append(published, struct {
					typ     string
					payload map[string]any
				}{typ: eventType, payload: payload})
			}, tc.input)
			if err != nil {
				t.Fatalf("MarkSeen() error = %v", err)
			}
			if !res.Acked {
				t.Fatal("MarkSeen() acked = false, want true")
			}
			if len(published) != 2 {
				t.Fatalf("published events = %d, want 2", len(published))
			}
			if published[0].typ != events.TypeTmuxInspector || published[1].typ != events.TypeTmuxSessions {
				t.Fatalf("published event types = %q, %q", published[0].typ, published[1].typ)
			}
			if len(res.SessionPatches) != 1 || len(res.InspectorPatches) != 1 {
				t.Fatalf("patches = (%d, %d), want (1, 1)", len(res.SessionPatches), len(res.InspectorPatches))
			}
		})
	}
}

func TestCollectActivityPatchesMissingSession(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	st := newOpsTestStore(t)

	sessionPatches, inspectorPatches := CollectActivityPatches(ctx, st, []store.WatchtowerSessionScope{{SessionName: "nonexistent"}})
	if len(sessionPatches) != 0 {
		t.Fatalf("sessionPatches = %d, want 0", len(sessionPatches))
	}
	if len(inspectorPatches) != 1 {
		t.Fatalf("inspectorPatches = %d, want 1", len(inspectorPatches))
	}
}

func TestReconcileManagedWindowsUpdatesIndexAndPrunesMissing(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	st := newOpsTestStore(t)

	kept, err := st.CreateManagedTmuxWindow(ctx, store.ManagedTmuxWindowWrite{
		SessionName:     "dev",
		LauncherID:      "l1",
		LauncherName:    "Shell",
		Icon:            "terminal",
		Command:         "zsh",
		CwdMode:         "session",
		WindowName:      "Shell",
		TmuxWindowID:    "@1",
		LastWindowIndex: 0,
	})
	if err != nil {
		t.Fatalf("CreateManagedTmuxWindow keep: %v", err)
	}
	if _, err := st.CreateManagedTmuxWindow(ctx, store.ManagedTmuxWindowWrite{
		SessionName:     "dev",
		LauncherID:      "l2",
		LauncherName:    "Logs",
		Icon:            "file-text",
		Command:         "tail",
		CwdMode:         "session",
		WindowName:      "Logs",
		TmuxWindowID:    "@2",
		LastWindowIndex: 1,
	}); err != nil {
		t.Fatalf("CreateManagedTmuxWindow stale: %v", err)
	}

	reconciled, err := ReconcileManagedWindows(ctx, st, "", "dev", []tmux.Window{
		{ID: "@1", Index: 3, Name: "Shell"},
	})
	if err != nil {
		t.Fatalf("ReconcileManagedWindows: %v", err)
	}
	if len(reconciled) != 1 || reconciled[0].ID != kept.ID || reconciled[0].LastWindowIndex != 3 {
		t.Fatalf("reconciled = %#v", reconciled)
	}

	persisted, err := st.ListManagedTmuxWindowsBySession(ctx, "dev")
	if err != nil {
		t.Fatalf("ListManagedTmuxWindowsBySession: %v", err)
	}
	if len(persisted) != 1 || persisted[0].ID != kept.ID || persisted[0].LastWindowIndex != 3 {
		t.Fatalf("persisted = %#v", persisted)
	}
}

func TestSeenAndPresenceRespectSessionOwner(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	st := newOpsTestStore(t)
	for _, user := range []string{"", "alice", "bob"} {
		if err := st.UpsertWatchtowerSession(ctx, store.WatchtowerSessionWrite{SessionName: "dev", User: user, Windows: 1, Panes: 1, UnreadPanes: 1, UnreadWindows: 1}); err != nil {
			t.Fatal(err)
		}
		if err := st.UpsertWatchtowerWindow(ctx, store.WatchtowerWindowWrite{SessionName: "dev", User: user, WindowIndex: 0, UnreadPanes: 1, HasUnread: true}); err != nil {
			t.Fatal(err)
		}
		if err := st.UpsertWatchtowerPane(ctx, store.WatchtowerPaneWrite{SessionName: "dev", PaneID: qualifyPaneID(user, "%0"), Revision: 2}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := RecordPresence(ctx, st, PresenceInput{TerminalID: "alice-term", User: "alice", SessionName: "dev", PaneID: "%0", Visible: true, Focused: true}); err != nil {
		t.Fatal(err)
	}
	presence, err := st.ListWatchtowerPresenceBySession(ctx, "dev")
	if err != nil || len(presence) != 1 || presence[0].PaneID != "alice:%0" {
		t.Fatalf("presence=%+v err=%v", presence, err)
	}
	for _, tc := range []struct{ user, scope string }{{"alice", "pane"}, {"bob", "window"}, {"", "session"}} {
		result, err := MarkSeen(ctx, st, nil, MarkSeenInput{User: tc.user, Session: "dev", Scope: tc.scope, PaneID: "%0"})
		if err != nil || !result.Acked || len(result.InspectorPatches) != 1 || result.InspectorPatches[0]["user"] != tc.user {
			t.Fatalf("ack=%+v err=%v", result, err)
		}
		live, err := st.GetWatchtowerSessionForUser(ctx, tc.user, "dev")
		if err != nil || live.UnreadPanes != 0 {
			t.Fatalf("owner=%q unread=%d err=%v", tc.user, live.UnreadPanes, err)
		}
		if tc.user != "" {
			untouched, err := st.GetWatchtowerSessionForUser(ctx, "", "dev")
			if err != nil || untouched.UnreadPanes != 1 {
				t.Fatalf("foreign ack reached default user %+v, %v", untouched, err)
			}
		}
	}
}
