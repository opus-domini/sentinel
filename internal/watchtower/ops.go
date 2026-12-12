package watchtower

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/validate"
)

// ErrInvalidInput indicates a caller-supplied presence or mark-seen payload
// failed domain validation.
var ErrInvalidInput = errors.New("invalid watchtower input")

// PresenceWriter persists client terminal focus/visibility state.
type PresenceWriter interface {
	UpsertWatchtowerPresence(ctx context.Context, row store.WatchtowerPresenceWrite) error
}

// ActivityPatchReader reads session and inspector activity patches.
type ActivityPatchReader interface {
	GetWatchtowerSessionActivityPatch(ctx context.Context, user, sessionName string) (map[string]any, error)
	GetWatchtowerInspectorPatch(ctx context.Context, user, sessionName string) (map[string]any, error)
}

// SeenStore covers mark-seen writes, global revision lookup, and activity patches.
type SeenStore interface {
	ActivityPatchReader
	WatchtowerGlobalRevision(ctx context.Context) (int64, error)
	MarkWatchtowerPaneSeen(ctx context.Context, user, sessionName, paneID string) (bool, error)
	MarkWatchtowerWindowSeen(ctx context.Context, user, sessionName string, windowIndex int) (bool, error)
	MarkWatchtowerSessionSeen(ctx context.Context, user, sessionName string) (bool, error)
}

// PresenceInput describes one client terminal presence heartbeat.
type PresenceInput struct {
	User        string
	TerminalID  string
	SessionName string
	WindowIndex int
	PaneID      string
	Visible     bool
	Focused     bool
}

// RecordPresence validates and persists a terminal presence heartbeat and
// returns its expiration timestamp.
func RecordPresence(ctx context.Context, repo PresenceWriter, input PresenceInput) (time.Time, error) {
	input.TerminalID = strings.TrimSpace(input.TerminalID)
	input.SessionName = strings.TrimSpace(input.SessionName)
	input.PaneID = strings.TrimSpace(input.PaneID)

	if input.TerminalID == "" {
		return time.Time{}, fmt.Errorf("%w: terminalId is required", ErrInvalidInput)
	}
	if input.SessionName != "" && !validate.SessionName(input.SessionName) {
		return time.Time{}, fmt.Errorf("%w: invalid session name", ErrInvalidInput)
	}
	if input.WindowIndex < -1 {
		return time.Time{}, fmt.Errorf("%w: windowIndex must be >= -1", ErrInvalidInput)
	}
	if input.PaneID != "" && !strings.HasPrefix(input.PaneID, "%") {
		return time.Time{}, fmt.Errorf("%w: paneId must start with %%", ErrInvalidInput)
	}

	now := time.Now().UTC()
	expiresAt := now.Add(events.PresenceExpiry)
	if err := repo.UpsertWatchtowerPresence(ctx, store.WatchtowerPresenceWrite{
		TerminalID:  input.TerminalID,
		SessionName: input.SessionName,
		WindowIndex: input.WindowIndex,
		PaneID:      qualifyPaneID(input.User, input.PaneID),
		Visible:     input.Visible,
		Focused:     input.Focused,
		UpdatedAt:   now,
		ExpiresAt:   expiresAt,
	}); err != nil {
		return time.Time{}, err
	}
	return expiresAt, nil
}

// MarkSeenInput describes a client request to acknowledge unread output.
type MarkSeenInput struct {
	User        string
	Session     string
	Scope       string
	WindowIndex int
	PaneID      string
}

// MarkSeenResult reports the persisted outcome and delta patches for a seen ack.
type MarkSeenResult struct {
	Session          string
	Scope            string
	Acked            bool
	GlobalRev        int64
	SessionPatches   []map[string]any
	InspectorPatches []map[string]any
}

// ValidateMarkSeen validates a mark-seen request and returns a normalized copy.
func ValidateMarkSeen(input MarkSeenInput) (MarkSeenInput, error) {
	input.Session = strings.TrimSpace(input.Session)
	input.Scope = strings.ToLower(strings.TrimSpace(input.Scope))
	input.PaneID = strings.TrimSpace(input.PaneID)

	if !validate.SessionName(input.Session) {
		return MarkSeenInput{}, fmt.Errorf("%w: invalid session name", ErrInvalidInput)
	}
	if input.Scope == "" {
		return MarkSeenInput{}, fmt.Errorf("%w: scope is required", ErrInvalidInput)
	}
	switch input.Scope {
	case "pane":
		if !strings.HasPrefix(input.PaneID, "%") {
			return MarkSeenInput{}, fmt.Errorf("%w: paneId must start with %%", ErrInvalidInput)
		}
	case "window":
		if input.WindowIndex < 0 {
			return MarkSeenInput{}, fmt.Errorf("%w: windowIndex must be >= 0", ErrInvalidInput)
		}
	case keySession:
	default:
		return MarkSeenInput{}, fmt.Errorf("%w: scope must be pane, window, or session", ErrInvalidInput)
	}
	return input, nil
}

// MarkSeen validates and records a seen acknowledgement, gathers the resulting
// session/inspector patches, and publishes watchtower events when acked.
func MarkSeen(
	ctx context.Context,
	repo SeenStore,
	publish func(eventType string, payload map[string]any),
	input MarkSeenInput,
) (MarkSeenResult, error) {
	normalized, err := ValidateMarkSeen(input)
	if err != nil {
		return MarkSeenResult{}, err
	}

	var acked bool
	switch normalized.Scope {
	case "pane":
		acked, err = repo.MarkWatchtowerPaneSeen(ctx, normalized.User, normalized.Session, qualifyPaneID(normalized.User, normalized.PaneID))
	case "window":
		acked, err = repo.MarkWatchtowerWindowSeen(ctx, normalized.User, normalized.Session, normalized.WindowIndex)
	default:
		acked, err = repo.MarkWatchtowerSessionSeen(ctx, normalized.User, normalized.Session)
	}
	if err != nil {
		return MarkSeenResult{}, err
	}

	globalRev, _ := repo.WatchtowerGlobalRevision(ctx)
	sessionPatches, inspectorPatches := CollectActivityPatches(ctx, repo, []store.WatchtowerSessionScope{{User: normalized.User, SessionName: normalized.Session}})

	if acked && publish != nil {
		publish(events.TypeTmuxInspector, map[string]any{
			keySession: normalized.Session,
			keyAction:  "seen",
			"scope":    normalized.Scope,
		})
		sessionsPayload := map[string]any{
			keySession:   normalized.Session,
			keyAction:    "seen",
			"scope":      normalized.Scope,
			keyGlobalRev: globalRev,
		}
		if len(sessionPatches) > 0 {
			sessionsPayload["sessionPatches"] = sessionPatches
		}
		if len(inspectorPatches) > 0 {
			sessionsPayload["inspectorPatches"] = inspectorPatches
		}
		publish(events.TypeTmuxSessions, sessionsPayload)
	}

	return MarkSeenResult{
		Session:          normalized.Session,
		Scope:            normalized.Scope,
		Acked:            acked,
		GlobalRev:        globalRev,
		SessionPatches:   sessionPatches,
		InspectorPatches: inspectorPatches,
	}, nil
}

// CollectActivityPatches builds session and inspector activity patches for the
// specified sessions, skipping any session whose patch lookup fails.
func CollectActivityPatches(ctx context.Context, repo ActivityPatchReader, sessions []store.WatchtowerSessionScope) ([]map[string]any, []map[string]any) {
	if repo == nil || len(sessions) == 0 {
		return nil, nil
	}
	sessionPatches := make([]map[string]any, 0, len(sessions))
	inspectorPatches := make([]map[string]any, 0, len(sessions))
	for _, session := range sessions {
		if patch, err := repo.GetWatchtowerSessionActivityPatch(ctx, session.User, session.SessionName); err == nil {
			sessionPatches = append(sessionPatches, patch)
		}
		if patch, err := repo.GetWatchtowerInspectorPatch(ctx, session.User, session.SessionName); err == nil {
			inspectorPatches = append(inspectorPatches, patch)
		}
	}
	return sessionPatches, inspectorPatches
}

// ValidationMessage strips the ErrInvalidInput sentinel prefix for wire responses.
func ValidationMessage(err error) string {
	if err == nil {
		return ""
	}
	return strings.TrimPrefix(err.Error(), ErrInvalidInput.Error()+": ")
}
