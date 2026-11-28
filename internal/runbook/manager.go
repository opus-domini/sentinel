package runbook

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	opsplane "github.com/opus-domini/sentinel/internal/services"
	"github.com/opus-domini/sentinel/internal/store"
)

const defaultMaxConcurrentRuns = 5

// ErrTooManyExecutions is returned when the shared execution limit is full
// across HTTP, MCP, and schedule triggers.
var ErrTooManyExecutions = errors.New("too many concurrent runbook executions")

// ErrShuttingDown is returned when a run cannot start because the manager is
// shutting down.
var ErrShuttingDown = errors.New("runbook manager is shutting down")

// ErrInvalidDefinition is returned when a runbook definition is not valid.
var ErrInvalidDefinition = errors.New("invalid runbook definition")

// ErrInvalidParameters is returned when supplied execution parameters do not
// satisfy the runbook definition.
var ErrInvalidParameters = errors.New("invalid runbook parameters")

// ErrInvalidRunState is returned when an approval transition is not valid for
// the current persisted run state.
var ErrInvalidRunState = errors.New("invalid runbook run state")

// ErrTargetServiceNotFound is returned when a runbook references a service
// outside the tracked runtime catalog.
var ErrTargetServiceNotFound = errors.New("runbook target service is not tracked")

// ErrTargetServiceConflict is returned when another runbook already owns a
// service target.
var ErrTargetServiceConflict = errors.New("runbook target service is already associated")

// ErrTargetBusy is returned when a service already has an active run.
var ErrTargetBusy = errors.New("runbook target service already has an active execution")

// TargetCatalog exposes the tracked services accepted by runbook definitions.
type TargetCatalog interface {
	ListServices(ctx context.Context) ([]opsplane.ServiceStatus, error)
}

// ManagerRepo is the complete persistence contract used by Manager.
type ManagerRepo interface {
	Repo
	GetOpsRunbook(ctx context.Context, id string) (store.OpsRunbook, error)
	ListOpsRunbooks(ctx context.Context) ([]store.OpsRunbook, error)
	ListOpsRunbookRuns(ctx context.Context, limit int) ([]store.OpsRunbookRun, error)
	InsertOpsRunbook(ctx context.Context, write store.OpsRunbookWrite) (store.OpsRunbook, error)
	UpdateOpsRunbook(ctx context.Context, write store.OpsRunbookWrite) (store.OpsRunbook, error)
	CreateOpsRunbookRun(ctx context.Context, write store.OpsRunbookRunWrite) (store.OpsRunbookRun, error)
	DeleteOpsRunbook(ctx context.Context, id, expectedName string) (store.OpsRunbookDeleteResult, error)
	DeleteOpsRunbookRun(ctx context.Context, runID string) error
}

// Manager owns the single runbook control plane shared by HTTP, MCP, and the
// periodic scheduler.
type Manager struct {
	repo          ManagerRepo
	targets       TargetCatalog
	emit          EmitFunc
	commandRunner CommandRunner
	ctx           context.Context
	cancel        context.CancelFunc
	sem           chan struct{}
	wg            sync.WaitGroup

	// stopping (under stoppingMu) makes wg.Add and Shutdown's wg.Wait mutually
	// exclusive, so no concurrent request or schedule tick can register a new
	// run after Shutdown began waiting.
	stoppingMu sync.Mutex
	stopping   bool
}

// NewManager creates a shared runbook manager.
func NewManager(repo ManagerRepo, targets TargetCatalog, emit EmitFunc, maxConcurrent int, commandRunner CommandRunner) *Manager {
	if maxConcurrent <= 0 {
		maxConcurrent = defaultMaxConcurrentRuns
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Manager{
		repo:          repo,
		targets:       targets,
		emit:          emit,
		commandRunner: commandRunner,
		ctx:           ctx,
		cancel:        cancel,
		sem:           make(chan struct{}, maxConcurrent),
	}
}

// MaxConcurrent returns the configured concurrency limit shared by manual and
// scheduled executions.
func (m *Manager) MaxConcurrent() int {
	if m == nil {
		return defaultMaxConcurrentRuns
	}
	return cap(m.sem)
}

// IsStopping reports whether Shutdown has been initiated.
func (m *Manager) IsStopping() bool {
	if m == nil {
		return true
	}
	m.stoppingMu.Lock()
	defer m.stoppingMu.Unlock()
	return m.stopping
}

func (m *Manager) beginRun() bool {
	m.stoppingMu.Lock()
	defer m.stoppingMu.Unlock()
	if m.stopping {
		return false
	}
	m.wg.Add(1)
	return true
}

// List returns every persisted runbook.
func (m *Manager) List(ctx context.Context) ([]store.OpsRunbook, error) {
	if m == nil || m.repo == nil {
		return nil, errors.New("runbook manager is unavailable")
	}
	return m.repo.ListOpsRunbooks(ctx)
}

// Get returns one persisted runbook.
func (m *Manager) Get(ctx context.Context, id string) (store.OpsRunbook, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbook{}, errors.New("runbook manager is unavailable")
	}
	return m.repo.GetOpsRunbook(ctx, id)
}

// Create validates and persists a runbook without executing it.
func (m *Manager) Create(ctx context.Context, write store.OpsRunbookWrite) (store.OpsRunbook, []ShellWarning, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbook{}, nil, errors.New("runbook manager is unavailable")
	}
	if err := ValidateDefinition(write); err != nil {
		return store.OpsRunbook{}, nil, fmt.Errorf("%w: %w", ErrInvalidDefinition, err)
	}
	targetService, err := m.validateTargetService(ctx, write.TargetService)
	if err != nil {
		return store.OpsRunbook{}, nil, err
	}
	write.TargetService = targetService
	created, err := m.repo.InsertOpsRunbook(ctx, write)
	if err != nil {
		if isTargetServiceConstraint(err) {
			return store.OpsRunbook{}, nil, ErrTargetServiceConflict
		}
		return store.OpsRunbook{}, nil, err
	}
	m.emitRunbookDefinition("create", created, store.OpsRunbookDeleteResult{})
	return created, ShellWarnings(write.Steps), nil
}

// Update validates and replaces one persisted runbook definition. It remains
// an HTTP-only capability; MCP deliberately does not register an update tool.
func (m *Manager) Update(ctx context.Context, write store.OpsRunbookWrite) (store.OpsRunbook, []ShellWarning, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbook{}, nil, errors.New("runbook manager is unavailable")
	}
	if err := ValidateDefinition(write); err != nil {
		return store.OpsRunbook{}, nil, fmt.Errorf("%w: %w", ErrInvalidDefinition, err)
	}
	targetService, err := m.validateTargetService(ctx, write.TargetService)
	if err != nil {
		return store.OpsRunbook{}, nil, err
	}
	write.TargetService = targetService
	updated, err := m.repo.UpdateOpsRunbook(ctx, write)
	if err != nil {
		if isTargetServiceConstraint(err) {
			return store.OpsRunbook{}, nil, ErrTargetServiceConflict
		}
		return store.OpsRunbook{}, nil, err
	}
	m.emitRunbookDefinition("update", updated, store.OpsRunbookDeleteResult{})
	return updated, ShellWarnings(write.Steps), nil
}

// Delete atomically removes a runbook and its schedules while preserving
// historical runs.
func (m *Manager) Delete(ctx context.Context, id, expectedName string) (store.OpsRunbookDeleteResult, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookDeleteResult{}, errors.New("runbook manager is unavailable")
	}
	deleted, err := m.repo.DeleteOpsRunbook(ctx, id, expectedName)
	if err != nil {
		return store.OpsRunbookDeleteResult{}, err
	}
	m.emitRunbookDefinition("delete", store.OpsRunbook{}, deleted)
	return deleted, nil
}

// ListRuns returns recent runbook executions.
func (m *Manager) ListRuns(ctx context.Context, limit int) ([]store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return nil, errors.New("runbook manager is unavailable")
	}
	return m.repo.ListOpsRunbookRuns(ctx, limit)
}

// GetRun returns one runbook execution.
func (m *Manager) GetRun(ctx context.Context, id string) (store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookRun{}, errors.New("runbook manager is unavailable")
	}
	return m.repo.GetOpsRunbookRun(ctx, id)
}

// DeleteRun removes a completed runbook execution. Active runs are rejected by
// the store with store.ErrOpsRunbookActive.
func (m *Manager) DeleteRun(ctx context.Context, id string) error {
	if m == nil || m.repo == nil {
		return errors.New("runbook manager is unavailable")
	}
	return m.repo.DeleteOpsRunbookRun(ctx, id)
}

// Start validates parameters, persists a run, and launches it asynchronously.
func (m *Manager) Start(ctx context.Context, runbookID string, params map[string]string) (store.OpsRunbookRun, error) {
	return m.start(ctx, runbookID, params, store.OpsRunbookRunSourceRunbooks)
}

// StartFromNow validates parameters, persists a run attributed to Now, and
// launches it through the same execution path as every other manual run.
func (m *Manager) StartFromNow(ctx context.Context, runbookID string, params map[string]string) (store.OpsRunbookRun, error) {
	return m.start(ctx, runbookID, params, store.OpsRunbookRunSourceNow)
}

// StartScheduled creates and launches a manually triggered scheduled run under
// the shared concurrency limit. It fails immediately with ErrTooManyExecutions
// when all slots are busy or ErrShuttingDown when Shutdown is active. When
// onCreated is non-nil it runs synchronously after the run is persisted and
// before the execution goroutine starts.
func (m *Manager) StartScheduled(
	ctx context.Context,
	rb store.OpsRunbook,
	params map[string]string,
	onCreated func(context.Context, store.OpsRunbookRun),
	onFinish func(context.Context, string, string),
	onRelease func(),
) (store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookRun{}, errors.New("runbook manager is unavailable")
	}
	if m.IsStopping() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	if !m.acquire() {
		return store.OpsRunbookRun{}, ErrTooManyExecutions
	}
	release := true
	defer func() {
		if release {
			m.release()
		}
	}()

	now := time.Now().UTC()
	job, err := m.repo.CreateOpsRunbookRun(ctx, store.OpsRunbookRunWrite{
		Definition: rb,
		Source:     store.OpsRunbookRunSourceScheduler,
		Parameters: params,
		At:         now,
	})
	if err != nil {
		if errors.Is(err, store.ErrOpsRunbookTargetBusy) {
			return store.OpsRunbookRun{}, ErrTargetBusy
		}
		return store.OpsRunbookRun{}, err
	}

	if !m.beginRun() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	if onCreated != nil {
		onCreated(ctx, job)
	}
	emitJobUpdate(m.emitEvent, now.UnixMilli(), job)
	go func() {
		defer m.wg.Done()
		defer m.release()
		if onRelease != nil {
			defer onRelease()
		}
		var finishCb func(context.Context, string)
		if onFinish != nil {
			finishCb = func(finishCtx context.Context, status string) {
				onFinish(finishCtx, job.ID, status)
			}
		}
		Run(m.ctx, m.repo, m.emitEvent, RunParams{
			Job:           job,
			StepTimeout:   defaultStepTimeout,
			CommandRunner: m.commandRunner,
			OnFinish:      finishCb,
		})
	}()
	release = false
	return job, nil
}

// EnqueueScheduled runs a periodic scheduled run under the manager's shared
// concurrency semaphore (waiting for capacity until the run starts or the
// manager shuts down). When EnqueueScheduled returns nil, onRelease is
// guaranteed to run when the spawned goroutine exits.
func (m *Manager) EnqueueScheduled(
	job store.OpsRunbookRun,
	onFinish func(context.Context, string),
	onRelease func(),
) error {
	if m == nil || m.repo == nil {
		return errors.New("runbook manager is unavailable")
	}
	if !m.beginRun() {
		return ErrShuttingDown
	}
	go func() {
		defer m.wg.Done()
		if onRelease != nil {
			defer onRelease()
		}
		select {
		case m.sem <- struct{}{}:
			defer m.release()
		case <-m.ctx.Done():
			return
		}
		Run(m.ctx, m.repo, m.emitEvent, RunParams{
			Job:           job,
			StepTimeout:   defaultStepTimeout,
			CommandRunner: m.commandRunner,
			OnFinish:      onFinish,
		})
	}()
	return nil
}

func (m *Manager) start(ctx context.Context, runbookID string, params map[string]string, source string) (store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookRun{}, errors.New("runbook manager is unavailable")
	}
	if m.IsStopping() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	if !m.acquire() {
		return store.OpsRunbookRun{}, ErrTooManyExecutions
	}
	release := true
	defer func() {
		if release {
			m.release()
		}
	}()

	rb, err := m.repo.GetOpsRunbook(ctx, runbookID)
	if err != nil {
		return store.OpsRunbookRun{}, err
	}
	if err := ValidateInputParams(rb.Parameters, params); err != nil {
		return store.OpsRunbookRun{}, fmt.Errorf("%w: %w", ErrInvalidParameters, err)
	}
	resolved := ResolveParams(rb.Parameters, params)
	if err := ValidateParams(rb.Parameters, resolved); err != nil {
		return store.OpsRunbookRun{}, fmt.Errorf("%w: %w", ErrInvalidParameters, err)
	}
	now := time.Now().UTC()
	job, err := m.repo.CreateOpsRunbookRun(ctx, store.OpsRunbookRunWrite{
		Definition: rb,
		Source:     source,
		Parameters: resolved,
		At:         now,
	})
	if err != nil {
		if errors.Is(err, store.ErrOpsRunbookTargetBusy) {
			return store.OpsRunbookRun{}, ErrTargetBusy
		}
		return store.OpsRunbookRun{}, err
	}

	if !m.beginRun() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	emitJobUpdate(m.emitEvent, now.UnixMilli(), job)
	go func() {
		defer m.wg.Done()
		defer m.release()
		Run(m.ctx, m.repo, m.emitEvent, RunParams{
			Job:           job,
			StepTimeout:   defaultStepTimeout,
			CommandRunner: m.commandRunner,
		})
	}()
	release = false
	return job, nil
}

// Approve atomically claims and resumes an approval-paused run.
func (m *Manager) Approve(ctx context.Context, runID string) (store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookRun{}, errors.New("runbook manager is unavailable")
	}
	if m.IsStopping() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	job, err := m.repo.GetOpsRunbookRun(ctx, runID)
	if err != nil {
		return store.OpsRunbookRun{}, err
	}
	if job.Status != store.OpsRunbookStatusWaitingApproval {
		return store.OpsRunbookRun{}, fmt.Errorf("%w: run status is %q, not waiting_approval", ErrInvalidRunState, job.Status)
	}
	approvalStep := approvalStepIndex(job)
	if approvalStep < 0 {
		return store.OpsRunbookRun{}, errors.New("could not find approval step in results")
	}
	if !m.acquire() {
		return store.OpsRunbookRun{}, ErrTooManyExecutions
	}
	release := true
	defer func() {
		if release {
			m.release()
		}
	}()

	now := time.Now().UTC()
	// StartedAt is left empty so the store preserves the original start time:
	// the receipt must report when the run began, not when it was approved.
	running, err := m.repo.UpdateOpsRunbookRun(ctx, store.OpsRunbookRunUpdate{
		RunID:          job.ID,
		Status:         store.OpsRunbookStatusRunning,
		CompletedSteps: approvalStep + 1,
		CurrentStep:    job.CurrentStep,
		FromStatus:     store.OpsRunbookStatusWaitingApproval,
	})
	if err != nil {
		if errors.Is(err, store.ErrOpsRunbookRunConflict) {
			return store.OpsRunbookRun{}, fmt.Errorf("%w: run is no longer waiting for approval", ErrInvalidRunState)
		}
		return store.OpsRunbookRun{}, err
	}

	if !m.beginRun() {
		return store.OpsRunbookRun{}, ErrShuttingDown
	}
	emitJobUpdate(m.emitEvent, now.UnixMilli(), running)
	go func() {
		defer m.wg.Done()
		defer m.release()
		ResumeRun(m.ctx, m.repo, m.emitEvent, RunParams{
			Job:           running,
			StepTimeout:   defaultStepTimeout,
			CommandRunner: m.commandRunner,
		}, approvalStep)
	}()
	release = false
	return running, nil
}

// Reject atomically fails an approval-paused run.
func (m *Manager) Reject(ctx context.Context, runID string) (store.OpsRunbookRun, error) {
	if m == nil || m.repo == nil {
		return store.OpsRunbookRun{}, errors.New("runbook manager is unavailable")
	}
	job, err := m.repo.GetOpsRunbookRun(ctx, runID)
	if err != nil {
		return store.OpsRunbookRun{}, err
	}
	if job.Status != store.OpsRunbookStatusWaitingApproval {
		return store.OpsRunbookRun{}, fmt.Errorf("%w: run status is %q, not waiting_approval", ErrInvalidRunState, job.Status)
	}
	now := time.Now().UTC()
	updated, err := m.repo.UpdateOpsRunbookRun(ctx, store.OpsRunbookRunUpdate{
		RunID:          runID,
		Status:         store.OpsRunbookStatusFailed,
		CompletedSteps: job.CompletedSteps,
		CurrentStep:    job.CurrentStep,
		Error:          "approval rejected",
		FinishedAt:     now.Format(time.RFC3339),
		FromStatus:     store.OpsRunbookStatusWaitingApproval,
	})
	if err != nil {
		if errors.Is(err, store.ErrOpsRunbookRunConflict) {
			return store.OpsRunbookRun{}, fmt.Errorf("%w: run is no longer waiting for approval", ErrInvalidRunState)
		}
		return store.OpsRunbookRun{}, err
	}
	emitJobUpdate(m.emitEvent, now.UnixMilli(), updated)
	return updated, nil
}

func approvalStepIndex(job store.OpsRunbookRun) int {
	index := -1
	for _, result := range job.StepResults {
		if result.Type == stepTypeApproval {
			index = result.StepIndex
		}
	}
	return index
}

func (m *Manager) validateTargetService(ctx context.Context, raw string) (string, error) {
	target := strings.TrimSpace(raw)
	if target == "" {
		return "", nil
	}
	if m.targets == nil {
		return "", fmt.Errorf("%w: %s", ErrTargetServiceNotFound, target)
	}
	services, err := m.targets.ListServices(ctx)
	if err != nil {
		return "", fmt.Errorf("load tracked service targets: %w", err)
	}
	for _, service := range services {
		if service.Name == target {
			return service.Name, nil
		}
	}
	return "", fmt.Errorf("%w: %s", ErrTargetServiceNotFound, target)
}

func isTargetServiceConstraint(err error) bool {
	message := strings.ToLower(err.Error())
	return strings.Contains(message, "unique constraint") &&
		strings.Contains(message, "ops_runbooks.target_service")
}

func (m *Manager) acquire() bool {
	select {
	case m.sem <- struct{}{}:
		return true
	default:
		return false
	}
}

func (m *Manager) release() {
	<-m.sem
}

func (m *Manager) emitEvent(eventType string, payload map[string]any) {
	if m.emit != nil {
		m.emit(eventType, payload)
	}
}

func (m *Manager) emitRunbookDefinition(
	action string,
	runbook store.OpsRunbook,
	deleted store.OpsRunbookDeleteResult,
) {
	now := time.Now().UTC()
	payload := map[string]any{
		keyGlobalRev: now.UnixMilli(),
		"action":     action,
	}
	if action == "delete" {
		payload["removed"] = deleted.ID
		payload["runbookName"] = deleted.Name
	} else {
		payload["runbook"] = runbook
	}
	m.emitEvent(events.TypeOpsRunbooks, payload)
}

// WaitIdle waits until all manager-owned executions finish.
func (m *Manager) WaitIdle() {
	if m != nil {
		m.wg.Wait()
	}
}

// Shutdown stops accepting new runs, cancels manager-owned executions, and
// waits for them to finish.
func (m *Manager) Shutdown(ctx context.Context) {
	if m == nil {
		return
	}
	m.stoppingMu.Lock()
	m.stopping = true
	m.stoppingMu.Unlock()
	m.cancel()
	done := make(chan struct{})
	go func() {
		m.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
	}
}

// IsTerminalStatus reports whether a run no longer executes or waits for
// approval.
func IsTerminalStatus(status string) bool {
	return status == store.OpsRunbookStatusSucceeded || status == store.OpsRunbookStatusFailed
}

// IsWaitingApproval reports whether a run is paused for human approval.
func IsWaitingApproval(status string) bool {
	return status == store.OpsRunbookStatusWaitingApproval
}

var _ ManagerRepo = (*store.Store)(nil)
