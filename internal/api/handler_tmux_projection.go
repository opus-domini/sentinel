package api

import (
	"context"
	"log/slog"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
	"github.com/opus-domini/sentinel/internal/tmuxlifecycle"
)

func sameProjectedWindowSet(live []tmux.Window, projected []store.WatchtowerWindow) bool {
	if len(live) != len(projected) {
		return false
	}
	if len(live) == 0 {
		return false
	}
	projectedByIndex := make(map[int]string, len(projected))
	for _, row := range projected {
		projectedByIndex[row.WindowIndex] = row.TmuxWindowID
	}
	for _, row := range live {
		if id, ok := projectedByIndex[row.Index]; !ok || id != row.ID {
			return false
		}
	}
	return true
}

func sameProjectedPaneSet(live []tmux.Pane, projected []store.WatchtowerPane) bool {
	if len(live) != len(projected) {
		return false
	}
	if len(live) == 0 {
		return false
	}
	projectedByID := make(map[string]struct{}, len(projected))
	for _, row := range projected {
		projectedByID[strings.TrimSpace(row.PaneID)] = struct{}{}
	}
	for _, row := range live {
		if _, ok := projectedByID[strings.TrimSpace(row.PaneID)]; !ok {
			return false
		}
	}
	return true
}

func setOperationID(payload map[string]any, operationID string) {
	trimmed := strings.TrimSpace(operationID)
	if trimmed == "" {
		return
	}
	payload[keyOperationID] = trimmed
}

func projectedWindowsToEnriched(
	windows []store.WatchtowerWindow,
	panes []store.WatchtowerPane,
	managedByRuntime map[string]store.ManagedTmuxWindow,
) []enrichedWindow {
	paneCounts := make(map[int]int, len(windows))
	for _, pane := range panes {
		paneCounts[pane.WindowIndex]++
	}

	resp := make([]enrichedWindow, 0, len(windows))
	for _, row := range windows {
		presentation := presentationForProjectedWindow(row.Name, row.TmuxWindowID, managedByRuntime)
		resp = append(resp, enrichedWindow{
			Session:         row.SessionName,
			Index:           row.WindowIndex,
			Name:            row.Name,
			DisplayName:     presentation.displayName,
			DisplayIcon:     presentation.displayIcon,
			TmuxWindowID:    strings.TrimSpace(row.TmuxWindowID),
			Managed:         presentation.managed,
			ManagedWindowID: presentation.managedWindowID,
			LauncherID:      presentation.launcherID,
			Active:          row.Active,
			Panes:           paneCounts[row.WindowIndex],
			Layout:          row.Layout,
			UnreadPanes:     row.UnreadPanes,
			HasUnread:       row.HasUnread,
			Rev:             row.Rev,
			ActivityAt:      row.WindowActivityAt.Format(time.RFC3339),
		})
	}
	return resp
}

func projectedPanesToEnriched(panes []store.WatchtowerPane) []enrichedPane {
	resp := make([]enrichedPane, 0, len(panes))
	for _, row := range panes {
		resp = append(resp, enrichedPane{
			Session:        row.SessionName,
			WindowIndex:    row.WindowIndex,
			PaneIndex:      row.PaneIndex,
			PaneID:         row.PaneID,
			Title:          row.Title,
			Active:         row.Active,
			TTY:            row.TTY,
			CurrentPath:    row.CurrentPath,
			StartCommand:   row.StartCommand,
			CurrentCommand: row.CurrentCommand,
			TailPreview:    row.TailPreview,
			Revision:       row.Revision,
			SeenRevision:   row.SeenRevision,
			HasUnread:      row.Revision > row.SeenRevision,
			ChangedAt:      row.ChangedAt.Format(time.RFC3339),
		})
	}
	return resp
}

func (h *Handler) listProjectedWindows(ctx context.Context, session string) ([]store.WatchtowerWindow, []store.WatchtowerPane, bool) {
	if h.repo == nil {
		return nil, nil, false
	}

	windows, err := h.repo.ListWatchtowerWindowsForUser(ctx, h.sessions.User(session), session)
	if err != nil {
		slog.Warn("store.ListWatchtowerWindows failed", keySession, session, "err", err)
		return nil, nil, false
	}
	panes, err := h.repo.ListWatchtowerPanesForUser(ctx, h.sessions.User(session), session)
	if err != nil {
		slog.Warn("store.ListWatchtowerPanes failed", keySession, session, "err", err)
		return nil, nil, false
	}
	if len(windows) == 0 {
		return nil, nil, false
	}
	return windows, panes, true
}

func (h *Handler) listProjectedPanes(ctx context.Context, session string) ([]store.WatchtowerPane, bool) {
	if h.repo == nil {
		return nil, false
	}

	panes, err := h.repo.ListWatchtowerPanesForUser(ctx, h.sessions.User(session), session)
	if err != nil {
		slog.Warn("store.ListWatchtowerPanes failed", keySession, session, "err", err)
		return nil, false
	}
	if len(panes) == 0 {
		return nil, false
	}
	for i := range panes {
		panes[i].PaneID = strings.TrimPrefix(panes[i].PaneID, h.sessions.User(session)+":")
	}
	return panes, true
}

func (h *Handler) listSessions(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	readStartedUs := time.Now().UnixMicro()
	snapshot := h.loadEnrichedSessions(ctx)
	if len(snapshot.Sessions) > 0 || snapshot.Status == nowSourceCurrent || snapshot.Status == nowSourceStale {
		writeData(w, http.StatusOK, map[string]any{"sessions": snapshot.Sessions, "unavailableUsers": snapshot.UnavailableUsers, keyReadStarted: readStartedUs})
		return
	}
	if snapshot.Err != nil {
		writeTmuxError(w, snapshot.Err)
		return
	}
	writeError(w, http.StatusInternalServerError, string(tmux.ErrKindCommandFailed), "tmux command failed", nil)
}

func (h *Handler) loadSessionMetaMap(ctx context.Context, user string) map[string]store.SessionMeta {
	if h.repo == nil {
		return map[string]store.SessionMeta{}
	}
	meta, err := h.repo.GetSessionsByUser(ctx, user)
	if err != nil {
		slog.Warn("store.GetSessionsByUser failed", "err", err)
		return map[string]store.SessionMeta{}
	}
	return meta
}

type enrichedSessionsSnapshot struct {
	UnavailableUsers []string
	Sessions         []enrichedSession
	Status           string
	Message          string
	ObservedAt       time.Time
	Err              error
}

// Preserve the last owner until there is a complete observation of both accounts.
func (h *Handler) reconcileSessionOwners(ctx context.Context, result []enrichedSession, runtimeAvailable map[string]bool) {
	for i, item := range result {
		registered := h.sessions.User(item.Name)
		switch {
		case item.Degraded || registered == item.User:
			continue
		case !runtimeAvailable[registered]:
			result[i].Degraded = true
			result[i].SessionIdentity = ""
		case item.User == "":
			h.sessions.Unregister(ctx, item.Name)
		default:
			h.sessions.Register(ctx, item.Name, item.User)
		}
	}
}

// loadEnrichedSessions is the single session projection used by both the Tmux
// owner page and Now. It preserves Watchtower unread state, overlays live
// runtime sessions, and reports whether the result is fresh or only a usable
// persisted projection.
func (h *Handler) loadEnrichedSessions(ctx context.Context) enrichedSessionsSnapshot {
	stored := make(map[string]map[string]store.SessionMeta)
	projected := []store.WatchtowerSession{}
	if h.repo != nil {
		rows, err := h.repo.ListWatchtowerSessions(ctx)
		if err != nil {
			slog.Warn("store.ListWatchtowerSessions failed", "err", err)
		} else {
			projected = rows
		}
	}

	byScope := make(map[string]store.WatchtowerSession, len(projected))
	for _, row := range projected {
		byScope[lifecycleSessionKey(row.User, row.SessionName)] = row
	}
	liveSessionIDs := make(map[string]string)
	runtimeAvailable := make(map[string]bool)
	unavailable := []string{}
	result := make([]enrichedSession, 0, len(projected))
	activeNames := make([]string, 0, len(projected))
	seen := make(map[string]int)
	var runtimeErr error
	for _, user := range append([]string{""}, h.sessions.KnownUsers()...) {
		stored[user] = h.loadSessionMetaMap(ctx, user)
		svc := h.tmuxForUser(user)
		live, err := svc.ListSessions(ctx)
		if tmux.IsKind(err, tmux.ErrKindServerNotRunning) {
			err = nil
		}
		if user == "" {
			runtimeErr = err
		}
		if err != nil {
			unavailable = append(unavailable, user)
			continue
		}
		runtimeAvailable[user] = true
		if len(live) == 0 {
			continue
		}
		snapshots, _ := svc.ListActivePaneCommands(ctx)
		for _, sess := range live {
			key := lifecycleSessionKey(user, sess.Name)
			liveSessionIDs[key] = sess.ID
			if i, ok := seen[sess.Name]; ok {
				// Session paths are keyed by name. Do not advertise an ambiguous target.
				result[i].Degraded = true
				result[i].SessionIdentity = ""
				continue
			}
			seen[sess.Name] = len(result)

			activeNames = append(activeNames, sess.Name)
			snap := snapshots[sess.Name]
			var item enrichedSession
			if row, ok := byScope[key]; ok {
				item = h.projectedSessionToEnriched(ctx, row, stored[user][sess.Name])
				item.Windows = sess.Windows
				item.Attached = sess.Attached
				item.CreatedAt = sess.CreatedAt.Format(time.RFC3339)
				item.Panes = resolveSessionPaneCount(ctx, svc, sess.Name, snap.Panes, sess.Windows)
				item.Command = snap.Command
			} else {
				item = h.tmuxSessionToEnriched(ctx, svc, user, sess, snap, stored[user][sess.Name])
			}
			item.User = user
			item.SessionIdentity = tmux.SessionIdentity(user, sess.Runtime)
			result = append(result, item)
		}
	}
	h.reconcileSessionOwners(ctx, result, runtimeAvailable)
	for _, row := range projected {
		if !slices.Contains(unavailable, row.User) {
			continue
		}
		if _, exists := seen[row.SessionName]; exists {
			continue
		}
		item := h.projectedSessionToEnriched(ctx, row, stored[row.User][row.SessionName])
		item.Degraded = true
		seen[row.SessionName] = len(result)
		item.User = row.User
		result = append(result, item)
		activeNames = append(activeNames, row.SessionName)
	}
	h.overlaySessionLifecycles(result, liveSessionIDs, runtimeAvailable)

	if len(unavailable) == 0 {
		h.purgeStoredSessionsBestEffort(ctx, activeNames)
	}
	sortSessionsByStoredOrder(result)

	snapshot := enrichedSessionsSnapshot{UnavailableUsers: unavailable,
		Sessions:   result,
		Status:     nowSourceCurrent,
		ObservedAt: time.Now().UTC(),
	}
	switch {
	case runtimeErr == nil && len(unavailable) == 0:
		return snapshot
	case runtimeErr == nil:
		snapshot.Status = nowSourceStale
		snapshot.Message = "tmux_accounts_unavailable"
	case tmux.IsKind(runtimeErr, tmux.ErrKindNotFound):
		snapshot.Status = nowSourceNotConfigured
		snapshot.Message = "tmux_not_installed"
	case tmux.IsKind(runtimeErr, tmux.ErrKindServerNotRunning) && len(projected) == 0:
		// An installed tmux binary with no server is a fresh, empty runtime.
		snapshot.Status = nowSourceCurrent
	case len(projected) > 0:
		snapshot.Status = nowSourceStale
		snapshot.Message = "tmux_projection_stale"
		snapshot.ObservedAt = time.Time{}
		for _, row := range projected {
			if row.UpdatedAt.After(snapshot.ObservedAt) {
				snapshot.ObservedAt = row.UpdatedAt.UTC()
			}
		}
		if snapshot.ObservedAt.IsZero() {
			snapshot.ObservedAt = time.Now().UTC()
		}
	default:
		snapshot.Status = nowSourceUnavailable
		snapshot.Message = "tmux_unavailable"
	}
	snapshot.Err = runtimeErr
	return snapshot
}

func (h *Handler) overlaySessionLifecycles(
	sessions []enrichedSession,
	liveSessionIDs map[string]string,
	runtimeAvailable map[string]bool,
) {
	if h.lifecycle == nil {
		return
	}

	byTarget := make(map[string]tmuxlifecycle.Snapshot)
	byName := make(map[string]tmuxlifecycle.Snapshot)
	for _, snapshot := range h.lifecycle.Snapshot() {
		byTarget[lifecycleTargetKey(snapshot.User, snapshot.SessionID)] = snapshot
		byName[lifecycleSessionKey(snapshot.User, snapshot.SessionName)] = snapshot
	}

	for index := range sessions {
		user := strings.TrimSpace(sessions[index].User)
		nameKey := lifecycleSessionKey(user, sessions[index].Name)
		var (
			snapshot tmuxlifecycle.Snapshot
			found    bool
		)
		if runtimeAvailable[user] {
			sessionID := liveSessionIDs[nameKey]
			if sessionID != "" {
				snapshot, found = byTarget[lifecycleTargetKey(user, sessionID)]
			}
		} else {
			snapshot, found = byName[nameKey]
		}
		if found {
			sessions[index].Lifecycle = lifecycleProjection(snapshot)
		}
	}
}

func lifecycleProjection(snapshot tmuxlifecycle.Snapshot) *enrichedSessionLifecycle {
	projection := &enrichedSessionLifecycle{
		Mode:         "ephemeral",
		Source:       snapshot.Source,
		CleanupState: snapshot.State,
		ExpiresAt:    snapshot.ExpiresAt.UTC().Format(time.RFC3339),
	}
	if !snapshot.GraceUntil.IsZero() {
		projection.GraceUntil = snapshot.GraceUntil.UTC().Format(time.RFC3339)
	}
	return projection
}

func lifecycleSessionKey(user, sessionName string) string {
	return strings.TrimSpace(user) + "\x00" + strings.TrimSpace(sessionName)
}

func lifecycleTargetKey(user, sessionID string) string {
	return strings.TrimSpace(user) + "\x00" + strings.TrimSpace(sessionID)
}

func (h *Handler) projectedSessionToEnriched(ctx context.Context, row store.WatchtowerSession, meta store.SessionMeta) enrichedSession {
	hash := strings.TrimSpace(meta.Hash)
	lastContent := strings.TrimSpace(row.LastPreview)
	if lastContent == "" {
		lastContent = strings.TrimSpace(meta.LastContent)
	}
	if hash == "" {
		hash = tmux.SessionHash(row.SessionName, row.ActivityAt.Unix())
		h.initSessionMetaBestEffort(ctx, row.User, row.SessionName, hash, lastContent)
	}
	return enrichedSession{
		Name:          row.SessionName,
		Windows:       row.Windows,
		Panes:         row.Panes,
		Attached:      row.Attached,
		CreatedAt:     projectedCreatedAt(row).Format(time.RFC3339),
		ActivityAt:    row.ActivityAt.Format(time.RFC3339),
		Command:       "",
		Hash:          hash,
		LastContent:   lastContent,
		Icon:          meta.Icon,
		User:          row.User,
		SortOrder:     meta.SortOrder,
		UnreadWindows: row.UnreadWindows,
		UnreadPanes:   row.UnreadPanes,
		Rev:           row.Rev,
	}
}

func projectedCreatedAt(row store.WatchtowerSession) time.Time {
	createdAt := row.ActivityAt
	if row.LastPreviewAt.Before(createdAt) {
		return row.LastPreviewAt
	}
	return createdAt
}

func (h *Handler) tmuxSessionToEnriched(ctx context.Context, svc tmuxService, user string, sess tmux.Session, snap tmux.PaneSnapshot, meta store.SessionMeta) enrichedSession {
	hash := strings.TrimSpace(meta.Hash)
	lastContent := resolveSessionLastContent(ctx, svc, sess.Name, meta.LastContent)
	if hash == "" {
		hash = tmux.SessionHash(sess.Name, sess.CreatedAt.Unix())
		h.initSessionMetaBestEffort(ctx, user, sess.Name, hash, lastContent)
	}

	return enrichedSession{
		Name:          sess.Name,
		Windows:       sess.Windows,
		Panes:         resolveSessionPaneCount(ctx, svc, sess.Name, snap.Panes, sess.Windows),
		Attached:      sess.Attached,
		CreatedAt:     sess.CreatedAt.Format(time.RFC3339),
		ActivityAt:    sess.ActivityAt.Format(time.RFC3339),
		Command:       snap.Command,
		Hash:          hash,
		LastContent:   lastContent,
		Icon:          meta.Icon,
		User:          user,
		SortOrder:     meta.SortOrder,
		UnreadWindows: 0,
		UnreadPanes:   0,
		Rev:           0,
	}
}

func sortSessionsByStoredOrder(sessions []enrichedSession) {
	sort.SliceStable(sessions, func(left, right int) bool {
		leftOrder := sessions[left].SortOrder
		rightOrder := sessions[right].SortOrder
		switch {
		case leftOrder == rightOrder:
			return strings.ToLower(sessions[left].Name) < strings.ToLower(sessions[right].Name)
		case leftOrder == 0:
			return false
		case rightOrder == 0:
			return true
		default:
			return leftOrder < rightOrder
		}
	})
}

func resolveSessionLastContent(ctx context.Context, svc tmuxService, sessionName, fallback string) string {
	lastContent := strings.TrimSpace(fallback)
	captured, err := svc.CapturePane(ctx, sessionName)
	if err != nil {
		return lastContent
	}
	trimmed := strings.TrimSpace(captured)
	if trimmed == "" {
		return lastContent
	}
	return trimmed
}

func resolveSessionPaneCount(ctx context.Context, svc tmuxService, sessionName string, projectedPanes, windowFallback int) int {
	if projectedPanes > 0 {
		return projectedPanes
	}
	paneList, err := svc.ListPanes(ctx, sessionName)
	if err != nil {
		return windowFallback
	}
	return len(paneList)
}

// initSessionMetaBestEffort persists the session hash the first time a session
// is seen. Listing sessions is otherwise a read: re-upserting every row on every
// GET /api/tmux/sessions and /api/now cost one write transaction per session per
// request on the single SQLite connection, and rewrote values that were already
// identical. last_preview belongs to the watchtower, so it is only seeded here.
func (h *Handler) initSessionMetaBestEffort(ctx context.Context, user, sessionName, hash, lastContent string) {
	if h.repo == nil {
		return
	}
	if err := h.repo.UpsertSessionForUser(ctx, user, sessionName, hash, lastContent); err != nil {
		slog.Warn("store.UpsertSession failed", keySession, sessionName, "err", err)
	}
}

func (h *Handler) purgeStoredSessionsBestEffort(ctx context.Context, activeNames []string) {
	if h.repo == nil {
		return
	}
	if err := h.repo.Purge(ctx, activeNames); err != nil {
		slog.Warn("store.Purge failed", "err", err)
	}
}
