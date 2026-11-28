package api

import (
	"context"
	"strings"

	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/watchtower"
)

type managedWindowPresentation struct {
	displayName     string
	displayIcon     string
	managed         bool
	managedWindowID string
	launcherID      string
}

func presentationForLiveWindow(
	window tmux.Window,
	managedByRuntime map[string]store.ManagedTmuxWindow,
) managedWindowPresentation {
	return presentationForManagedWindow(window.Name, managedByRuntime[strings.TrimSpace(window.ID)])
}

func presentationForProjectedWindow(
	name string,
	tmuxWindowID string,
	managedByRuntime map[string]store.ManagedTmuxWindow,
) managedWindowPresentation {
	return presentationForManagedWindow(name, managedByRuntime[strings.TrimSpace(tmuxWindowID)])
}

func presentationForManagedWindow(
	fallbackName string,
	managed store.ManagedTmuxWindow,
) managedWindowPresentation {
	displayName := strings.TrimSpace(fallbackName)
	if name := strings.TrimSpace(managed.WindowName); name != "" {
		displayName = name
	}
	if displayName == "" {
		displayName = strings.TrimSpace(fallbackName)
	}
	return managedWindowPresentation{
		displayName:     displayName,
		displayIcon:     strings.TrimSpace(managed.Icon),
		managed:         strings.TrimSpace(managed.ID) != "",
		managedWindowID: strings.TrimSpace(managed.ID),
		launcherID:      strings.TrimSpace(managed.LauncherID),
	}
}

func (h *Handler) listManagedTmuxWindows(ctx context.Context, session string) ([]store.ManagedTmuxWindow, error) {
	if h.repo == nil {
		return nil, nil
	}
	return h.repo.ListManagedTmuxWindowsBySession(ctx, session)
}

func (h *Handler) reconcileManagedTmuxWindows(ctx context.Context, session string, liveWindows []tmux.Window) ([]store.ManagedTmuxWindow, error) {
	if h.repo == nil {
		return nil, nil
	}
	return watchtower.ReconcileManagedWindows(ctx, h.repo, session, liveWindows)
}

func (h *Handler) managedTmuxWindowForIndex(ctx context.Context, session string, index int) (store.ManagedTmuxWindow, bool, error) {
	liveWindows, err := h.tmuxForSession(ctx, session).ListWindows(ctx, session)
	if err != nil {
		return store.ManagedTmuxWindow{}, false, err
	}
	managedRows, err := h.reconcileManagedTmuxWindows(ctx, session, liveWindows)
	if err != nil {
		return store.ManagedTmuxWindow{}, false, err
	}
	managedByRuntime := store.ManagedWindowsByRuntime(managedRows)
	for _, window := range liveWindows {
		if window.Index != index {
			continue
		}
		row, ok := managedByRuntime[strings.TrimSpace(window.ID)]
		return row, ok, nil
	}
	return store.ManagedTmuxWindow{}, false, nil
}

func (h *Handler) syncManagedTmuxWindowOrder(ctx context.Context, session string, liveWindows []tmux.Window) error {
	rows, err := h.listManagedTmuxWindows(ctx, session)
	if err != nil || len(rows) == 0 {
		return err
	}

	managedByRuntime := store.ManagedWindowsByRuntime(rows)
	for order, window := range liveWindows {
		runtimeID := strings.TrimSpace(window.ID)
		if runtimeID == "" {
			continue
		}
		row, ok := managedByRuntime[runtimeID]
		if !ok {
			continue
		}
		if row.LastWindowIndex != window.Index {
			if err := h.repo.UpdateManagedTmuxWindowRuntime(ctx, row.ID, runtimeID, window.Index); err != nil {
				return err
			}
		}
		nextSortOrder := order + 1
		if row.SortOrder != nextSortOrder {
			if err := h.repo.UpdateManagedTmuxWindowSortOrder(ctx, row.ID, nextSortOrder); err != nil {
				return err
			}
		}
	}
	return nil
}
