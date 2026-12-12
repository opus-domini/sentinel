package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/validate"
	"github.com/opus-domini/sentinel/internal/watchtower"
)

const (
	keyReadStarted  = "readStartedUs"
	keyDegraded     = "degraded"
	keyTmuxWindowID = "tmuxWindowId"
)

func (h *Handler) listWindows(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	svc := h.tmuxForUser(h.sessions.User(session))
	if !h.uniqueSessionOwner(ctx, w, session, h.sessions.User(session)) {
		return
	}
	readStartedUs := time.Now().UnixMicro()
	windows, err := svc.ListWindows(ctx, session)
	if err != nil {
		projectedWindows, projectedPanes, ok := h.listProjectedWindows(ctx, session)
		if ok {
			managedRows, managedErr := h.listManagedTmuxWindows(ctx, session)
			if managedErr != nil {
				slog.Warn("store.ListManagedTmuxWindowsBySession failed", keySession, session, "err", managedErr)
			}
			writeData(w, http.StatusOK, map[string]any{
				keyDegraded: true, "windows": projectedWindowsToEnriched(projectedWindows, projectedPanes, store.ManagedWindowsByRuntime(managedRows)),
			})
			return
		}
		writeTmuxError(w, err)
		return
	}

	managedRows, managedErr := h.reconcileManagedTmuxWindows(ctx, session, windows)
	if managedErr != nil {
		slog.Warn("failed to reconcile managed tmux windows", keySession, session, "err", managedErr)
		managedRows = nil
	}
	managedByRuntime := store.ManagedWindowsByRuntime(managedRows)

	projectedWindows, _, canOverlay := h.listProjectedWindows(ctx, session)
	projectedByIndex := make(map[int]store.WatchtowerWindow)
	if canOverlay && sameProjectedWindowSet(windows, projectedWindows) {
		projectedByIndex = make(map[int]store.WatchtowerWindow, len(projectedWindows))
		for _, row := range projectedWindows {
			projectedByIndex[row.WindowIndex] = row
		}
	}

	resp := make([]enrichedWindow, 0, len(windows))
	for _, row := range windows {
		presentation := presentationForLiveWindow(row, managedByRuntime)
		projected, hasProjected := projectedByIndex[row.Index]
		activityAt := ""
		unreadPanes := 0
		hasUnread := false
		var rev int64
		if hasProjected {
			activityAt = projected.WindowActivityAt.Format(time.RFC3339)
			unreadPanes = projected.UnreadPanes
			hasUnread = projected.HasUnread
			rev = projected.Rev
		}
		resp = append(resp, enrichedWindow{
			Session:         row.Session,
			Index:           row.Index,
			Name:            row.Name,
			DisplayName:     presentation.displayName,
			DisplayIcon:     presentation.displayIcon,
			TmuxWindowID:    strings.TrimSpace(row.ID),
			Managed:         presentation.managed,
			ManagedWindowID: presentation.managedWindowID,
			LauncherID:      presentation.launcherID,
			Active:          row.Active,
			Panes:           row.Panes,
			Layout:          row.Layout,
			UnreadPanes:     unreadPanes,
			HasUnread:       hasUnread,
			Rev:             rev,
			ActivityAt:      activityAt,
		})
	}
	identity := ""
	if len(windows) > 0 {
		identity = tmux.SessionIdentity(h.sessions.User(session), windows[0].Runtime)
	}
	writeData(w, http.StatusOK, map[string]any{"sessionIdentity": identity, keyReadStarted: readStartedUs, keyDegraded: false, "windows": resp})
}

func (h *Handler) listPanes(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	readStartedUs := time.Now().UnixMicro()
	if !h.uniqueSessionOwner(ctx, w, session, h.sessions.User(session)) {
		return
	}
	panes, err := h.tmuxForUser(h.sessions.User(session)).ListPanes(ctx, session)
	if err != nil {
		projectedPanes, ok := h.listProjectedPanes(ctx, session)
		if ok {
			writeData(w, http.StatusOK, map[string]any{
				keyDegraded: true, "panes": projectedPanesToEnriched(projectedPanes),
			})
			return
		}
		writeTmuxError(w, err)
		return
	}

	projectedPanes, canOverlay := h.listProjectedPanes(ctx, session)
	projectedByID := make(map[string]store.WatchtowerPane)
	if canOverlay && sameProjectedPaneSet(panes, projectedPanes) {
		projectedByID = make(map[string]store.WatchtowerPane, len(projectedPanes))
		for _, row := range projectedPanes {
			projectedByID[strings.TrimSpace(row.PaneID)] = row
		}
	}

	resp := make([]enrichedPane, 0, len(panes))
	for _, row := range panes {
		projected, hasProjected := projectedByID[strings.TrimSpace(row.PaneID)]
		tailPreview := ""
		var revision int64
		var seenRevision int64
		hasUnread := false
		changedAt := ""
		if hasProjected {
			tailPreview = projected.TailPreview
			revision = projected.Revision
			seenRevision = projected.SeenRevision
			hasUnread = projected.Revision > projected.SeenRevision
			changedAt = projected.ChangedAt.Format(time.RFC3339)
		}
		resp = append(resp, enrichedPane{
			Session:     row.Session,
			WindowIndex: row.WindowIndex, WindowID: row.WindowID, WindowActive: row.WindowActive,
			PaneIndex:      row.PaneIndex,
			PaneID:         row.PaneID,
			Title:          row.Title,
			Active:         row.Active,
			TTY:            row.TTY,
			CurrentPath:    row.CurrentPath,
			StartCommand:   row.StartCommand,
			CurrentCommand: row.CurrentCommand,
			TailPreview:    tailPreview,
			Revision:       revision,
			SeenRevision:   seenRevision,
			HasUnread:      hasUnread,
			ChangedAt:      changedAt,
		})
	}
	identity := ""
	if len(panes) > 0 {
		identity = tmux.SessionIdentity(h.sessions.User(session), panes[0].Runtime)
	}
	writeData(w, http.StatusOK, map[string]any{"sessionIdentity": identity, keyReadStarted: readStartedUs, keyDegraded: false, "panes": resp})
}

func (h *Handler) markSessionSeen(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}

	var req struct {
		Scope       string `json:"scope"`
		WindowIndex int    `json:"windowIndex"`
		PaneID      string `json:"paneId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	result, err := watchtower.MarkSeen(ctx, h.repo, h.emit, watchtower.MarkSeenInput{
		User:        h.sessions.User(session),
		Session:     session,
		Scope:       req.Scope,
		WindowIndex: req.WindowIndex,
		PaneID:      req.PaneID,
	})
	if err != nil {
		if errors.Is(err, watchtower.ErrInvalidInput) {
			writeError(w, http.StatusBadRequest, "INVALID_REQUEST", watchtower.ValidationMessage(err), nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to mark seen", nil)
		return
	}

	writeData(w, http.StatusOK, buildSeenResponsePayload(result))
}

func buildSeenResponsePayload(result watchtower.MarkSeenResult) map[string]any {
	response := map[string]any{
		keySession:   result.Session,
		keyScope:     result.Scope,
		"acked":      result.Acked,
		keyGlobalRev: result.GlobalRev,
	}
	if len(result.SessionPatches) > 0 {
		response["sessionPatches"] = result.SessionPatches
	}
	if len(result.InspectorPatches) > 0 {
		response["inspectorPatches"] = result.InspectorPatches
	}
	return response
}

func (h *Handler) selectWindow(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		windowTargetRequest
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	svc, target, ok := h.resolveWindowTarget(ctx, w, session, req.windowTargetRequest)
	if !ok {
		return
	}

	if err := svc.SelectWindow(ctx, target); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	payloadInspector := map[string]any{
		keySession:      session,
		keyAction:       "select-window",
		keyIndex:        target.Index,
		keyTmuxWindowID: target.ID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) selectPane(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req paneTargetRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.PaneID = strings.TrimSpace(req.PaneID)

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	svc, pane, ok := h.resolvePaneTarget(ctx, w, session, req)
	if !ok {
		return
	}
	if err := svc.SelectPane(ctx, pane); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	payloadInspector := map[string]any{
		keySession: session,
		keyAction:  "select-pane",
		keyPaneID:  req.PaneID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) renameWindow(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		windowTargetRequest
		Name string `json:"name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if !validate.WindowName(req.Name) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "window name must be 1-64 characters (letters, digits, dots, hyphens, underscores, spaces)", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	svc, target, ok := h.resolveWindowTarget(ctx, w, session, req.windowTargetRequest)
	if !ok {
		return
	}

	if err := svc.RenameWindow(ctx, target, req.Name); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	if managedWindow, ok, err := h.managedTmuxWindowForID(ctx, session, target.ID); err != nil {
		slog.Warn("failed to load managed tmux window after rename", keySession, session, keyIndex, target.Index, "err", err)
	} else if ok {
		if err := h.repo.UpdateManagedTmuxWindowName(ctx, managedWindow.ID, req.Name); err != nil {
			slog.Warn("failed to persist managed tmux window name", keySession, session, keyIndex, target.Index, "managedWindowId", managedWindow.ID, "err", err)
		}
	}
	payloadInspector := map[string]any{
		keySession:      session,
		keyAction:       "rename-window",
		keyIndex:        target.Index,
		keyTmuxWindowID: target.ID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	payloadSessions := map[string]any{keySession: session, keyAction: "window-meta"}
	setOperationID(payloadSessions, req.OperationID)
	h.emit(events.TypeTmuxSessions, payloadSessions)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) renamePane(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		paneTargetRequest
		Title string `json:"title"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.PaneID = strings.TrimSpace(req.PaneID)
	req.Title = strings.TrimSpace(req.Title)
	if !validate.PaneTitle(req.Title) {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "pane title must be 1-128 characters", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	svc, pane, ok := h.resolvePaneTarget(ctx, w, session, req.paneTargetRequest)
	if !ok {
		return
	}
	if err := svc.RenamePane(ctx, pane, req.Title); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	payloadInspector := map[string]any{
		keySession: session,
		keyAction:  "rename-pane",
		keyPaneID:  req.PaneID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	w.WriteHeader(http.StatusNoContent)
}

func defaultWindowName(sequence int) string {
	if sequence < 1 {
		sequence = 1
	}
	return fmt.Sprintf("win-%d", sequence)
}

func parseNamedSequence(name, prefix string) (int, bool) {
	trimmed := strings.TrimSpace(name)
	if !strings.HasPrefix(trimmed, prefix) {
		return 0, false
	}
	raw := strings.TrimPrefix(trimmed, prefix)
	if raw == "" {
		return 0, false
	}
	seq, err := strconv.Atoi(raw)
	if err != nil || seq < 1 {
		return 0, false
	}
	return seq, true
}

func nextWindowNameSequence(windows []tmux.Window) int {
	next := 1
	for _, window := range windows {
		seq, ok := parseNamedSequence(window.Name, "win-")
		if !ok {
			continue
		}
		if candidate := seq + 1; candidate > next {
			next = candidate
		}
	}
	return next
}

func defaultPaneTitle(paneID string) string {
	suffix := strings.TrimPrefix(strings.TrimSpace(paneID), "%")
	if suffix == "" {
		return "pan-0"
	}
	return "pan-" + suffix
}

func (h *Handler) newWindow(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req sessionTargetRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	svc, target, ok := h.resolveSessionTarget(ctx, w, session, req.SessionIdentity)
	if !ok {
		return
	}
	createdWindow, err := svc.NewWindow(ctx, target)
	if err != nil {
		writeWindowTargetError(w, err)
		return
	}

	windowNameSequence := createdWindow.Index + 1
	if windowNameSequence < 1 {
		windowNameSequence = 1
	}
	if windows, listErr := svc.ListWindows(ctx, session); listErr != nil {
		slog.Warn("failed to resolve window count for default name", keySession, session, keyIndex, createdWindow.Index, "err", listErr)
	} else if next := nextWindowNameSequence(windows); next > windowNameSequence {
		windowNameSequence = next
	}
	if h.repo != nil {
		allocatedSequence, allocErr := h.repo.AllocateNextWindowSequence(ctx, session, windowNameSequence)
		if allocErr != nil {
			slog.Warn("failed to allocate default window sequence", keySession, session, "min", windowNameSequence, "err", allocErr)
		} else {
			windowNameSequence = allocatedSequence
		}
	}
	windowName := defaultWindowName(windowNameSequence)
	if err := svc.RenameWindow(ctx, tmux.Window{ID: createdWindow.ID, Runtime: createdWindow.Runtime, Session: session}, windowName); err != nil {
		slog.Warn("failed to apply default window name", keySession, session, keyIndex, createdWindow.Index, keyName, windowName, "err", err)
	}
	if createdWindow.PaneID != "" {
		paneTitle := defaultPaneTitle(createdWindow.PaneID)
		if err := svc.RenamePane(ctx, tmux.Pane{Runtime: createdWindow.Runtime, WindowID: createdWindow.ID, PaneID: createdWindow.PaneID}, paneTitle); err != nil {
			slog.Warn("failed to apply default pane title", keySession, session, keyPaneID, createdWindow.PaneID, "title", paneTitle, "err", err)
		}
	}
	inspectorPayload := map[string]any{
		keySession: session,
		keyAction:  "new-window",
		keyIndex:   createdWindow.Index,
		keyPaneID:  createdWindow.PaneID,
	}
	setOperationID(inspectorPayload, req.OperationID)
	h.emit(events.TypeTmuxInspector, inspectorPayload)
	sessionsPayload := map[string]any{
		keySession: session,
		keyAction:  actionWindowCount,
	}
	setOperationID(sessionsPayload, req.OperationID)
	h.emit(events.TypeTmuxSessions, sessionsPayload)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) killWindow(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		windowTargetRequest
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	svc, target, ok := h.resolveWindowTarget(ctx, w, session, req.windowTargetRequest)
	if !ok {
		return
	}

	managedWindow, hasManagedWindow, managedErr := h.managedTmuxWindowForID(ctx, session, target.ID)
	if managedErr != nil {
		slog.Warn("failed to resolve managed tmux window before delete", keySession, session, keyIndex, target.Index, "err", managedErr)
	}

	if err := svc.KillWindow(ctx, target); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	if hasManagedWindow {
		if err := h.repo.DeleteManagedTmuxWindow(ctx, managedWindow.ID); err != nil {
			slog.Warn("failed to delete managed tmux window", keySession, session, keyIndex, target.Index, "managedWindowId", managedWindow.ID, "err", err)
		}
	}
	payloadInspector := map[string]any{
		keySession:      session,
		keyAction:       "kill-window",
		keyIndex:        target.Index,
		keyTmuxWindowID: target.ID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	payloadSessions := map[string]any{keySession: session, keyAction: actionWindowCount}
	setOperationID(payloadSessions, req.OperationID)
	h.emit(events.TypeTmuxSessions, payloadSessions)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) killPane(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req paneTargetRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.PaneID = strings.TrimSpace(req.PaneID)

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	svc, pane, ok := h.resolvePaneTarget(ctx, w, session, req)
	if !ok {
		return
	}
	if err := svc.KillPane(ctx, pane); err != nil {
		writeWindowTargetError(w, err)
		return
	}
	payloadInspector := map[string]any{
		keySession: session,
		keyAction:  "kill-pane",
		keyPaneID:  req.PaneID,
	}
	setOperationID(payloadInspector, req.OperationID)
	h.emit(events.TypeTmuxInspector, payloadInspector)
	payloadSessions := map[string]any{keySession: session, keyAction: "pane-count"}
	setOperationID(payloadSessions, req.OperationID)
	h.emit(events.TypeTmuxSessions, payloadSessions)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) splitPane(w http.ResponseWriter, r *http.Request) {
	session, ok := sessionParam(w, r)
	if !ok {
		return
	}

	var req struct {
		paneTargetRequest
		Direction string `json:"direction"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	req.PaneID = strings.TrimSpace(req.PaneID)
	req.Direction = strings.TrimSpace(strings.ToLower(req.Direction))
	req.OperationID = strings.TrimSpace(req.OperationID)
	if req.Direction != "vertical" && req.Direction != "horizontal" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "direction must be vertical or horizontal", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	svc, pane, ok := h.resolvePaneTarget(ctx, w, session, req.paneTargetRequest)
	if !ok {
		return
	}
	createdPaneID, err := svc.SplitPane(ctx, pane, req.Direction)
	if err != nil {
		writeWindowTargetError(w, err)
		return
	}
	if createdPaneID != "" {
		paneTitle := defaultPaneTitle(createdPaneID)
		pane.PaneID = createdPaneID
		if err := svc.RenamePane(ctx, pane, paneTitle); err != nil {
			slog.Warn("failed to apply default pane title", keySession, session, keyPaneID, createdPaneID, "title", paneTitle, "err", err)
		}
	}
	inspectorPayload := map[string]any{
		keySession:  session,
		keyAction:   "split-pane",
		keyPaneID:   req.PaneID,
		"createdId": createdPaneID,
		"direction": req.Direction,
	}
	setOperationID(inspectorPayload, req.OperationID)
	h.emit(events.TypeTmuxInspector, inspectorPayload)
	sessionsPayload := map[string]any{
		keySession: session,
		keyAction:  "pane-count",
	}
	setOperationID(sessionsPayload, req.OperationID)
	h.emit(events.TypeTmuxSessions, sessionsPayload)
	w.WriteHeader(http.StatusNoContent)
}
