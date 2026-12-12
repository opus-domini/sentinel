package api

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/userswitch"
	"github.com/opus-domini/sentinel/internal/validate"
)

// errInvalidTmuxLauncherCwdMode is a client input error, not a tmux failure:
// the launcher row carries a cwd mode the resolver does not know.
var errInvalidTmuxLauncherCwdMode = errors.New("invalid tmux launcher cwd mode")

func (h *Handler) listTmuxLaunchers(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launchers, err := h.repo.ListTmuxLaunchers(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to list tmux launchers", nil)
		return
	}
	writeData(w, http.StatusOK, map[string]any{"launchers": launchers})
}

func (h *Handler) createTmuxLauncher(w http.ResponseWriter, r *http.Request) {
	row, err := decodeTmuxLauncherWrite(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	if err := h.validateTmuxLauncherUser(row); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launcher, err := h.repo.CreateTmuxLauncher(ctx, row)
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			writeError(w, http.StatusConflict, "TMUX_LAUNCHER_EXISTS", "tmux launcher already exists", nil)
			return
		}
		if errors.Is(err, store.ErrInvalidInput) {
			writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to create tmux launcher", nil)
		return
	}
	writeData(w, http.StatusCreated, map[string]any{keyLauncher: launcher})
}

func (h *Handler) updateTmuxLauncher(w http.ResponseWriter, r *http.Request) {
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "tmux launcher id is required", nil)
		return
	}

	row, err := decodeTmuxLauncherWrite(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	if err := h.validateTmuxLauncherUser(row); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	launcher, err := h.repo.UpdateTmuxLauncher(ctx, launcherID, row)
	if err != nil {
		switch {
		case errors.Is(err, sql.ErrNoRows):
			writeError(w, http.StatusNotFound, "TMUX_LAUNCHER_NOT_FOUND", "tmux launcher not found", nil)
		case errors.Is(err, store.ErrAlreadyExists):
			writeError(w, http.StatusConflict, "TMUX_LAUNCHER_EXISTS", "tmux launcher already exists", nil)
		case errors.Is(err, store.ErrInvalidInput):
			writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		default:
			writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to update tmux launcher", nil)
		}
		return
	}
	writeData(w, http.StatusOK, map[string]any{keyLauncher: launcher})
}

func (h *Handler) deleteTmuxLauncher(w http.ResponseWriter, r *http.Request) {
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "tmux launcher id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	err := h.repo.DeleteTmuxLauncher(ctx, launcherID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "TMUX_LAUNCHER_NOT_FOUND", "tmux launcher not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to delete tmux launcher", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) reorderTmuxLaunchers(w http.ResponseWriter, r *http.Request) {
	reorderByIDs(w, r, "failed to reorder tmux launchers", h.repo.ReorderTmuxLaunchers)
}

func reorderByIDs(
	w http.ResponseWriter,
	r *http.Request,
	errMessage string,
	reorder func(ctx context.Context, ids []string) error,
) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	if len(req.IDs) == 0 {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "ids is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	if err := reorder(ctx, req.IDs); err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", errMessage, nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) launchTmuxLauncher(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}
	launcherID := strings.TrimSpace(r.PathValue(keyLauncher))
	if launcherID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "tmux launcher id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	launcher, err := h.repo.GetTmuxLauncher(ctx, launcherID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "TMUX_LAUNCHER_NOT_FOUND", "tmux launcher not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to load tmux launcher", nil)
		return
	}

	// Authorize and resolve everything that can fail before creating the window,
	// so a rejected target user or a bad cwd mode costs no side effect.
	launcherCommand, err := h.tmuxLauncherCommand(session, launcher)
	if err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	var req sessionTargetRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	svc, target, ok := h.resolveSessionTarget(ctx, w, session, req.SessionIdentity)
	if !ok {
		return
	}
	cwd, err := h.resolveTmuxLauncherCwd(ctx, target, launcher)
	if err != nil {
		if errors.Is(err, errInvalidTmuxLauncherCwdMode) {
			writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
			return
		}
		writeWindowTargetError(w, err)
		return
	}

	windowName := strings.TrimSpace(launcher.WindowName)
	if windowName == "" {
		windowName = launcher.Name
	}

	createdWindow, err := svc.NewWindowWithOptions(ctx, target, windowName, cwd)
	if err != nil {
		writeWindowTargetError(w, err)
		return
	}
	if strings.TrimSpace(launcherCommand) != "" {
		if err := svc.SendKeys(ctx, createdWindow.Pane(), launcherCommand, true); err != nil {
			writeWindowTargetError(w, err)
			return
		}
	}
	// The window exists from here on, so bookkeeping failures are logged and the
	// launch is still reported as the success it was.
	if err := h.repo.MarkTmuxLauncherUsed(ctx, launcher.ID); err != nil {
		slog.Warn("failed to record tmux launcher usage", keyLauncher, launcher.ID, "err", err)
	}
	managedWindow, err := h.repo.CreateManagedTmuxWindow(ctx, store.ManagedTmuxWindowWrite{
		User:            strings.TrimSpace(h.sessions.User(session)),
		SessionName:     session,
		LauncherID:      launcher.ID,
		LauncherName:    launcher.Name,
		Icon:            launcher.Icon,
		Command:         launcher.Command,
		CwdMode:         launcher.CwdMode,
		CwdValue:        launcher.CwdValue,
		ResolvedCwd:     cwd,
		WindowName:      windowName,
		UserMode:        launcher.UserMode,
		UserValue:       launcher.UserValue,
		TmuxWindowID:    createdWindow.ID,
		LastWindowIndex: createdWindow.Index,
	})
	if err != nil {
		slog.Warn("failed to persist managed tmux window",
			keySession, session, keyLauncher, launcher.ID, "err", err)
	}

	h.emit(events.TypeTmuxInspector, map[string]any{
		keySession: session,
		keyAction:  "launcher-window", keyOperationID: req.OperationID,
		keyIndex:  createdWindow.Index,
		keyPaneID: createdWindow.PaneID,
		keyName:   windowName,
	})
	h.emit(events.TypeTmuxSessions, map[string]any{keySession: session, keyAction: actionWindowCount, keyOperationID: req.OperationID})
	writeData(w, http.StatusOK, map[string]any{
		"launcherId":      launcher.ID,
		"windowIndex":     createdWindow.Index,
		keyPaneID:         createdWindow.PaneID,
		"windowName":      windowName,
		"managedWindowId": managedWindow.ID,
	})
}

func (h *Handler) validateTmuxLauncherUser(row store.TmuxLauncherWrite) error {
	if strings.TrimSpace(row.UserMode) != store.TmuxLauncherUserModeFixed {
		return nil
	}
	return h.guard.ValidateTargetUser(row.UserValue)
}

func (h *Handler) tmuxLauncherCommand(session string, launcher store.TmuxLauncher) (string, error) {
	command := strings.TrimSpace(launcher.Command)
	if strings.TrimSpace(launcher.UserMode) != store.TmuxLauncherUserModeFixed {
		return command, nil
	}

	targetUser := strings.TrimSpace(launcher.UserValue)
	if err := h.guard.ValidateTargetUser(targetUser); err != nil {
		return "", err
	}
	if targetUser == strings.TrimSpace(h.sessions.User(session)) {
		return command, nil
	}
	method := strings.TrimSpace(h.userSwitchMethod)
	if method == "" {
		method = tmux.UserSwitchMethod
	}
	return userswitch.BuildShellCommand(method, targetUser, command)
}

func (h *Handler) resolveTmuxLauncherCwd(ctx context.Context, session tmux.Session, launcher store.TmuxLauncher) (string, error) {
	switch launcher.CwdMode {
	case store.TmuxLauncherCwdModeSession:
		return "", nil
	case store.TmuxLauncherCwdModeFixed:
		return launcher.CwdValue, nil
	case store.TmuxLauncherCwdModeActivePane:
		panes, err := h.tmuxForSession(ctx, session.Name).ListPanes(ctx, session.Name)
		if err != nil {
			return "", err
		}
		for _, pane := range panes {
			if pane.Runtime == session.Runtime && pane.WindowActive && pane.Active && strings.TrimSpace(pane.CurrentPath) != "" {
				return pane.CurrentPath, nil
			}
		}
		return "", tmux.ErrWindowTargetStale
	default:
		return "", errInvalidTmuxLauncherCwdMode
	}
}

func decodeTmuxLauncherWrite(r *http.Request) (store.TmuxLauncherWrite, error) {
	var req struct {
		Name       string `json:"name"`
		Icon       string `json:"icon"`
		Command    string `json:"command"`
		CwdMode    string `json:"cwdMode"`
		CwdValue   string `json:"cwdValue"`
		WindowName string `json:"windowName"`
		UserMode   string `json:"userMode"`
		UserValue  string `json:"userValue"`
	}
	if err := decodeJSON(r, &req); err != nil {
		return store.TmuxLauncherWrite{}, err
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Icon = strings.TrimSpace(req.Icon)
	req.Command = strings.TrimSpace(req.Command)
	req.CwdMode = strings.TrimSpace(req.CwdMode)
	req.CwdValue = strings.TrimSpace(req.CwdValue)
	req.WindowName = strings.TrimSpace(req.WindowName)
	req.UserMode = strings.TrimSpace(req.UserMode)
	req.UserValue = strings.TrimSpace(req.UserValue)

	if !validate.WindowName(req.Name) {
		return store.TmuxLauncherWrite{}, errors.New("tmux launcher name must match " + validate.WindowNameFormat)
	}
	if !validate.IconKey(req.Icon) {
		return store.TmuxLauncherWrite{}, errors.New("icon must match " + validate.IconKeyFormat)
	}
	if req.WindowName != "" && !validate.WindowName(req.WindowName) {
		return store.TmuxLauncherWrite{}, errors.New("windowName must match " + validate.WindowNameFormat)
	}
	if req.CwdMode == store.TmuxLauncherCwdModeFixed && req.CwdValue != "" && !filepath.IsAbs(req.CwdValue) {
		return store.TmuxLauncherWrite{}, errors.New("cwdValue must be an absolute path")
	}

	return store.TmuxLauncherWrite{
		Name:       req.Name,
		Icon:       req.Icon,
		Command:    req.Command,
		CwdMode:    req.CwdMode,
		CwdValue:   req.CwdValue,
		WindowName: req.WindowName,
		UserMode:   req.UserMode,
		UserValue:  req.UserValue,
	}, nil
}
