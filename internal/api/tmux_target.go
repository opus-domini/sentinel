package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"

	"github.com/opus-domini/sentinel/internal/tmux"
)

type windowTargetRequest struct {
	OperationID     string `json:"operationId"`
	WindowID        string `json:"tmuxWindowId"`
	SessionIdentity string `json:"sessionIdentity"`
}

var identityPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)

func (h *Handler) resolveWindowTarget(ctx context.Context, w http.ResponseWriter, session string, req windowTargetRequest) (tmuxService, tmux.Window, bool) {
	if !tmux.ValidWindowID(req.WindowID) || !identityPattern.MatchString(req.SessionIdentity) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "a canonical tmuxWindowId and sessionIdentity are required", nil)
		return nil, tmux.Window{}, false
	}
	svc := h.tmuxForSession(ctx, session)
	windows, err := svc.ListWindows(ctx, session)
	if err != nil {
		writeWindowTargetError(w, err)
		return nil, tmux.Window{}, false
	}
	user := h.sessions.User(session)
	if !h.uniqueSessionOwner(ctx, w, session, user) {
		return nil, tmux.Window{}, false
	}
	for _, window := range windows {
		if window.Session == session && window.ID == req.WindowID && tmux.SessionIdentity(user, window.Runtime) == req.SessionIdentity {
			return svc, window, true
		}
	}
	writeWindowTargetError(w, tmux.ErrWindowTargetStale)
	return nil, tmux.Window{}, false
}

func writeWindowTargetError(w http.ResponseWriter, err error) {
	if errors.Is(err, tmux.ErrWindowTargetStale) || tmux.IsKind(err, tmux.ErrKindSessionNotFound) || tmux.IsKind(err, tmux.ErrKindServerNotRunning) {
		writeError(w, http.StatusConflict, "WINDOW_TARGET_STALE", tmux.ErrWindowTargetStale.Error(), nil)
		return
	}
	writeTmuxError(w, err)
}

func (h *Handler) uniqueSessionOwner(ctx context.Context, w http.ResponseWriter, session, user string) bool {
	// Names are the route key. Refuse ambiguous paths even if the registry
	// currently points to one of two identically named sessions.
	for _, other := range append([]string{""}, h.sessions.KnownUsers()...) {
		if other == user {
			continue
		}
		_, lookupErr := h.tmuxForUser(other).GetSession(ctx, session)
		if !tmux.IsKind(lookupErr, tmux.ErrKindSessionNotFound) && !tmux.IsKind(lookupErr, tmux.ErrKindServerNotRunning) {
			writeWindowTargetError(w, tmux.ErrWindowTargetStale)
			return false
		}
	}
	return true
}

type paneTargetRequest struct {
	windowTargetRequest
	PaneID string `json:"paneId"`
}

func (h *Handler) resolvePaneTarget(ctx context.Context, w http.ResponseWriter, session string, req paneTargetRequest) (tmuxService, tmux.Pane, bool) {
	if !tmux.ValidPaneID(req.PaneID) || !tmux.ValidWindowID(req.WindowID) || !identityPattern.MatchString(req.SessionIdentity) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "a canonical paneId, tmuxWindowId and sessionIdentity are required", nil)
		return nil, tmux.Pane{}, false
	}
	svc := h.tmuxForSession(ctx, session)
	panes, err := svc.ListPanes(ctx, session)
	if err != nil {
		writeTmuxError(w, err)
		return nil, tmux.Pane{}, false
	}
	user := h.sessions.User(session)
	if !h.uniqueSessionOwner(ctx, w, session, user) {
		return nil, tmux.Pane{}, false
	}
	for _, p := range panes {
		if p.Session != session || p.PaneID != req.PaneID {
			continue
		}
		if p.WindowID != req.WindowID || tmux.SessionIdentity(user, p.Runtime) != req.SessionIdentity {
			writeWindowTargetError(w, tmux.ErrWindowTargetStale)
			return nil, tmux.Pane{}, false
		}
		return svc, p, true
	}
	writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "paneId does not belong to session", nil)
	return nil, tmux.Pane{}, false
}

type sessionTargetRequest struct {
	OperationID     string `json:"operationId"`
	SessionIdentity string `json:"sessionIdentity"`
}

func (h *Handler) resolveSessionTarget(ctx context.Context, w http.ResponseWriter, session, identity string) (tmuxService, tmux.Session, bool) {
	if !identityPattern.MatchString(identity) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "sessionIdentity is required", nil)
		return nil, tmux.Session{}, false
	}
	svc := h.tmuxForSession(ctx, session)
	live, err := svc.GetSession(ctx, session)
	if err != nil {
		writeWindowTargetError(w, err)
		return nil, tmux.Session{}, false
	}
	user := h.sessions.User(session)
	if live.Name != session || tmux.SessionIdentity(user, live.Runtime) != identity {
		writeWindowTargetError(w, tmux.ErrWindowTargetStale)
		return nil, tmux.Session{}, false
	}
	return svc, live, h.uniqueSessionOwner(ctx, w, session, user)
}
