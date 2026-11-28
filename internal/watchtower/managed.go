package watchtower

import (
	"context"
	"log/slog"
	"strings"

	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
)

// ManagedWindowRepo covers managed tmux window reconciliation reads and writes.
type ManagedWindowRepo interface {
	ListManagedTmuxWindowsBySession(ctx context.Context, sessionName string) ([]store.ManagedTmuxWindow, error)
	UpdateManagedTmuxWindowRuntime(ctx context.Context, id, tmuxWindowID string, lastWindowIndex int) error
	DeleteManagedTmuxWindowsMissingRuntime(ctx context.Context, sessionName string, liveWindowIDs []string) error
}

// ReconcileManagedWindows aligns persisted managed tmux window bindings with
// the current live tmux window list, updating drifted window indices and
// pruning bindings whose runtime window no longer exists.
func ReconcileManagedWindows(
	ctx context.Context,
	repo ManagedWindowRepo,
	sessionName string,
	liveWindows []tmux.Window,
) ([]store.ManagedTmuxWindow, error) {
	if repo == nil {
		return nil, nil
	}
	rows, err := repo.ListManagedTmuxWindowsBySession(ctx, sessionName)
	if err != nil || len(rows) == 0 {
		return rows, err
	}

	liveByID := make(map[string]tmux.Window, len(liveWindows))
	liveIDs := make([]string, 0, len(liveWindows))
	for _, window := range liveWindows {
		windowID := strings.TrimSpace(window.ID)
		if windowID == "" {
			continue
		}
		liveByID[windowID] = window
		liveIDs = append(liveIDs, windowID)
	}

	filtered := make([]store.ManagedTmuxWindow, 0, len(rows))
	for _, row := range rows {
		runtimeID := strings.TrimSpace(row.TmuxWindowID)
		if runtimeID == "" {
			filtered = append(filtered, row)
			continue
		}
		liveWindow, ok := liveByID[runtimeID]
		if !ok {
			continue
		}
		if row.LastWindowIndex != liveWindow.Index {
			if updateErr := repo.UpdateManagedTmuxWindowRuntime(ctx, row.ID, runtimeID, liveWindow.Index); updateErr != nil {
				slog.Warn("watchtower: update managed tmux window runtime failed",
					"session", sessionName, "managed_id", row.ID, "window_id", runtimeID, "err", updateErr)
			} else {
				row.LastWindowIndex = liveWindow.Index
			}
		}
		filtered = append(filtered, row)
	}

	if err := repo.DeleteManagedTmuxWindowsMissingRuntime(ctx, sessionName, liveIDs); err != nil {
		return nil, err
	}
	return filtered, nil
}

func (s *Service) reconcileManagedTmuxWindows(ctx context.Context, sessionName string, liveWindows []tmux.Window) error {
	_, err := ReconcileManagedWindows(ctx, s.store, sessionName, liveWindows)
	return err
}

type userScopedManagedWindowRepo struct {
	store paneRepo
	user  string
}

func (r userScopedManagedWindowRepo) ListManagedTmuxWindowsBySession(ctx context.Context, sessionName string) ([]store.ManagedTmuxWindow, error) {
	return r.store.ListManagedTmuxWindowsBySessionForUser(ctx, r.user, sessionName)
}

func (r userScopedManagedWindowRepo) UpdateManagedTmuxWindowRuntime(ctx context.Context, id, tmuxWindowID string, lastWindowIndex int) error {
	return r.store.UpdateManagedTmuxWindowRuntime(ctx, id, tmuxWindowID, lastWindowIndex)
}

func (r userScopedManagedWindowRepo) DeleteManagedTmuxWindowsMissingRuntime(ctx context.Context, sessionName string, liveWindowIDs []string) error {
	return r.store.DeleteManagedTmuxWindowsMissingRuntimeForUser(ctx, r.user, sessionName, liveWindowIDs)
}

func (s *Service) reconcileManagedTmuxWindowsForUser(ctx context.Context, user, sessionName string, liveWindows []tmux.Window) error {
	if s.store == nil {
		return nil
	}
	_, err := ReconcileManagedWindows(ctx, userScopedManagedWindowRepo{store: s.store, user: user}, sessionName, liveWindows)
	return err
}
