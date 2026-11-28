package api

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
)

func (h *Handler) listSessionLaunchers(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launchers, err := h.repo.ListSessionLaunchers(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to list session launchers", nil)
		return
	}
	writeData(w, http.StatusOK, map[string]any{"launchers": launchers})
}

func (h *Handler) createSessionLauncher(w http.ResponseWriter, r *http.Request) {
	row, err := decodeSessionLauncherWrite(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	if err := h.guard.ValidateTargetUser(row.User); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launcher, err := h.repo.CreateSessionLauncher(ctx, row)
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			writeError(w, http.StatusConflict, "SESSION_LAUNCHER_EXISTS", "session launcher already exists", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to create session launcher", nil)
		return
	}
	writeData(w, http.StatusCreated, map[string]any{keyLauncher: launcher})
}

func (h *Handler) updateSessionLauncher(w http.ResponseWriter, r *http.Request) {
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "session launcher id is required", nil)
		return
	}

	row, err := decodeSessionLauncherWrite(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	if err := h.guard.ValidateTargetUser(row.User); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launcher, err := h.repo.UpdateSessionLauncher(ctx, launcherID, row)
	if err != nil {
		switch {
		case errors.Is(err, sql.ErrNoRows):
			writeError(w, http.StatusNotFound, "SESSION_LAUNCHER_NOT_FOUND", "session launcher not found", nil)
		case errors.Is(err, store.ErrAlreadyExists):
			writeError(w, http.StatusConflict, "SESSION_LAUNCHER_EXISTS", "session launcher already exists", nil)
		default:
			writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to update session launcher", nil)
		}
		return
	}
	writeData(w, http.StatusOK, map[string]any{keyLauncher: launcher})
}

func (h *Handler) deleteSessionLauncher(w http.ResponseWriter, r *http.Request) {
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "session launcher id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	err := h.repo.DeleteSessionLauncher(ctx, launcherID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SESSION_LAUNCHER_NOT_FOUND", "session launcher not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to delete session launcher", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) reorderSessionLaunchers(w http.ResponseWriter, r *http.Request) {
	reorderByIDs(w, r, "failed to reorder session launchers", h.repo.ReorderSessionLaunchers)
}

func (h *Handler) launchSessionLauncher(w http.ResponseWriter, r *http.Request) {
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "session launcher id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	launcher, err := h.repo.GetSessionLauncher(ctx, launcherID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SESSION_LAUNCHER_NOT_FOUND", "session launcher not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to load session launcher", nil)
		return
	}
	if err := h.guard.ValidateTargetUser(launcher.User); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	tmuxSvc := h.tmuxForUser(launcher.User)
	sessionName, err := createSessionWithAvailableName(ctx, tmuxSvc, launcher.Name, launcher.Cwd)
	if err != nil {
		writeTmuxError(w, err)
		return
	}
	h.sessions.Register(ctx, sessionName, launcher.User)
	if launcher.User != "" {
		slog.Warn("multi-user session created",
			keyAction, "session.launcher.launch",
			"target_user", launcher.User,
			keySession, sessionName,
			keyLauncher, launcher.ID,
			"source_ip", r.RemoteAddr,
		)
	}

	h.persistSessionLaunchMetadataBestEffort(ctx, sessionName, launcher.Cwd, launcher.Icon)
	if err := h.repo.MarkSessionLauncherUsed(ctx, launcher.ID); err != nil {
		slog.Warn("failed to record session launcher usage", keyLauncher, launcher.ID, "err", err)
	}
	if err := h.repo.MoveSessionToFront(ctx, sessionName); err != nil {
		slog.Warn("failed to move session to front", keySession, sessionName, "err", err)
	}
	h.emit(events.TypeTmuxSessions, map[string]any{
		keySession:  sessionName,
		keyLauncher: launcher.ID,
		keyAction:   "create",
	})
	writeData(w, http.StatusOK, map[string]any{
		"launcherId": launcher.ID,
		keyName:      sessionName,
		keyCreated:   true,
	})
}

func decodeSessionLauncherWrite(r *http.Request) (store.SessionLauncherWrite, error) {
	name, cwd, icon, user, err := decodeSessionTemplateWrite(r)
	if err != nil {
		return store.SessionLauncherWrite{}, err
	}
	return store.SessionLauncherWrite{
		Name: name,
		Cwd:  cwd,
		Icon: icon,
		User: user,
	}, nil
}
