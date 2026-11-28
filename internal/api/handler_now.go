package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/opus-domini/sentinel/internal/runbook"
	opsplane "github.com/opus-domini/sentinel/internal/services"
	"github.com/opus-domini/sentinel/internal/store"
)

// nowFanOutTimeout bounds the four Now loads. It matches the budget the same
// tmux projection already gets in listSessions.
const nowFanOutTimeout = 5 * time.Second

type nowTmuxResult struct {
	sessions []enrichedSession
	presets  []store.SessionPreset
	source   nowSource
}

type nowServicesResult struct {
	services []opsplane.ServiceStatus
	source   nowSource
}

type nowMetricsResult struct {
	posture opsplane.MetricPosture
	source  nowSource
}

type nowRunbooksResult struct {
	runbooks []store.OpsRunbook
	active   []store.OpsRunbookRun
	source   nowSource
}

func (h *Handler) now(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil || h.ops == nil || h.runbooks == nil {
		writeError(w, http.StatusServiceUnavailable, "NOW_UNAVAILABLE", "Now dependencies are unavailable", nil)
		return
	}

	// Bound the fan-out so a stuck tmux or systemctl degrades to an
	// unavailable source instead of holding the request until WriteTimeout.
	ctx, cancel := context.WithTimeout(r.Context(), nowFanOutTimeout)
	defer cancel()

	var (
		tmuxResult     nowTmuxResult
		servicesResult nowServicesResult
		metricsResult  nowMetricsResult
		runbooksResult nowRunbooksResult
		wg             sync.WaitGroup
	)
	wg.Add(4)

	go func() {
		defer wg.Done()
		tmuxResult = h.loadNowTmux(ctx)
	}()
	go func() {
		defer wg.Done()
		servicesResult = h.loadNowServices(ctx)
	}()
	go func() {
		defer wg.Done()
		metricsResult = h.loadNowMetrics(ctx)
	}()
	go func() {
		defer wg.Done()
		runbooksResult = h.loadNowRunbooks(ctx)
	}()
	wg.Wait()

	model := buildNowModel(nowModelInput{
		GeneratedAt:    time.Now().UTC(),
		Services:       servicesResult.services,
		Metrics:        metricsResult.posture,
		Runbooks:       runbooksResult.runbooks,
		ActiveRuns:     runbooksResult.active,
		Sessions:       tmuxResult.sessions,
		SessionPresets: tmuxResult.presets,
		Sources: nowSources{
			Tmux:     tmuxResult.source,
			Services: servicesResult.source,
			Metrics:  metricsResult.source,
			Runbooks: runbooksResult.source,
		},
	})
	writeData(w, http.StatusOK, map[string]any{"now": model})
}

func (h *Handler) loadNowTmux(ctx context.Context) nowTmuxResult {
	snapshot := h.loadEnrichedSessions(ctx)
	result := nowTmuxResult{
		sessions: snapshot.Sessions,
		source:   observedNowSource(snapshot.Status, snapshot.Message, snapshot.ObservedAt),
		presets:  []store.SessionPreset{},
	}
	presets, err := h.repo.ListSessionPresets(ctx)
	if err == nil {
		result.presets = presets
		return result
	}
	if len(snapshot.Sessions) > 0 {
		result.source.Status = nowSourceStale
		result.source.Message = "tmux_presets_stale"
	} else {
		result.source.Status = nowSourceUnavailable
		result.source.Message = "tmux_presets_unavailable"
	}
	return result
}

func (h *Handler) loadNowServices(ctx context.Context) nowServicesResult {
	services, err := h.ops.ListServices(ctx)
	if err != nil {
		return nowServicesResult{
			services: []opsplane.ServiceStatus{},
			source:   observedNowSource(nowSourceUnavailable, "services_unavailable", time.Now()),
		}
	}
	if services == nil {
		services = []opsplane.ServiceStatus{}
	}
	return nowServicesResult{
		services: services,
		source: observedNowSource(
			nowSourceCurrent,
			"",
			latestServiceObservation(services, time.Now()),
		),
	}
}

func (h *Handler) loadNowMetrics(ctx context.Context) nowMetricsResult {
	posture := h.ops.MetricsSnapshot(ctx).Posture
	observedAt := parseRFC3339(posture.ObservedAt)
	if observedAt.IsZero() {
		observedAt = time.Now()
	}
	if posture.State == opsplane.MetricPostureStateUnavailable {
		return nowMetricsResult{
			posture: posture,
			source:  observedNowSource(nowSourceUnavailable, "metrics_unavailable", observedAt),
		}
	}
	return nowMetricsResult{
		posture: posture,
		source:  observedNowSource(nowSourceCurrent, "", observedAt),
	}
}

func (h *Handler) loadNowRunbooks(ctx context.Context) nowRunbooksResult {
	runbooks, err := h.runbooks.List(ctx)
	if err != nil {
		return unavailableNowRunbooks()
	}
	active, err := h.repo.ListOpsRunbookActiveRuns(ctx)
	if err != nil {
		return unavailableNowRunbooks()
	}
	if runbooks == nil {
		runbooks = []store.OpsRunbook{}
	}
	if active == nil {
		active = []store.OpsRunbookRun{}
	}
	return nowRunbooksResult{
		runbooks: runbooks,
		active:   active,
		source:   observedNowSource(nowSourceCurrent, "", time.Now()),
	}
}

func unavailableNowRunbooks() nowRunbooksResult {
	return nowRunbooksResult{
		runbooks: []store.OpsRunbook{},
		active:   []store.OpsRunbookRun{},
		source:   observedNowSource(nowSourceUnavailable, "runbooks_unavailable", time.Now()),
	}
}

func observedNowSource(status, message string, observedAt time.Time) nowSource {
	if observedAt.IsZero() {
		observedAt = time.Now()
	}
	return nowSource{
		Status:     status,
		ObservedAt: observedAt.UTC().Format(time.RFC3339),
		Message:    message,
	}
}

func latestServiceObservation(services []opsplane.ServiceStatus, fallback time.Time) time.Time {
	latest := time.Time{}
	for _, service := range services {
		observed := parseRFC3339(service.UpdatedAt)
		if observed.After(latest) {
			latest = observed
		}
	}
	if latest.IsZero() {
		return fallback
	}
	return latest
}

func (h *Handler) runNowServiceRunbook(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil || h.ops == nil || h.runbooks == nil {
		writeError(w, http.StatusServiceUnavailable, "NOW_UNAVAILABLE", "Now dependencies are unavailable", nil)
		return
	}
	serviceName := strings.TrimSpace(r.PathValue("service"))
	if serviceName == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "service is required", nil)
		return
	}

	var request runOpsRunbookRequest
	if err := decodeOptionalJSON(r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Second)
	defer cancel()

	services, err := h.ops.ListServices(ctx)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "NOW_SERVICES_UNAVAILABLE", "service state could not be verified", nil)
		return
	}
	if !isNowServiceFailed(services, serviceName) {
		writeError(w, http.StatusConflict, "NOW_SERVICE_NOT_FAILED", "service is no longer failed", nil)
		return
	}

	runbooks, err := h.runbooks.List(ctx)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "NOW_RUNBOOKS_UNAVAILABLE", "runbooks could not be loaded", nil)
		return
	}
	associated := make([]store.OpsRunbook, 0, 1)
	for _, candidate := range runbooks {
		if candidate.TargetService == serviceName {
			associated = append(associated, candidate)
		}
	}
	if len(associated) == 0 {
		writeError(w, http.StatusNotFound, "NOW_RUNBOOK_NOT_FOUND", "service has no associated runbook", nil)
		return
	}
	if len(associated) > 1 {
		writeError(w, http.StatusConflict, "NOW_RUNBOOK_CONFLICT", "service has multiple associated runbooks", nil)
		return
	}
	if !associated[0].Enabled {
		writeError(w, http.StatusConflict, "NOW_RUNBOOK_DISABLED", "associated runbook is disabled", nil)
		return
	}

	job, err := h.runbooks.StartFromNow(ctx, associated[0].ID, request.Parameters)
	if err != nil {
		switch {
		case errors.Is(err, sql.ErrNoRows):
			writeError(w, http.StatusNotFound, "NOW_RUNBOOK_NOT_FOUND", "associated runbook no longer exists", nil)
		case errors.Is(err, runbook.ErrTooManyExecutions):
			writeError(w, http.StatusTooManyRequests, "TOO_MANY_REQUESTS", err.Error(), nil)
		case errors.Is(err, runbook.ErrShuttingDown):
			writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "server is shutting down", nil)
		case errors.Is(err, runbook.ErrInvalidParameters):
			writeError(w, http.StatusBadRequest, "INVALID_PARAMETERS", err.Error(), nil)
		case errors.Is(err, runbook.ErrTargetBusy):
			writeError(w, http.StatusConflict, "RUNBOOK_TARGET_BUSY", err.Error(), nil)
		default:
			writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to run associated runbook", nil)
		}
		return
	}

	writeData(w, http.StatusAccepted, map[string]any{
		keyJob:       job,
		keyGlobalRev: time.Now().UTC().UnixMilli(),
	})
}

func isNowServiceFailed(services []opsplane.ServiceStatus, name string) bool {
	for _, service := range services {
		if service.Name == name {
			return strings.EqualFold(strings.TrimSpace(service.ActiveState), "failed")
		}
	}
	return false
}
