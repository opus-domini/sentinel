package server

import (
	"context"
	"log/slog"
	"strings"

	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/userswitch"
)

type pinnedSessionStore interface {
	ListSessionPresets(ctx context.Context) ([]store.SessionPreset, error)
	RecordSessionDirectory(ctx context.Context, path string) error
	SetIcon(ctx context.Context, name, icon string) error
	MarkSessionPresetLaunched(ctx context.Context, name string) error
	SetSessionUser(ctx context.Context, session, user string) error
	ListManagedTmuxWindowsBySessionForUser(ctx context.Context, user, sessionName string) ([]store.ManagedTmuxWindow, error)
	UpdateManagedTmuxWindowRuntime(ctx context.Context, id, tmuxWindowID string, lastWindowIndex int) error
}

type pinnedSessionStarter interface {
	ListSessions(ctx context.Context) ([]tmux.Session, error)
	CreateSessionWithID(ctx context.Context, name, cwd string) (tmux.Session, error)
	ListWindows(ctx context.Context, session string) ([]tmux.Window, error)
	ListPanes(ctx context.Context, session string) ([]tmux.Pane, error)
	RenameWindow(ctx context.Context, window tmux.Window, name string) error
	NewWindowWithOptions(ctx context.Context, session tmux.Session, name, cwd string) (tmux.NewWindowResult, error)
	SendKeys(ctx context.Context, pane tmux.Pane, keys string, enter bool) error
}

type pinnedSessionStarterFactory func(user string) pinnedSessionStarter

// authorizeTargetUser reports whether a stored target user may still be used to
// launch work. Restore runs at boot from rows written under an older policy, so
// the preset user is revalidated here rather than trusted.
type authorizeTargetUser func(user string) error

func restorePinnedSessions(
	ctx context.Context,
	repo pinnedSessionStore,
	registry *tmux.SessionRegistry,
	starterForUser pinnedSessionStarterFactory,
	authorize authorizeTargetUser,
) (int, error) {
	presets, err := repo.ListSessionPresets(ctx)
	if err != nil {
		return 0, err
	}

	restored := 0
	reserved := make(map[string]map[string]bool)
	for _, preset := range presets {
		user := strings.TrimSpace(preset.User)
		if authorize != nil {
			if err := authorize(user); err != nil {
				slog.Warn("skipping pinned session rejected by target-user policy",
					"session", preset.Name, "target_user", user, "err", err)
				continue
			}
		}
		names, checked := reserved[user]
		if !checked {
			names, err = registry.OtherSessionNames(ctx, user, func(ctx context.Context, other string) ([]tmux.Session, error) {
				return starterForUser(other).ListSessions(ctx)
			})
			if err != nil {
				slog.Warn("cannot confirm pinned session ownership", "session", preset.Name, "err", err)
				continue
			}
			reserved[user] = names
		}
		if names[preset.Name] {
			slog.Warn("skipping pinned session owned by another account", "session", preset.Name)
			continue
		}
		tm := starterForUser(user)
		created := true
		target, err := tm.CreateSessionWithID(ctx, preset.Name, preset.Cwd)
		if err != nil && !tmux.IsKind(err, tmux.ErrKindSessionExists) {
			slog.Warn("failed to restore pinned session", "session", preset.Name, "cwd", preset.Cwd, "err", err)
			continue
		}
		if tmux.IsKind(err, tmux.ErrKindSessionExists) {
			created = false
		}

		restored++
		// The session now exists under `user`; persist that ownership the way
		// the HTTP create path does. Without it the session_users table stays
		// empty for boot-restored sessions, and the watchtower — which scans the
		// user servers listed there — never sees them.
		if user != "" {
			if err := repo.SetSessionUser(ctx, preset.Name, user); err != nil {
				slog.Warn("failed to record pinned session user", "session", preset.Name, "target_user", user, "err", err)
			}
		}
		if err := repo.RecordSessionDirectory(ctx, preset.Cwd); err != nil {
			slog.Warn("failed to record pinned session directory", "session", preset.Name, "cwd", preset.Cwd, "err", err)
		}
		if err := repo.SetIcon(ctx, preset.Name, preset.Icon); err != nil {
			slog.Warn("failed to restore pinned session icon", "session", preset.Name, "icon", preset.Icon, "err", err)
		}
		if err := repo.MarkSessionPresetLaunched(ctx, preset.Name); err != nil {
			slog.Warn("failed to mark pinned session launched", "session", preset.Name, "err", err)
		}
		if created {
			if err := restoreManagedTmuxWindowsForSession(ctx, repo, tm, preset, target, authorize); err != nil {
				slog.Warn("failed to restore managed tmux windows", "session", preset.Name, "err", err)
			}
		}
	}

	return restored, nil
}

func restoreManagedTmuxWindowsForSession(ctx context.Context, repo pinnedSessionStore, tm pinnedSessionStarter, preset store.SessionPreset, target tmux.Session, authorize authorizeTargetUser) error {
	managedWindows, err := repo.ListManagedTmuxWindowsBySessionForUser(ctx, strings.TrimSpace(preset.User), preset.Name)
	if err != nil || len(managedWindows) == 0 {
		return err
	}

	liveWindows, err := tm.ListWindows(ctx, preset.Name)
	if err != nil {
		return err
	}
	livePanes, err := tm.ListPanes(ctx, preset.Name)
	if err != nil {
		return err
	}
	if len(liveWindows) == 0 {
		return nil
	}

	firstWindow := liveWindows[0]
	for _, window := range liveWindows[1:] {
		if window.Index < firstWindow.Index {
			firstWindow = window
		}
	}
	if firstWindow.Runtime != target.Runtime || firstWindow.Session != target.Name {
		return tmux.ErrWindowTargetStale
	}
	firstPane, ok := firstPaneForWindow(livePanes, firstWindow)
	if !ok {
		return nil
	}

	for i, managed := range managedWindows {
		if managed.UserMode != store.TmuxLauncherUserModeFixed {
			continue
		}
		user := strings.TrimSpace(managed.UserValue)
		if authorize == nil || user == "" || authorize(user) != nil {
			slog.Warn("skipping unauthorized launcher on restore", "session", preset.Name, "target_user", user)
			managedWindows[i].Command = ""
			continue
		}
		if user != strings.TrimSpace(preset.User) {
			command, buildErr := userswitch.BuildShellCommand(tmux.UserSwitchMethod, user, managed.Command)
			if buildErr != nil {
				return buildErr
			}
			managedWindows[i].Command = command
		}
	}
	var firstErr error
	if err := restoreManagedTmuxWindowInExistingSlot(ctx, repo, tm, managedWindows[0], firstWindow, firstPane); err != nil && firstErr == nil {
		firstErr = err
	}
	for _, managedWindow := range managedWindows[1:] {
		if err := restoreManagedTmuxWindow(ctx, repo, tm, target, preset.Cwd, managedWindow); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

func restoreManagedTmuxWindowInExistingSlot(ctx context.Context, repo pinnedSessionStore, tm pinnedSessionStarter, managedWindow store.ManagedTmuxWindow, liveWindow tmux.Window, livePane tmux.Pane) error {
	if err := tm.RenameWindow(ctx, liveWindow, managedWindow.WindowName); err != nil {
		return err
	}
	if err := repo.UpdateManagedTmuxWindowRuntime(ctx, managedWindow.ID, liveWindow.ID, liveWindow.Index); err != nil {
		return err
	}
	if strings.TrimSpace(managedWindow.Command) == "" {
		return nil
	}
	return tm.SendKeys(ctx, livePane, managedWindow.Command, true)
}

func restoreManagedTmuxWindow(ctx context.Context, repo pinnedSessionStore, tm pinnedSessionStarter, session tmux.Session, sessionCwd string, managedWindow store.ManagedTmuxWindow) error {
	createdWindow, err := tm.NewWindowWithOptions(
		ctx,
		session,
		managedWindow.WindowName,
		resolveManagedTmuxWindowCwd(managedWindow, sessionCwd),
	)
	if err != nil {
		return err
	}
	if err := repo.UpdateManagedTmuxWindowRuntime(ctx, managedWindow.ID, createdWindow.ID, createdWindow.Index); err != nil {
		return err
	}
	if strings.TrimSpace(managedWindow.Command) == "" {
		return nil
	}
	return tm.SendKeys(ctx, createdWindow.Pane(), managedWindow.Command, true)
}

func resolveManagedTmuxWindowCwd(managedWindow store.ManagedTmuxWindow, sessionCwd string) string {
	if resolved := strings.TrimSpace(managedWindow.ResolvedCwd); resolved != "" {
		return resolved
	}
	if managedWindow.CwdMode == store.TmuxLauncherCwdModeFixed {
		return strings.TrimSpace(managedWindow.CwdValue)
	}
	return strings.TrimSpace(sessionCwd)
}

func firstPaneForWindow(panes []tmux.Pane, window tmux.Window) (tmux.Pane, bool) {
	for _, pane := range panes {
		if window.Runtime != "" && pane.Runtime == window.Runtime && window.ID != "" && pane.WindowID == window.ID && pane.WindowIndex == window.Index && pane.Active {
			return pane, true
		}
	}
	return tmux.Pane{}, false
}
