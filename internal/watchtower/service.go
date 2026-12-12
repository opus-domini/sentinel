package watchtower

import (
	"context"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/tmux"
)

const (
	keySession   = "session"
	keySessions  = "sessions"
	keyAction    = "action"
	keyGlobalRev = "globalRev"
)

const (
	defaultTickInterval   = time.Second
	defaultCaptureLines   = 80
	defaultCaptureTimeout = 150 * time.Millisecond
	defaultJournalRows    = 300
	// journalPruneInterval amortizes the retention DELETE: it removes a whole
	// batch in one statement, so running it every tick scanned the retention
	// index for nothing on the ticks that inserted nothing.
	journalPruneInterval = 50

	runtimeGlobalRevKey = "global_rev"
)

type tmuxClient interface {
	ListSessions(ctx context.Context) ([]tmux.Session, error)
	ListWindows(ctx context.Context, session string) ([]tmux.Window, error)
	ListPanes(ctx context.Context, session string) ([]tmux.Pane, error)
	CapturePaneLines(ctx context.Context, target string, lines int) (string, error)
}

// projectionRepo covers projection writes and purges.
type projectionRepo interface {
	WriteWatchtowerSessionProjection(ctx context.Context, projection store.WatchtowerSessionProjection) error
	PurgeWatchtowerSessionsByScope(ctx context.Context, active []store.WatchtowerSessionScope, unavailable map[string]bool) ([]store.WatchtowerSessionScope, error)
}

// paneRepo covers pane state reads and presence lookups.
type paneRepo interface {
	ListWatchtowerPanesForUser(ctx context.Context, user, sessionName string) ([]store.WatchtowerPane, error)

	GetWatchtowerSessionForUser(ctx context.Context, user, sessionName string) (store.WatchtowerSession, error)

	ListWatchtowerWindowsForUser(ctx context.Context, user, sessionName string) ([]store.WatchtowerWindow, error)
	ListWatchtowerPresenceBySession(ctx context.Context, sessionName string) ([]store.WatchtowerPresence, error)

	ListManagedTmuxWindowsBySessionForUser(ctx context.Context, user, sessionName string) ([]store.ManagedTmuxWindow, error)
	UpdateManagedTmuxWindowRuntime(ctx context.Context, id, tmuxWindowID string, lastWindowIndex int) error
	DeleteManagedTmuxWindowsMissingRuntime(ctx context.Context, sessionName string, liveWindowIDs []string) error
	DeleteManagedTmuxWindowsMissingRuntimeForUser(ctx context.Context, user, sessionName string, liveWindowIDs []string) error
}

// journalRepo covers journal insert and prune operations.
type journalRepo interface {
	InsertWatchtowerJournal(ctx context.Context, row store.WatchtowerJournalWrite) (int64, error)
	PruneWatchtowerJournalRows(ctx context.Context, maxRows int) (int64, error)
	PruneWatchtowerPresence(ctx context.Context, now time.Time) (int64, error)
}

// runtimeRepo covers key-value runtime state.
type runtimeRepo interface {
	GetWatchtowerRuntimeValue(ctx context.Context, key string) (string, error)
	SetWatchtowerRuntimeValue(ctx context.Context, key, value string) error
}

// watchtowerStore is the composite data-access interface used by Service.
type watchtowerStore interface {
	projectionRepo
	paneRepo
	journalRepo
	runtimeRepo
}

// Compile-time check: *store.Store satisfies watchtowerStore.
var _ watchtowerStore = (*store.Store)(nil)

// CollectFunc represents collect func data.
type CollectFunc func(ctx context.Context) error

// Options represents options data.
type Options struct {
	TickInterval   time.Duration
	CaptureLines   int
	CaptureTimeout time.Duration
	JournalRows    int
	Collect        CollectFunc
	Publish        func(eventType string, payload map[string]any)

	// UserProvider returns the list of OS users with active multi-user sessions.
	// Called periodically to discover which additional tmux servers to scan.
	// Returns nil or empty when no multi-user sessions exist.
	UserProvider func(ctx context.Context) []string
}

// Service represents service data.
type Service struct {
	store   watchtowerStore
	tmux    tmuxClient
	options Options

	startOnce sync.Once
	stopOnce  sync.Once

	stopFn context.CancelFunc
	doneCh chan struct{}

	// userCache holds the last resolved multi-user list with a TTL.
	userCache     []string
	userCacheTime time.Time

	// journalWrites counts journal rows inserted since the last prune. Only the
	// collector loop touches it, so it needs no lock.
	journalWrites int
}

type windowAggregate struct {
	unreadPanes int
	latestAt    time.Time
}

type taggedSession struct {
	tmux.Session
	client tmuxClient
	user   string // "" for default
}

func (s *Service) resolveUsers(ctx context.Context) []string {
	if s.options.UserProvider == nil {
		return nil
	}
	if time.Since(s.userCacheTime) < 10*time.Second {
		return s.userCache
	}
	users := s.options.UserProvider(ctx)
	s.userCache = users
	s.userCacheTime = time.Now()
	return users
}

func qualifyPaneID(user, paneID string) string {
	if user == "" || paneID == "" {
		return paneID
	}
	return user + ":" + paneID
}

// New creates a new service value.
func New(st watchtowerStore, tm tmuxClient, options Options) *Service {
	if options.TickInterval <= 0 {
		options.TickInterval = defaultTickInterval
	}
	if options.CaptureLines <= 0 {
		options.CaptureLines = defaultCaptureLines
	}
	if options.CaptureTimeout <= 0 {
		options.CaptureTimeout = defaultCaptureTimeout
	}
	if options.JournalRows <= 0 {
		options.JournalRows = defaultJournalRows
	}
	return &Service{
		store:   st,
		tmux:    tm,
		options: options,
	}
}

// Start starts value.
func (s *Service) Start(parent context.Context) {
	if s == nil {
		return
	}
	s.startOnce.Do(func() {
		ctx, cancel := context.WithCancel(parent)
		s.stopFn = cancel
		s.doneCh = make(chan struct{})

		go func() {
			defer close(s.doneCh)
			if err := s.collect(ctx); err != nil {
				slog.Warn("watchtower initial collect failed", "err", err)
			}

			ticker := time.NewTicker(s.options.TickInterval)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					if err := s.collect(ctx); err != nil {
						slog.Warn("watchtower collect failed", "err", err)
					}
				}
			}
		}()
	})
}

// Stop stops value.
func (s *Service) Stop(ctx context.Context) {
	if s == nil {
		return
	}
	s.stopOnce.Do(func() {
		if s.stopFn != nil {
			s.stopFn()
		}
		if s.doneCh == nil {
			return
		}
		select {
		case <-s.doneCh:
		case <-ctx.Done():
		}
	})
}

func (s *Service) collect(ctx context.Context) error {
	if s == nil {
		return nil
	}
	if s.options.Collect != nil {
		return s.options.Collect(ctx)
	}
	started := time.Now()
	err := s.collectOnce(ctx)
	slog.Debug("watchtower collection", "elapsed_us", time.Since(started).Microseconds())
	return err
}

func (s *Service) collectOnce(ctx context.Context) error {
	if s == nil || s.store == nil || s.tmux == nil {
		return nil
	}
	s.prunePresenceBestEffort(ctx)

	tagged, unavailable, proceed, err := s.listCollectSessions(ctx)
	if err != nil {
		return err
	}
	if !proceed {
		return nil
	}

	summary := s.collectSessionsProjection(ctx, tagged)
	removed, err := s.store.PurgeWatchtowerSessionsByScope(ctx, summary.activeScopes, unavailable)
	if err != nil {
		return err
	}

	counts := make(map[string]int)
	for _, scope := range summary.activeScopes {
		counts[scope.SessionName]++
	}
	ambiguous := false
	for _, scope := range summary.activeScopes {
		if counts[scope.SessionName] > 1 {
			if _, ok := summary.captured[scope]; ok {
				ambiguous = true
			}
			delete(summary.captured, scope)
		}
	}
	if ambiguous && s.options.Publish != nil {
		s.options.Publish(events.TypeTmuxSessions, map[string]any{keyAction: "ambiguous"})
	}
	for _, scope := range removed {
		delete(summary.captured, store.WatchtowerSessionScope{SessionName: scope.SessionName})
		summary.changedSessions = append(summary.changedSessions, scope.SessionName)
	}
	if len(removed) > 0 && s.options.Publish != nil {
		s.options.Publish(events.TypeTmuxSessions, map[string]any{keyAction: "removed", keySessions: summary.activeSessions})
	}
	globalRev, err := s.persistActivityJournal(ctx, summary)
	if err != nil {
		return err
	}

	// Only prune after rows were actually inserted, and only every
	// journalPruneInterval insertions: the DELETE removes a whole batch in one
	// statement, so running it on every tick scanned the retention index for
	// nothing on the ticks that wrote nothing.
	if len(summary.changedSessions) > 0 {
		s.journalWrites += len(summary.changedSessions)
		if s.journalWrites >= journalPruneInterval {
			s.journalWrites = 0
			s.pruneRetentionBestEffort(ctx)
		}
	}
	s.publishCollectEvents(ctx, summary, globalRev)
	return nil
}

type collectSummary struct {
	captured                    map[store.WatchtowerSessionScope]int64
	activeScopes                []store.WatchtowerSessionScope
	activeSessions              []string
	changedSessions             []string
	activeWindowChangedSessions []string
}

func (s *Service) prunePresenceBestEffort(ctx context.Context) {
	if _, err := s.store.PruneWatchtowerPresence(ctx, time.Now().UTC()); err != nil {
		slog.Warn("watchtower prune presence failed", "err", err)
	}
}

func (s *Service) listCollectSessions(ctx context.Context) ([]taggedSession, map[string]bool, bool, error) {
	unavailable := make(map[string]bool)
	var tagged []taggedSession
	anySourceReachable := false

	sessions, err := s.tmux.ListSessions(ctx)
	if err != nil {
		unavailable[""] = true
	} else {
		anySourceReachable = true
		for _, sess := range sessions {
			tagged = append(tagged, taggedSession{Session: sess, client: s.tmux})
		}
	}

	for _, user := range s.resolveUsers(ctx) {
		userClient := tmux.Service{User: user}
		userSessions, userErr := userClient.ListSessions(ctx)
		if userErr != nil {
			unavailable[user] = true
			if tmux.IsKind(userErr, tmux.ErrKindServerNotRunning) || tmux.IsKind(userErr, tmux.ErrKindNotFound) {
				slog.Debug("watchtower: user tmux server not running", "user", user)
				continue
			}
			slog.Warn("watchtower: list sessions for user failed", "user", user, "err", userErr)
			continue
		}
		anySourceReachable = true
		for _, sess := range userSessions {
			tagged = append(tagged, taggedSession{Session: sess, client: userClient, user: user})
		}
	}

	if !anySourceReachable && err != nil && !tmux.IsKind(err, tmux.ErrKindServerNotRunning) && !tmux.IsKind(err, tmux.ErrKindNotFound) {
		return nil, nil, false, err
	}
	return tagged, unavailable, anySourceReachable, nil
}

func (s *Service) collectSessionsProjection(ctx context.Context, sessions []taggedSession) collectSummary {
	summary := collectSummary{
		captured:        make(map[store.WatchtowerSessionScope]int64),
		activeScopes:    make([]store.WatchtowerSessionScope, 0, len(sessions)),
		activeSessions:  make([]string, 0, len(sessions)),
		changedSessions: make([]string, 0, len(sessions)),
	}
	for _, ts := range sessions {
		result, collectErr := s.collectSession(ctx, ts)
		if collectErr != nil {
			slog.Warn("watchtower collect session failed", "session", ts.Name, "user", ts.user, "err", collectErr)
		}
		if !result.keep {
			continue
		}
		summary.activeScopes = append(summary.activeScopes, store.WatchtowerSessionScope{
			User:        ts.user,
			SessionName: ts.Name,
		})
		summary.activeSessions = append(summary.activeSessions, ts.Name)
		if result.changed {
			summary.captured[store.WatchtowerSessionScope{User: ts.user, SessionName: ts.Name}] = result.capturedUs
			summary.changedSessions = append(summary.changedSessions, ts.Name)
		}
		if result.activeWindowSwitched {
			summary.activeWindowChangedSessions = append(summary.activeWindowChangedSessions, ts.Name)
		}
	}
	return summary
}

func (s *Service) persistActivityJournal(ctx context.Context, summary collectSummary) (int64, error) {
	changedSessions := summary.changedSessions
	if len(changedSessions) == 0 {
		return 0, nil
	}

	currentRev, err := s.currentGlobalRev(ctx)
	if err != nil {
		return 0, err
	}
	now := time.Now().UTC()
	for _, sessionName := range changedSessions {
		kind := "activity"
		if _, ok := summary.captured[store.WatchtowerSessionScope{SessionName: sessionName}]; !ok {
			kind = "invalidate"
		}
		currentRev++
		if _, err := s.store.InsertWatchtowerJournal(ctx, store.WatchtowerJournalWrite{
			GlobalRev:  currentRev,
			EntityType: keySession,
			Session:    sessionName,
			WindowIdx:  -1,
			ChangeKind: kind,
			ChangedAt:  now,
		}); err != nil {
			return 0, err
		}
	}
	if err := s.store.SetWatchtowerRuntimeValue(ctx, runtimeGlobalRevKey, strconv.FormatInt(currentRev, 10)); err != nil {
		return 0, err
	}
	return currentRev, nil
}

func (s *Service) pruneRetentionBestEffort(ctx context.Context) {
	if _, err := s.store.PruneWatchtowerJournalRows(ctx, s.options.JournalRows); err != nil {
		slog.Warn("watchtower prune journal failed", "err", err)
	}
}

func (s *Service) publishCollectEvents(ctx context.Context, summary collectSummary, globalRev int64) {
	if s.options.Publish == nil {
		return
	}

	if len(summary.changedSessions) > 0 {
		scopes := make([]store.WatchtowerSessionScope, 0, len(summary.captured))
		for _, scope := range summary.activeScopes {
			if _, changed := summary.captured[scope]; changed {
				scopes = append(scopes, scope)
			}
		}
		if len(scopes) == 0 {
			return
		}
		sessionPatches := s.buildSessionActivityPatches(ctx, scopes)
		inspectorPatches := s.buildInspectorActivityPatches(ctx, scopes)
		// Structural hints may arrive after a newer live response. Preserve when
		// the collector actually read each account, independent of publication.
		for _, batch := range [][]map[string]any{sessionPatches, inspectorPatches} {
			for _, patch := range batch {
				user, _ := patch["user"].(string)
				name, _ := patch["name"].(string)
				if name == "" {
					name, _ = patch[keySession].(string)
				}
				if us := summary.captured[store.WatchtowerSessionScope{User: user, SessionName: name}]; us > 0 {
					patch["capturedUs"] = us
				}
			}
		}
		s.options.Publish(events.TypeTmuxSessions, map[string]any{
			keyAction:          "activity",
			keySessions:        summary.changedSessions,
			keyGlobalRev:       globalRev,
			"sessionPatches":   sessionPatches,
			"inspectorPatches": inspectorPatches,
		})
		s.options.Publish(events.TypeTmuxActivity, map[string]any{
			keyGlobalRev:       globalRev,
			keySessions:        summary.changedSessions,
			"sessionPatches":   sessionPatches,
			"inspectorPatches": inspectorPatches,
		})
	}

	// Notify the frontend that the active window changed externally so it
	// can schedule a refreshInspector and reconcile any stale overrides.
	for _, sessionName := range summary.activeWindowChangedSessions {
		s.options.Publish(events.TypeTmuxInspector, map[string]any{
			keySession: sessionName,
			keyAction:  "active-window-changed",
		})
	}
}

func (s *Service) buildSessionActivityPatches(ctx context.Context, sessionNames []store.WatchtowerSessionScope) []map[string]any {
	if s == nil || s.store == nil || len(sessionNames) == 0 {
		return nil
	}

	patches := make([]map[string]any, 0, len(sessionNames))
	for _, name := range sessionNames {
		sessionName := strings.TrimSpace(name.SessionName)
		if sessionName == "" {
			continue
		}
		row, err := s.store.GetWatchtowerSessionForUser(ctx, name.User, sessionName)
		if err != nil {
			slog.Warn("watchtower session patch build failed", "session", sessionName, "err", err)
			continue
		}
		patches = append(patches, store.BuildWatchtowerSessionActivityPatch(row))
	}
	return patches
}

func (s *Service) buildInspectorActivityPatches(ctx context.Context, sessionNames []store.WatchtowerSessionScope) []map[string]any {
	if s == nil || s.store == nil || len(sessionNames) == 0 {
		return nil
	}

	patches := make([]map[string]any, 0, len(sessionNames))
	for _, name := range sessionNames {
		sessionName := strings.TrimSpace(name.SessionName)
		if sessionName == "" {
			continue
		}
		windows, winErr := s.store.ListWatchtowerWindowsForUser(ctx, name.User, sessionName)
		if winErr != nil {
			slog.Warn("watchtower inspector patch windows build failed", "session", sessionName, "err", winErr)
			continue
		}
		panes, paneErr := s.store.ListWatchtowerPanesForUser(ctx, name.User, sessionName)
		if paneErr != nil {
			slog.Warn("watchtower inspector patch panes build failed", "session", sessionName, "err", paneErr)
			continue
		}
		managed, managedErr := s.store.ListManagedTmuxWindowsBySessionForUser(ctx, name.User, sessionName)
		if managedErr != nil {
			slog.Warn("watchtower inspector patch managed windows build failed", "session", sessionName, "err", managedErr)
			managed = nil
		}
		patches = append(patches, store.BuildWatchtowerInspectorPatchWithManaged(sessionName, windows, panes, store.ManagedWindowsByRuntime(managed)))
	}
	return patches
}

type sessionResult struct {
	keep, changed, activeWindowSwitched bool
	capturedUs                          int64
}

func (s *Service) collectSession(ctx context.Context, ts taggedSession) (sessionResult, error) {
	state, keep, err := s.prepareCollectSessionState(ctx, ts)
	result := sessionResult{keep: keep}
	if err != nil || !keep {
		return result, err
	}
	changed, err := state.collect()
	if err == nil {
		result.changed = changed
		result.activeWindowSwitched = state.activeWindowSwitched
		result.capturedUs = state.now.UnixMicro()
	}
	return result, err
}

func (s *Service) currentGlobalRev(ctx context.Context) (int64, error) {
	raw, err := s.store.GetWatchtowerRuntimeValue(ctx, runtimeGlobalRevKey)
	if err != nil {
		return 0, err
	}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, nil
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return 0, err
	}
	return value, nil
}
