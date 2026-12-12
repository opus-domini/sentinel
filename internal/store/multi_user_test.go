package store

import (
	"context"
	"testing"
)

func TestSessionPresetUserField(t *testing.T) {
	t.Parallel()

	const targetUser = "postgres"
	st := newTestStore(t)
	ctx := context.Background()

	// Create preset with user field.
	preset, err := st.CreateSessionPreset(ctx, SessionPresetWrite{
		Name: "db-work",
		Cwd:  "/var/lib/postgres",
		Icon: "database",
		User: targetUser,
	})
	if err != nil {
		t.Fatalf("CreateSessionPreset: %v", err)
	}
	if preset.User != targetUser {
		t.Errorf("User = %q, want %s", preset.User, targetUser)
	}

	// List and verify.
	presets, err := st.ListSessionPresets(ctx)
	if err != nil {
		t.Fatalf("ListSessionPresets: %v", err)
	}
	if len(presets) != 1 {
		t.Fatalf("len(presets) = %d, want 1", len(presets))
	}
	if presets[0].User != targetUser {
		t.Errorf("listed preset User = %q, want %s", presets[0].User, targetUser)
	}

	// Update user.
	updated, err := st.UpdateSessionPreset(ctx, "db-work", SessionPresetWrite{
		Name: "db-work",
		Cwd:  "/var/lib/postgres",
		Icon: "database",
		User: "deploy",
	})
	if err != nil {
		t.Fatalf("UpdateSessionPreset: %v", err)
	}
	if updated.User != "deploy" {
		t.Errorf("updated User = %q, want deploy", updated.User)
	}
}

func TestSessionPresetEmptyUser(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	preset, err := st.CreateSessionPreset(ctx, SessionPresetWrite{
		Name: "default",
		Cwd:  "/home/user",
		Icon: "terminal",
	})
	if err != nil {
		t.Fatalf("CreateSessionPreset: %v", err)
	}
	if preset.User != "" {
		t.Errorf("User = %q, want empty", preset.User)
	}
}

func TestTmuxLauncherUserModeFields(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	// Create launcher with user mode.
	launcher, err := st.CreateTmuxLauncher(ctx, TmuxLauncherWrite{
		Name:      "pg-shell",
		Icon:      "database",
		Command:   "psql",
		CwdMode:   TmuxLauncherCwdModeSession,
		UserMode:  TmuxLauncherUserModeFixed,
		UserValue: "postgres",
	})
	if err != nil {
		t.Fatalf("CreateTmuxLauncher: %v", err)
	}
	if launcher.UserMode != TmuxLauncherUserModeFixed {
		t.Errorf("UserMode = %q, want %q", launcher.UserMode, TmuxLauncherUserModeFixed)
	}
	if launcher.UserValue != "postgres" {
		t.Errorf("UserValue = %q, want postgres", launcher.UserValue)
	}

	// List and verify.
	launchers, err := st.ListTmuxLaunchers(ctx)
	if err != nil {
		t.Fatalf("ListTmuxLaunchers: %v", err)
	}
	if len(launchers) != 1 {
		t.Fatalf("len(launchers) = %d, want 1", len(launchers))
	}
	if launchers[0].UserMode != TmuxLauncherUserModeFixed {
		t.Errorf("listed launcher UserMode = %q, want %q", launchers[0].UserMode, TmuxLauncherUserModeFixed)
	}
	if launchers[0].UserValue != "postgres" {
		t.Errorf("listed launcher UserValue = %q, want postgres", launchers[0].UserValue)
	}

	// Update to session mode.
	updated, err := st.UpdateTmuxLauncher(ctx, launcher.ID, TmuxLauncherWrite{
		Name:     "pg-shell",
		Icon:     "database",
		Command:  "psql",
		CwdMode:  TmuxLauncherCwdModeSession,
		UserMode: TmuxLauncherUserModeSession,
	})
	if err != nil {
		t.Fatalf("UpdateTmuxLauncher: %v", err)
	}
	if updated.UserMode != TmuxLauncherUserModeSession {
		t.Errorf("updated UserMode = %q, want %q", updated.UserMode, TmuxLauncherUserModeSession)
	}
	if updated.UserValue != "" {
		t.Errorf("updated UserValue = %q, want empty", updated.UserValue)
	}
}

func TestTmuxLauncherDefaultUserMode(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	// Omitting user mode should default to "session".
	launcher, err := st.CreateTmuxLauncher(ctx, TmuxLauncherWrite{
		Name:    "shell",
		Icon:    "terminal",
		CwdMode: TmuxLauncherCwdModeSession,
	})
	if err != nil {
		t.Fatalf("CreateTmuxLauncher: %v", err)
	}
	if launcher.UserMode != TmuxLauncherUserModeSession {
		t.Errorf("UserMode = %q, want %q", launcher.UserMode, TmuxLauncherUserModeSession)
	}
}

func TestTmuxLauncherInvalidUserMode(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	_, err := st.CreateTmuxLauncher(ctx, TmuxLauncherWrite{
		Name:     "bad",
		Icon:     "terminal",
		CwdMode:  TmuxLauncherCwdModeSession,
		UserMode: "invalid",
	})
	if err == nil {
		t.Fatal("expected error for invalid user mode")
	}
}

func TestTmuxLauncherFixedUserRequiresUserValue(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	_, err := st.CreateTmuxLauncher(ctx, TmuxLauncherWrite{
		Name:     "bad",
		Icon:     "terminal",
		CwdMode:  TmuxLauncherCwdModeSession,
		UserMode: TmuxLauncherUserModeFixed,
	})
	if err == nil {
		t.Fatal("expected error for missing fixed user")
	}
}

func TestMultiUserSessionMetaIsolation(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	if err := st.UpsertSessionForUser(ctx, "", "dev", "hash-default", "default content"); err != nil {
		t.Fatalf("UpsertSessionForUser default: %v", err)
	}
	if err := st.UpsertSessionForUser(ctx, "alice", "dev", "hash-alice", "alice content"); err != nil {
		t.Fatalf("UpsertSessionForUser alice: %v", err)
	}
	if err := st.SetIconForUser(ctx, "alice", "dev", "database"); err != nil {
		t.Fatalf("SetIconForUser alice: %v", err)
	}

	defaultSessions, err := st.GetSessionsByUser(ctx, "")
	if err != nil {
		t.Fatalf("GetSessionsByUser default: %v", err)
	}
	aliceSessions, err := st.GetSessionsByUser(ctx, "alice")
	if err != nil {
		t.Fatalf("GetSessionsByUser alice: %v", err)
	}
	if defaultSessions["dev"].Hash != "hash-default" || defaultSessions["dev"].Icon != "" {
		t.Fatalf("default session meta = %+v", defaultSessions["dev"])
	}
	if aliceSessions["dev"].Hash != "hash-alice" || aliceSessions["dev"].Icon != "database" {
		t.Fatalf("alice session meta = %+v", aliceSessions["dev"])
	}
}

func TestMultiUserWatchtowerProjectionIsolation(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	seedProjection := func(user, winName, paneID, preview string, rev int64) {
		t.Helper()
		err := st.WriteWatchtowerSessionProjection(ctx, WatchtowerSessionProjection{
			Session: WatchtowerSessionWrite{
				User:        user,
				SessionName: "dev",
				Windows:     1,
				Panes:       1,
				LastPreview: preview,
				Rev:         rev,
			},
			Windows: []WatchtowerWindowWrite{{
				User:         user,
				SessionName:  "dev",
				TmuxWindowID: "@1",
				WindowIndex:  0,
				Name:         winName,
				Active:       true,
				Rev:          rev,
			}},
			Panes: []WatchtowerPaneWrite{{
				PaneID:      paneID,
				SessionName: "dev",
				WindowIndex: 0,
				PaneIndex:   0,
				TailPreview: preview,
				Revision:    1,
			}},
			ActivePaneIDs:       []string{paneID},
			ActiveWindowIndices: []int{0},
		})
		if err != nil {
			t.Fatalf("WriteWatchtowerSessionProjection(%q): %v", user, err)
		}
	}

	seedProjection("", "default-win", "%1", "default preview", 1)
	seedProjection("alice", "alice-win", "alice:%1", "alice preview", 2)

	defaultWT, err := st.GetWatchtowerSessionForUser(ctx, "", "dev")
	if err != nil {
		t.Fatalf("GetWatchtowerSessionForUser default: %v", err)
	}
	aliceWT, err := st.GetWatchtowerSessionForUser(ctx, "alice", "dev")
	if err != nil {
		t.Fatalf("GetWatchtowerSessionForUser alice: %v", err)
	}
	if defaultWT.LastPreview != "default preview" || aliceWT.LastPreview != "alice preview" {
		t.Fatalf("watchtower sessions collided: default=%+v alice=%+v", defaultWT, aliceWT)
	}

	defaultWins, err := st.ListWatchtowerWindowsForUser(ctx, "", "dev")
	if err != nil || len(defaultWins) != 1 || defaultWins[0].Name != "default-win" {
		t.Fatalf("default windows = %+v, err=%v", defaultWins, err)
	}
	aliceWins, err := st.ListWatchtowerWindowsForUser(ctx, "alice", "dev")
	if err != nil || len(aliceWins) != 1 || aliceWins[0].Name != "alice-win" {
		t.Fatalf("alice windows = %+v, err=%v", aliceWins, err)
	}

	defaultPanes, err := st.ListWatchtowerPanesForUser(ctx, "", "dev")
	if err != nil || len(defaultPanes) != 1 || defaultPanes[0].PaneID != "%1" {
		t.Fatalf("default panes = %+v, err=%v", defaultPanes, err)
	}
	alicePanes, err := st.ListWatchtowerPanesForUser(ctx, "alice", "dev")
	if err != nil || len(alicePanes) != 1 || alicePanes[0].PaneID != "alice:%1" {
		t.Fatalf("alice panes = %+v, err=%v", alicePanes, err)
	}

	if _, err := st.PurgeWatchtowerSessionsByScope(ctx, []WatchtowerSessionScope{{User: "", SessionName: "dev"}}, nil); err != nil {
		t.Fatalf("PurgeWatchtowerSessionsByScope: %v", err)
	}
	if _, err := st.GetWatchtowerSessionForUser(ctx, "alice", "dev"); err == nil {
		t.Fatal("alice watchtower session should have been purged")
	}
	if _, err := st.GetWatchtowerSessionForUser(ctx, "", "dev"); err != nil {
		t.Fatalf("default watchtower session was unexpectedly purged: %v", err)
	}
}

func TestMultiUserManagedWindowIsolation(t *testing.T) {
	t.Parallel()

	st := newTestStore(t)
	ctx := context.Background()

	mwDefault, err := st.CreateManagedTmuxWindow(ctx, ManagedTmuxWindowWrite{
		User:            "",
		SessionName:     "dev",
		Icon:            "terminal",
		WindowName:      "Shell",
		TmuxWindowID:    "@1",
		LastWindowIndex: 0,
	})
	if err != nil {
		t.Fatalf("CreateManagedTmuxWindow default: %v", err)
	}
	mwAlice, err := st.CreateManagedTmuxWindow(ctx, ManagedTmuxWindowWrite{
		User:            "alice",
		SessionName:     "dev",
		Icon:            "database",
		WindowName:      "DB",
		UserMode:        TmuxLauncherUserModeFixed,
		UserValue:       "postgres",
		TmuxWindowID:    "@1",
		LastWindowIndex: 0,
	})
	if err != nil {
		t.Fatalf("CreateManagedTmuxWindow alice: %v", err)
	}
	if mwDefault.UserMode != TmuxLauncherUserModeSession || mwAlice.UserMode != TmuxLauncherUserModeFixed || mwAlice.UserValue != "postgres" {
		t.Fatalf("managed windows user fields = default:%+v alice:%+v", mwDefault, mwAlice)
	}
}
