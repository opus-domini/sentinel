package api

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/validate"
)

const maxSessionNameVariants = 99

// sessionParam reads the session path value shared by every session-scoped tmux
// route. It writes the 400 response itself, so callers only branch on ok.
func sessionParam(w http.ResponseWriter, r *http.Request) (string, bool) {
	session := strings.TrimSpace(r.PathValue(keySession))
	if !validate.SessionName(session) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "invalid session name", nil)
		return "", false
	}
	return session, true
}

// requirePaneInSession checks that paneID belongs to the live session. It writes
// the response itself, so callers only branch on the boolean.
func (h *Handler) requirePaneInSession(ctx context.Context, w http.ResponseWriter, session, paneID string) bool {
	if err := h.ensureSessionPane(ctx, session, paneID); err != nil {
		if tmux.IsKind(err, tmux.ErrKindSessionNotFound) {
			writeTmuxError(w, err)
			return false
		}
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "paneId does not belong to session", nil)
		return false
	}
	return true
}

func (h *Handler) createSession(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Cwd         string `json:"cwd"`
		Icon        string `json:"icon"`
		User        string `json:"user"`
		OperationID string `json:"operationId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Cwd = strings.TrimSpace(req.Cwd)
	req.Icon = strings.TrimSpace(req.Icon)
	req.User = strings.TrimSpace(req.User)
	req.OperationID = strings.TrimSpace(req.OperationID)
	if req.Cwd == "" {
		req.Cwd = defaultSessionCWD()
	}
	if !validate.SessionName(req.Name) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "name must match ^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$", nil)
		return
	}
	if req.Cwd != "" && !filepath.IsAbs(req.Cwd) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "cwd must be an absolute path", nil)
		return
	}
	if req.Icon != "" && !validate.IconKey(req.Icon) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "icon must match ^[a-z0-9-]{1,32}$", nil)
		return
	}
	if err := h.guard.ValidateTargetUser(req.User); err != nil {
		writeError(w, http.StatusForbidden, "USER_NOT_ALLOWED", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	tmuxSvc := h.tmuxForUser(req.User)
	finalName, err := createSessionWithAvailableName(ctx, tmuxSvc, req.Name, req.Cwd)
	if err != nil {
		writeTmuxError(w, err)
		return
	}
	h.sessions.Register(ctx, finalName, req.User)
	if req.User != "" {
		slog.Warn("multi-user session created",
			keyAction, actionSessionCreate,
			"target_user", req.User,
			keySession, finalName,
			"source_ip", r.RemoteAddr,
		)
	}
	h.persistSessionLaunchMetadataBestEffort(ctx, finalName, req.Cwd, req.Icon)
	if err := h.repo.MoveSessionToFront(ctx, finalName); err != nil {
		slog.Warn("failed to move session to front", keySession, finalName, "err", err)
	}
	payload := map[string]any{
		keySession: finalName,
		keyAction:  "create",
	}
	setOperationID(payload, req.OperationID)
	h.emit(events.TypeTmuxSessions, payload)
	writeData(w, http.StatusCreated, map[string]any{keyName: finalName})
}

func createSessionWithAvailableName(ctx context.Context, tmuxSvc tmuxService, seed, cwd string) (string, error) {
	for i := 0; i <= maxSessionNameVariants; i++ {
		candidate := sessionNameVariant(seed, i)
		if !validate.SessionName(candidate) {
			continue
		}
		if err := tmuxSvc.CreateSession(ctx, candidate, cwd); err == nil {
			return candidate, nil
		} else if !tmux.IsKind(err, tmux.ErrKindSessionExists) {
			return "", err
		}
	}
	return "", &tmux.Error{Kind: tmux.ErrKindSessionExists, Msg: "all name variants already exist"}
}

func sessionNameVariant(seed string, sequence int) string {
	seed = strings.TrimSpace(seed)
	if sequence <= 0 {
		return seed
	}
	suffix := fmt.Sprintf("-%d", sequence)
	if len(seed)+len(suffix) <= 64 {
		return seed + suffix
	}
	maxSeedLen := 64 - len(suffix)
	if maxSeedLen < 1 {
		return suffix[1:]
	}
	return seed[:maxSeedLen] + suffix
}

// tmuxForUser returns the tmux service to use for the given user.
// When user is empty, it returns the handler's default tmux service.
// When user is set, it returns a new tmux.Service that wraps commands
// with the configured user switching method.
func (h *Handler) tmuxForUser(user string) tmuxService {
	user = strings.TrimSpace(user)
	if user == "" {
		return h.tmux
	}
	return tmux.Service{User: user}
}

// tmuxForSession returns the tmux service for a session by looking up
// which OS user owns it. If the session was created as a different user,
// commands are wrapped with the configured user switching method.
// When the session is not in the registry, it probes known multi-user
// tmux servers as a fallback (the registry can be lost on restart).
func (h *Handler) tmuxForSession(ctx context.Context, session string) tmuxService {
	if user := h.sessions.User(session); user != "" {
		return tmux.Service{User: user}
	}

	// Fallback: probe known users' tmux servers for this session. Use the
	// request context so the probe honors the request timeout/cancellation
	// instead of running unbounded on every mutating handler.
	for _, user := range h.sessions.KnownUsers() {
		svc := tmux.Service{User: user}
		if svc.HasSession(ctx, session) {
			h.sessions.Register(ctx, session, user)
			return svc
		}
	}

	return h.tmux
}

func (h *Handler) renameSession(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		NewName string `json:"newName"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.NewName = strings.TrimSpace(req.NewName)
	if !validate.SessionName(req.NewName) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "newName must match ^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	svc := h.tmuxForSession(ctx, session)
	user := h.sessions.User(session)
	current, err := svc.GetSession(ctx, session)
	if err != nil {
		writeTmuxError(w, err)
		return
	}
	if err := svc.RenameSession(ctx, session, req.NewName); err != nil {
		writeTmuxError(w, err)
		return
	}
	if h.lifecycle != nil {
		if err := h.lifecycle.Rename(ctx, user, current.ID, req.NewName); err != nil {
			slog.Warn("failed to update tmux lifecycle after rename", keySession, req.NewName, "err", err)
		}
	}
	// Migrate the in-memory registry entry; store.Rename updates session_users
	// atomically alongside all other session-scoped tables.
	h.sessions.RenameInMemory(session, req.NewName)
	if err := h.repo.Rename(ctx, session, req.NewName); err != nil {
		slog.Warn("store.Rename failed", "from", session, "to", req.NewName, "err", err)
	}
	h.renameSessionPresetBestEffort(ctx, session, req.NewName)
	h.emit(events.TypeTmuxSessions, map[string]any{
		keySession: session,
		"newName":  req.NewName,
		keyAction:  "rename",
	})
	writeData(w, http.StatusOK, map[string]any{keyName: req.NewName})
}

func (h *Handler) setSessionIcon(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		Icon string `json:"icon"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.Icon = strings.TrimSpace(req.Icon)
	if !validate.IconKey(req.Icon) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "icon must match ^[a-z0-9-]{1,32}$", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	if err := h.repo.SetIcon(ctx, session, req.Icon); err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to set icon", nil)
		return
	}
	h.emit(events.TypeTmuxSessions, map[string]any{
		keySession: session,
		keyAction:  "icon",
	})
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) deleteSession(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	svc := h.tmuxForSession(ctx, session)
	user := h.sessions.User(session)
	current, lookupErr := svc.GetSession(ctx, session)
	if lookupErr != nil && !tmux.IsKind(lookupErr, tmux.ErrKindSessionNotFound) &&
		!tmux.IsKind(lookupErr, tmux.ErrKindServerNotRunning) {
		writeTmuxError(w, lookupErr)
		return
	}
	if err := svc.KillSession(ctx, session); err != nil &&
		!tmux.IsKind(err, tmux.ErrKindSessionNotFound) &&
		!tmux.IsKind(err, tmux.ErrKindServerNotRunning) {
		writeTmuxError(w, err)
		return
	}
	if h.lifecycle != nil && current.ID != "" {
		if err := h.lifecycle.Forget(ctx, user, current.ID); err != nil {
			slog.Warn("failed to forget tmux lifecycle after human delete", keySession, session, "err", err)
		}
	}
	h.sessions.DeleteInMemory(session)
	if h.repo != nil {
		if err := h.repo.DeleteTmuxSessionRuntimeState(ctx, session); err != nil {
			slog.Warn("failed to clean tmux runtime state after human delete", keySession, session, "err", err)
		}
		_ = h.repo.DeleteSessionPreset(ctx, session)
	}
	h.emit(events.TypeTmuxSessions, map[string]any{keySession: session, keyAction: "delete"})
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) frequentDirectories(w http.ResponseWriter, r *http.Request) {
	limit := 5
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			if parsed > 20 {
				parsed = 20
			}
			limit = parsed
		}
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	dirs, err := h.repo.ListFrequentDirectories(ctx, limit)
	if err != nil {
		slog.Warn("failed to list frequent directories", "err", err)
		writeData(w, http.StatusOK, map[string]any{keyDirs: []string{}})
		return
	}
	writeData(w, http.StatusOK, map[string]any{keyDirs: dirs})
}
