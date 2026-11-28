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
	"github.com/opus-domini/sentinel/internal/validate"
)

const defaultSessionPresetIcon = "terminal"

func (h *Handler) listSessionPresets(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	presets, err := h.repo.ListSessionPresets(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to list session presets", nil)
		return
	}
	writeData(w, http.StatusOK, map[string]any{"presets": presets})
}

func (h *Handler) createSessionPreset(w http.ResponseWriter, r *http.Request) {
	row, err := decodeSessionPresetWrite(r)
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

	preset, err := h.repo.CreateSessionPreset(ctx, row)
	if err != nil {
		if errors.Is(err, store.ErrAlreadyExists) {
			writeError(w, http.StatusConflict, "SESSION_PRESET_EXISTS", "session preset already exists", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to create session preset", nil)
		return
	}
	writeData(w, http.StatusCreated, map[string]any{"preset": preset})
}

func (h *Handler) updateSessionPreset(w http.ResponseWriter, r *http.Request) {
	presetName := strings.TrimSpace(r.PathValue("preset"))
	if !validate.SessionName(presetName) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "invalid session preset name", nil)
		return
	}

	row, err := decodeSessionPresetWrite(r)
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

	preset, err := h.repo.UpdateSessionPreset(ctx, presetName, row)
	if err != nil {
		switch {
		case errors.Is(err, sql.ErrNoRows):
			writeError(w, http.StatusNotFound, "SESSION_PRESET_NOT_FOUND", "session preset not found", nil)
		case errors.Is(err, store.ErrAlreadyExists):
			writeError(w, http.StatusConflict, "SESSION_PRESET_EXISTS", "session preset already exists", nil)
		default:
			writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to update session preset", nil)
		}
		return
	}
	writeData(w, http.StatusOK, map[string]any{"preset": preset})
}

func (h *Handler) deleteSessionPreset(w http.ResponseWriter, r *http.Request) {
	presetName := strings.TrimSpace(r.PathValue("preset"))
	if !validate.SessionName(presetName) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "invalid session preset name", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	err := h.repo.DeleteSessionPreset(ctx, presetName)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SESSION_PRESET_NOT_FOUND", "session preset not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to delete session preset", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) launchSessionPreset(w http.ResponseWriter, r *http.Request) {
	presetName := strings.TrimSpace(r.PathValue("preset"))
	if !validate.SessionName(presetName) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "invalid session preset name", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	preset, err := h.findSessionPreset(ctx, presetName)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SESSION_PRESET_NOT_FOUND", "session preset not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to load session preset", nil)
		return
	}

	if err := h.guard.ValidateTargetUser(preset.User); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	tmuxSvc := h.tmuxForUser(preset.User)
	created := true
	if err := tmuxSvc.CreateSession(ctx, preset.Name, preset.Cwd); err != nil {
		if tmux.IsKind(err, tmux.ErrKindSessionExists) {
			created = false
		} else {
			writeTmuxError(w, err)
			return
		}
	}
	// Claim ownership only for a session we actually created; if it already
	// existed, leave the real owner's registration intact instead of clobbering
	// it with preset.User.
	if created {
		h.sessions.Register(ctx, preset.Name, preset.User)
	}
	if preset.User != "" {
		slog.Warn("multi-user session created",
			keyAction, "session.preset.launch",
			"target_user", preset.User,
			keySession, preset.Name,
			"source_ip", r.RemoteAddr,
		)
	}

	h.persistSessionLaunchMetadataBestEffort(ctx, preset.Name, preset.Cwd, preset.Icon)
	if err := h.repo.MarkSessionPresetLaunched(ctx, preset.Name); err != nil {
		slog.Warn("failed to mark session preset launched", "preset", preset.Name, "err", err)
	}
	h.emit(events.TypeTmuxSessions, map[string]any{
		keySession: preset.Name,
		keyAction:  "launch",
	})
	writeData(w, http.StatusOK, map[string]any{
		keyName:    preset.Name,
		keyCreated: created,
	})
}

func (h *Handler) findSessionPreset(ctx context.Context, name string) (store.SessionPreset, error) {
	presets, err := h.repo.ListSessionPresets(ctx)
	if err != nil {
		return store.SessionPreset{}, err
	}
	for _, preset := range presets {
		if preset.Name == name {
			return preset, nil
		}
	}
	return store.SessionPreset{}, sql.ErrNoRows
}

func (h *Handler) renameSessionPresetBestEffort(ctx context.Context, oldName, newName string) {
	if h.repo == nil || strings.TrimSpace(oldName) == strings.TrimSpace(newName) {
		return
	}

	preset, err := h.findSessionPreset(ctx, oldName)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			slog.Warn("failed to load session preset during rename", "preset", oldName, "err", err)
		}
		return
	}

	if _, err := h.repo.UpdateSessionPreset(ctx, oldName, store.SessionPresetWrite{
		Name: newName,
		Cwd:  preset.Cwd,
		Icon: preset.Icon,
		User: preset.User,
	}); err != nil {
		slog.Warn("failed to rename session preset", "from", oldName, "to", newName, "err", err)
	}
}

func (h *Handler) persistSessionLaunchMetadataBestEffort(ctx context.Context, sessionName, cwd, icon string) {
	if h.repo == nil {
		return
	}
	if cwd != "" {
		if err := h.repo.RecordSessionDirectory(ctx, cwd); err != nil {
			slog.Warn("failed to record session directory", "cwd", cwd, "err", err)
		}
	}
	if icon != "" {
		if err := h.repo.SetIcon(ctx, sessionName, icon); err != nil {
			slog.Warn("failed to persist session icon", keySession, sessionName, "icon", icon, "err", err)
		}
	}
}

func decodeSessionTemplateWrite(r *http.Request) (name, cwd, icon, user string, err error) {
	var req struct {
		Name string `json:"name"`
		Cwd  string `json:"cwd"`
		Icon string `json:"icon"`
		User string `json:"user"`
	}
	if err := decodeJSON(r, &req); err != nil {
		return "", "", "", "", err
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Cwd = strings.TrimSpace(req.Cwd)
	if req.Cwd == "" {
		req.Cwd = defaultSessionCWD()
	}
	req.Icon = strings.TrimSpace(req.Icon)
	if req.Icon == "" {
		req.Icon = defaultSessionPresetIcon
	}
	req.User = strings.TrimSpace(req.User)

	switch {
	case !validate.SessionName(req.Name):
		return "", "", "", "", errors.New("name must match " + validate.SessionNameFormat)
	case req.Cwd == "":
		return "", "", "", "", errors.New("cwd is required")
	case !filepath.IsAbs(req.Cwd):
		return "", "", "", "", errors.New("cwd must be an absolute path")
	case !validate.IconKey(req.Icon):
		return "", "", "", "", errors.New("icon must match " + validate.IconKeyFormat)
	}

	return req.Name, req.Cwd, req.Icon, req.User, nil
}

func decodeSessionPresetWrite(r *http.Request) (store.SessionPresetWrite, error) {
	name, cwd, icon, user, err := decodeSessionTemplateWrite(r)
	if err != nil {
		return store.SessionPresetWrite{}, err
	}
	return store.SessionPresetWrite{
		Name: name,
		Cwd:  cwd,
		Icon: icon,
		User: user,
	}, nil
}
