package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/watchtower"
)

func (h *Handler) setTmuxPresence(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}

	var req struct {
		TerminalID  string `json:"terminalId"`
		SessionName string `json:"session"`
		WindowIndex int    `json:"windowIndex"`
		PaneID      string `json:"paneId"`
		Visible     bool   `json:"visible"`
		Focused     bool   `json:"focused"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	expiresAt, err := watchtower.RecordPresence(ctx, h.repo, watchtower.PresenceInput{
		User:        h.sessions.User(req.SessionName),
		TerminalID:  req.TerminalID,
		SessionName: req.SessionName,
		WindowIndex: req.WindowIndex,
		PaneID:      req.PaneID,
		Visible:     req.Visible,
		Focused:     req.Focused,
	})
	if err != nil {
		if errors.Is(err, watchtower.ErrInvalidInput) {
			writeError(w, http.StatusBadRequest, "INVALID_REQUEST", watchtower.ValidationMessage(err), nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to set presence", nil)
		return
	}

	writeData(w, http.StatusOK, map[string]any{
		"accepted":  true,
		"expiresAt": expiresAt.Format(time.RFC3339),
	})
}

func (h *Handler) activityDelta(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}

	since, limit, err := parseActivityDeltaParams(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	changes, err := h.repo.ListWatchtowerJournalSince(ctx, since, limit+1)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to read activity delta", nil)
		return
	}
	overflow := false
	if len(changes) > limit {
		overflow = true
		changes = changes[:limit]
	}

	globalRev, err := h.repo.WatchtowerGlobalRevision(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to read activity revision", nil)
		return
	}
	// A pruned prefix or reset cursor also needs a fresh live snapshot.
	cursor := since
	for _, change := range changes {
		if change.GlobalRev > cursor+1 {
			overflow = true
		}
		cursor = change.GlobalRev
	}
	if cursor != globalRev {
		overflow = true
	}
	sessionNames := extractChangedSessionNames(changes)
	scopes := make([]store.WatchtowerSessionScope, 0, len(sessionNames))
	// The journal has no user column. Ambiguity or removal invalidates
	// membership without consulting a replacement under the old name.
	invalidated := false
	for _, change := range changes {
		if change.ChangeKind == "invalidate" {
			invalidated = true
			overflow = true
			break
		}
	}
	if !invalidated {
		for _, name := range sessionNames {
			scopes = append(scopes, store.WatchtowerSessionScope{SessionName: name, User: h.sessions.User(name)})
		}
	}
	sessionPatches, inspectorPatches := watchtower.CollectActivityPatches(ctx, h.repo, scopes)
	response := map[string]any{
		"since":      since,
		"limit":      limit,
		keyGlobalRev: globalRev,
		"overflow":   overflow,
		"changes":    changes,
	}
	if len(sessionPatches) > 0 {
		response["sessionPatches"] = sessionPatches
	}
	if len(inspectorPatches) > 0 {
		response["inspectorPatches"] = inspectorPatches
	}
	writeData(w, http.StatusOK, response)
}

func parseActivityDeltaParams(r *http.Request) (int64, int, error) {
	since := int64(0)
	if raw := strings.TrimSpace(r.URL.Query().Get("since")); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed < 0 {
			return 0, 0, errors.New("since must be >= 0")
		}
		since = parsed
	}

	limit := 200
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			return 0, 0, errors.New("limit must be > 0")
		}
		if parsed > 1000 {
			parsed = 1000
		}
		limit = parsed
	}
	return since, limit, nil
}

func extractChangedSessionNames(changes []store.WatchtowerJournal) []string {
	sessionSet := make(map[string]struct{}, len(changes))
	for _, change := range changes {
		session := strings.TrimSpace(change.Session)
		if session == "" {
			continue
		}
		sessionSet[session] = struct{}{}
	}
	names := make([]string, 0, len(sessionSet))
	for session := range sessionSet {
		names = append(names, session)
	}
	return names
}
