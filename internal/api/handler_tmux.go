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

	h.sessionNames.Lock()
	defer h.sessionNames.Unlock()

	finalName, err := h.createSessionWithAvailableName(ctx, req.User, req.Name, req.Cwd)
	if err != nil {
		writeTmuxError(w, err)
		return
	}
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

func (h *Handler) otherSessionNames(ctx context.Context, user string) (map[string]bool, error) {
	return h.sessions.OtherSessionNames(ctx, user, func(ctx context.Context, other string) ([]tmux.Session, error) {
		return h.tmuxForUser(other).ListSessions(ctx)
	})
}

func (h *Handler) checkSessionDestination(ctx context.Context, user, name string) error {
	names, err := h.otherSessionNames(ctx, user)
	if err != nil {
		return err
	}
	if names[name] {
		return &tmux.Error{Kind: tmux.ErrKindSessionExists, Msg: "session name already in use"}
	}
	return nil
}

func (h *Handler) createSessionWithAvailableName(ctx context.Context, user, seed, cwd string) (string, error) {
	names, err := h.otherSessionNames(ctx, user)
	if err != nil {
		return "", err
	}
	tmuxSvc := h.tmuxForUser(user)
	for i := 0; i <= maxSessionNameVariants; i++ {
		candidate := sessionNameVariant(seed, i)
		if !validate.SessionName(candidate) || names[candidate] {
			continue
		}
		if err := tmuxSvc.CreateSession(ctx, candidate, cwd); err == nil {
			h.sessions.Register(ctx, candidate, user)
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
	return h.tmuxAsUser(user)
}

func tmuxServiceAsUser(user string) tmuxService {
	return tmux.Service{User: user}
}

// tmuxForSession returns the tmux service for a session by looking up
// which OS user owns it. If the session was created as a different user,
// commands are wrapped with the configured user switching method.
// When the session is not in the registry, it probes known multi-user
// tmux servers as a fallback (the registry can be lost on restart).
func (h *Handler) tmuxForSession(ctx context.Context, session string) tmuxService {
	if user := h.sessions.User(session); user != "" {
		return h.tmuxForUser(user)
	}

	// Fallback: probe known users' tmux servers for this session. Use the
	// request context so the probe honors the request timeout/cancellation
	// instead of running unbounded on every mutating handler.
	for _, user := range h.sessions.KnownUsers() {
		svc := h.tmuxForUser(user)
		if _, err := svc.GetSession(ctx, session); err == nil {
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
		sessionTargetRequest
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

	h.sessionNames.Lock()
	defer h.sessionNames.Unlock()

	svc, current, ok := h.resolveSessionTarget(ctx, w, session, req.SessionIdentity)
	if !ok {
		return
	}
	user := h.sessions.User(session)
	if err := h.checkSessionDestination(ctx, user, req.NewName); err != nil {
		writeTmuxError(w, err)
		return
	}
	if err := svc.RenameSession(ctx, current, req.NewName); err != nil {
		writeWindowTargetError(w, err)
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
	if err := h.repo.Rename(ctx, user, session, req.NewName); err != nil {
		slog.Warn("store.Rename failed", "from", session, "to", req.NewName, "err", err)
	}
	h.emit(events.TypeTmuxSessions, map[string]any{
		keySession:     session,
		"newName":      req.NewName,
		keyAction:      "rename",
		keyOperationID: req.OperationID,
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

	var req sessionTargetRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	h.sessionNames.Lock()
	defer h.sessionNames.Unlock()

	svc, current, ok := h.resolveSessionTarget(ctx, w, session, req.SessionIdentity)
	if !ok {
		return
	}
	user := h.sessions.User(session)
	if err := svc.KillSession(ctx, current); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	if h.lifecycle != nil && current.ID != "" {
		if err := h.lifecycle.Forget(ctx, user, current.ID); err != nil {
			slog.Warn("failed to forget tmux lifecycle after human delete", keySession, session, "err", err)
		}
	}
	h.sessions.DeleteInMemory(session)
	if h.repo != nil {
		if err := h.repo.DeleteTmuxSessionRuntimeState(ctx, user, session); err != nil {
			slog.Warn("failed to clean tmux runtime state after human delete", keySession, session, "err", err)
		}
		if err := h.repo.DeleteSessionPresetForUser(ctx, user, session); err != nil {
			slog.Warn("failed to remove session preset", keySession, session, "err", err)
		}
	}
	h.emit(events.TypeTmuxSessions, map[string]any{keySession: session, keyAction: "delete", keyOperationID: req.OperationID})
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
