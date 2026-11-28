// Package scheduler runs periodic Sentinel jobs.
package scheduler

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/runbook"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/validate"
)

const (
	keyAction   = "action"
	keyJobID    = "jobId"
	keySchedule = "schedule"
)

const (
	defaultTickInterval = 5 * time.Second
	catchUpWindow       = 24 * time.Hour
)

var (
	// ErrScheduleNotFound is returned when a triggered schedule does not exist.
	ErrScheduleNotFound = errors.New("schedule not found")
	// ErrScheduleBusy is returned when a schedule already has a run in flight.
	ErrScheduleBusy = errors.New("schedule is already running")
)

type schedulerRepo interface {
	ListDueSchedules(ctx context.Context, now time.Time, limit int) ([]store.OpsSchedule, error)
	GetOpsSchedule(ctx context.Context, id string) (store.OpsSchedule, error)
	GetOpsRunbook(ctx context.Context, id string) (store.OpsRunbook, error)
	CreateOpsRunbookRun(ctx context.Context, write store.OpsRunbookRunWrite) (store.OpsRunbookRun, error)
	UpdateScheduleAfterRun(ctx context.Context, scheduleID, lastRunAt, lastRunStatus, nextRunAt string, enabled bool) error
	UpdateScheduleLastRun(ctx context.Context, scheduleID, lastRunAt, lastRunStatus string) error
}

// runbookExecutor is the single shared runbook control plane used for both
// periodic schedule ticks and manual triggers.
type runbookExecutor interface {
	MaxConcurrent() int
	IsStopping() bool
	StartScheduled(
		ctx context.Context,
		rb store.OpsRunbook,
		params map[string]string,
		onCreated func(context.Context, store.OpsRunbookRun),
		onFinish func(context.Context, string, string),
		onRelease func(),
	) (store.OpsRunbookRun, error)
	EnqueueScheduled(job store.OpsRunbookRun, onFinish func(context.Context, string), onRelease func()) error
	WaitIdle()
}

var _ runbookExecutor = (*runbook.Manager)(nil)

// Options configures the scheduler service.
type Options struct {
	TickInterval time.Duration
	EventHub     *events.Hub
}

// Service runs scheduled runbook executions on a tick loop and exposes manual
// schedule triggering through the same shared runbook control plane.
type Service struct {
	repo      schedulerRepo
	runbooks  runbookExecutor
	opts      Options
	startOnce sync.Once
	stopOnce  sync.Once
	stopFn    context.CancelFunc
	doneCh    chan struct{}

	// inFlight guards against overlapping runs of the same schedule: a schedule
	// stays claimed for the lifetime of its run, so a tick or manual trigger
	// that sees it still running skips/rejects instead of double-firing.
	// stopping (under the same lock) rejects new triggers once Stop begins.
	inFlightMu sync.Mutex
	inFlight   map[string]struct{}
	stopping   bool
}

// New creates a scheduler service backed by the shared runbook executor.
func New(r schedulerRepo, runbooks runbookExecutor, opts Options) *Service {
	if opts.TickInterval <= 0 {
		opts.TickInterval = defaultTickInterval
	}
	return &Service{
		repo:     r,
		runbooks: runbooks,
		opts:     opts,
		inFlight: make(map[string]struct{}),
	}
}

func (s *Service) isStopping() bool {
	if s == nil {
		return true
	}
	s.inFlightMu.Lock()
	defer s.inFlightMu.Unlock()
	return s.stopping
}

// claimSchedule marks a schedule as running. It returns false when a run for
// the same schedule is already in flight.
func (s *Service) claimSchedule(id string) bool {
	s.inFlightMu.Lock()
	defer s.inFlightMu.Unlock()
	if _, ok := s.inFlight[id]; ok {
		return false
	}
	s.inFlight[id] = struct{}{}
	return true
}

// releaseSchedule clears the in-flight marker for a schedule.
func (s *Service) releaseSchedule(id string) {
	s.inFlightMu.Lock()
	delete(s.inFlight, id)
	s.inFlightMu.Unlock()
}

// Start begins the scheduler tick loop in a background goroutine.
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

			s.processDueSchedules(ctx, true)

			ticker := time.NewTicker(s.opts.TickInterval)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					s.processDueSchedules(ctx, false)
				}
			}
		}()
	})
}

// Stop gracefully stops the scheduler tick loop and prevents further triggers.
// In-flight runbook executions are drained by the shared runbook.Manager.
func (s *Service) Stop(ctx context.Context) {
	if s == nil {
		return
	}
	s.stopOnce.Do(func() {
		s.inFlightMu.Lock()
		s.stopping = true
		s.inFlightMu.Unlock()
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

// WaitIdle waits until all runs launched through the shared runbook executor finish.
func (s *Service) WaitIdle() {
	if s != nil && s.runbooks != nil {
		s.runbooks.WaitIdle()
	}
}

// Trigger manually executes one schedule immediately using the same overlap
// claim, next-run computation, and shared runbook concurrency limit as ticks.
func (s *Service) Trigger(ctx context.Context, scheduleID string) (store.OpsRunbookRun, error) {
	if s == nil || s.repo == nil || s.runbooks == nil {
		return store.OpsRunbookRun{}, errors.New("scheduler is unavailable")
	}
	if s.isStopping() || s.runbooks.IsStopping() {
		return store.OpsRunbookRun{}, runbook.ErrShuttingDown
	}

	sched, err := s.repo.GetOpsSchedule(ctx, scheduleID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return store.OpsRunbookRun{}, ErrScheduleNotFound
		}
		return store.OpsRunbookRun{}, err
	}
	if !s.claimSchedule(sched.ID) {
		return store.OpsRunbookRun{}, ErrScheduleBusy
	}
	released := false
	releaseOnce := func() {
		if !released {
			released = true
			s.releaseSchedule(sched.ID)
		}
	}
	defer func() {
		if !released {
			releaseOnce()
		}
	}()

	rb, err := s.repo.GetOpsRunbook(ctx, sched.RunbookID)
	if err != nil {
		return store.OpsRunbookRun{}, err
	}
	params := runbook.ResolveParams(rb.Parameters, nil)
	if err := runbook.ValidateParams(rb.Parameters, params); err != nil {
		return store.OpsRunbookRun{}, fmt.Errorf("%w: %w", runbook.ErrInvalidParameters, err)
	}

	now := time.Now().UTC()
	nextRunAt, enabled := s.computeNextRun(sched)
	onCreated := func(createCtx context.Context, job store.OpsRunbookRun) {
		if updateErr := s.repo.UpdateScheduleAfterRun(createCtx, sched.ID, now.Format(time.RFC3339), store.OpsRunbookStatusRunning, nextRunAt, enabled); updateErr != nil {
			slog.Warn("trigger schedule: update after run failed", keySchedule, sched.ID, "err", updateErr)
		}
		s.publish(events.TypeScheduleUpdated, map[string]any{
			keyAction:   "triggered",
			keySchedule: sched.ID,
			keyJobID:    job.ID,
		})
	}
	onFinish := func(finishCtx context.Context, jobID, status string) {
		s.recordScheduleCompletion(finishCtx, sched.ID, jobID, status)
	}
	// Ownership of the in-flight claim transfers to the spawned goroutine once
	// StartScheduled succeeds.
	released = true
	job, err := s.runbooks.StartScheduled(ctx, rb, params, onCreated, onFinish, func() {
		s.releaseSchedule(sched.ID)
	})
	if err != nil {
		s.releaseSchedule(sched.ID)
		return store.OpsRunbookRun{}, err
	}
	return job, nil
}

func (s *Service) tick(ctx context.Context) {
	s.processDueSchedules(ctx, false)
}

func (s *Service) catchUpMissedRuns(ctx context.Context) {
	s.processDueSchedules(ctx, true)
}

func (s *Service) processDueSchedules(ctx context.Context, logCatchUp bool) {
	if s.isStopping() || s.runbooks == nil || s.runbooks.IsStopping() {
		return
	}
	now := time.Now().UTC()
	limit := s.runbooks.MaxConcurrent()
	due, err := s.repo.ListDueSchedules(ctx, now, limit)
	if err != nil {
		if logCatchUp {
			slog.Warn("scheduler catch-up list failed", "err", err)
		} else {
			slog.Warn("scheduler list due schedules failed", "err", err)
		}
		return
	}
	for _, sched := range due {
		nextRun, parseErr := time.Parse(time.RFC3339, sched.NextRunAt)
		if parseErr != nil {
			if logCatchUp {
				continue
			}
		} else if now.Sub(nextRun) > catchUpWindow {
			s.recomputeNextRun(ctx, sched)
			continue
		}
		if logCatchUp {
			slog.Info("scheduler catching up missed run", keySchedule, sched.ID, "missed_at", sched.NextRunAt)
		}
		s.executeDueSchedule(ctx, sched, now)
	}
}

func (s *Service) executeDueSchedule(ctx context.Context, sched store.OpsSchedule, now time.Time) {
	if s.isStopping() || s.runbooks == nil || s.runbooks.IsStopping() {
		return
	}
	if !s.claimSchedule(sched.ID) {
		// A previous run for this schedule is still in flight; skip to avoid
		// overlapping runs of a non-idempotent runbook (restart/deploy/cleanup).
		return
	}

	// Resolve the runbook's parameter defaults so scheduled runs substitute
	// {{PARAM}} placeholders just like manual runs.
	rb, rbErr := s.repo.GetOpsRunbook(ctx, sched.RunbookID)
	if rbErr != nil {
		s.releaseSchedule(sched.ID)
		if errors.Is(rbErr, sql.ErrNoRows) {
			slog.Warn("scheduler auto-heal: disabling orphan schedule", keySchedule, sched.ID, "runbook", sched.RunbookID)
			s.disableSchedule(ctx, sched)
			return
		}
		slog.Warn("scheduler load runbook failed", keySchedule, sched.ID, "runbook", sched.RunbookID, "err", rbErr)
		return
	}
	if !rb.Enabled {
		// The operator disabled the runbook. Skip this occurrence and advance to
		// the next one; leaving next_run_at in the past would make the schedule
		// due on every tick forever.
		s.releaseSchedule(sched.ID)
		slog.Info("scheduler skipping disabled runbook", keySchedule, sched.ID, "runbook", sched.RunbookID)
		s.recomputeNextRun(ctx, sched)
		return
	}
	params := runbook.ResolveParams(rb.Parameters, nil)
	if err := runbook.ValidateParams(rb.Parameters, params); err != nil {
		// A required parameter has no default; running with placeholders would be
		// worse than skipping. The scheduler never supplies overrides, so every
		// future tick would fail identically: disable instead of warning forever.
		s.releaseSchedule(sched.ID)
		slog.Warn("scheduler disabling schedule: unmet required parameters", keySchedule, sched.ID, "runbook", sched.RunbookID, "err", err)
		s.disableSchedule(ctx, sched)
		return
	}

	// Advance next_run_at (and mark running) BEFORE creating the run so a crash
	// between the two can't leave the schedule still 'due' and re-fire a
	// duplicate run on restart. If the create below fails the schedule simply
	// skips this cycle, which is safer than a double run.
	nextRunAt, enabled := s.computeNextRun(sched)
	if err := s.repo.UpdateScheduleAfterRun(ctx, sched.ID, now.Format(time.RFC3339), store.OpsRunbookStatusRunning, nextRunAt, enabled); err != nil {
		s.releaseSchedule(sched.ID)
		slog.Warn("scheduler advance schedule failed", keySchedule, sched.ID, "err", err)
		return
	}

	job, err := s.repo.CreateOpsRunbookRun(ctx, store.OpsRunbookRunWrite{
		Definition: rb,
		Source:     store.OpsRunbookRunSourceScheduler,
		Parameters: params,
		At:         now,
	})
	if err != nil {
		s.releaseSchedule(sched.ID)
		if errors.Is(err, store.ErrOpsRunbookTargetBusy) {
			if updateErr := s.repo.UpdateScheduleLastRun(
				ctx,
				sched.ID,
				now.Format(time.RFC3339),
				"target_busy",
			); updateErr != nil {
				slog.Warn("scheduler record busy target failed", keySchedule, sched.ID, "err", updateErr)
			}
			s.publish(events.TypeScheduleUpdated, map[string]any{
				keyAction:   "run_skipped",
				keySchedule: sched.ID,
				"status":    "target_busy",
			})
			return
		}
		slog.Warn("scheduler create run failed", keySchedule, sched.ID, "runbook", sched.RunbookID, "err", err)
		return
	}

	slog.Info("scheduler triggered run", keySchedule, sched.ID, "runbook", sched.RunbookID, "job", job.ID)

	s.publish(events.TypeScheduleUpdated, map[string]any{
		keyAction:   "triggered",
		keySchedule: sched.ID,
		keyJobID:    job.ID,
	})

	if err := s.runbooks.EnqueueScheduled(
		job,
		func(finishCtx context.Context, status string) {
			s.recordScheduleCompletion(finishCtx, sched.ID, job.ID, status)
		},
		func() {
			s.releaseSchedule(sched.ID)
		},
	); err != nil {
		s.releaseSchedule(sched.ID)
	}
}

func (s *Service) recordScheduleCompletion(ctx context.Context, scheduleID, jobID, status string) {
	finished := time.Now().UTC()
	// Update only last_run_*; next_run_at/enabled were set at dispatch and
	// may have been edited during the run.
	if err := s.repo.UpdateScheduleLastRun(ctx, scheduleID, finished.Format(time.RFC3339), status); err != nil {
		slog.Warn("scheduler: update schedule after run", keySchedule, scheduleID, "err", err)
	}
	s.publish(events.TypeScheduleUpdated, map[string]any{
		keyAction:   "run_completed",
		keySchedule: scheduleID,
		keyJobID:    jobID,
		"status":    status,
	})
}

// computeNextRun returns the schedule's next fire time. A false second return
// means the schedule cannot fire again and must be disabled: it is a one-time
// schedule, or its cron expression will never produce another occurrence.
func (s *Service) computeNextRun(sched store.OpsSchedule) (string, bool) {
	if sched.ScheduleType == "once" {
		return "", false
	}
	return nextCronRun(sched)
}

// nextCronRun computes the next occurrence of a cron schedule. It returns false
// when the expression cannot be parsed, or when it has no next occurrence at all
// (robfig/cron gives up after five years and returns the zero time, e.g. for
// "0 0 30 2 *"). Both are terminal: persisting the zero time would leave the
// schedule permanently overdue and rewritten on every tick.
func nextCronRun(sched store.OpsSchedule) (string, bool) {
	loc, err := time.LoadLocation(sched.Timezone)
	if err != nil {
		slog.Warn("scheduler invalid timezone, using UTC", keySchedule, sched.ID, "timezone", sched.Timezone)
		loc = time.UTC
	}
	cronSched, err := validate.ParseCron(sched.CronExpr)
	if err != nil {
		slog.Warn("scheduler invalid cron expression", keySchedule, sched.ID, "expr", sched.CronExpr, "err", err)
		return "", false
	}
	next := cronSched.Next(time.Now().In(loc))
	if next.IsZero() {
		slog.Warn("scheduler cron expression never fires", keySchedule, sched.ID, "expr", sched.CronExpr)
		return "", false
	}
	return next.UTC().Format(time.RFC3339), true
}

func (s *Service) recomputeNextRun(ctx context.Context, sched store.OpsSchedule) {
	if sched.ScheduleType == "once" {
		// One-time schedule that's past due and beyond catch-up: disable it.
		s.disableSchedule(ctx, sched)
		return
	}

	nextRun, ok := nextCronRun(sched)
	if !ok {
		// The expression can never fire again. Leaving next_run_at in the past
		// keeps the schedule due on every tick forever, so disable it instead.
		slog.Warn("scheduler disabling schedule: cron expression has no next run", keySchedule, sched.ID, "expr", sched.CronExpr)
		s.disableSchedule(ctx, sched)
		return
	}
	if err := s.repo.UpdateScheduleAfterRun(ctx, sched.ID, sched.LastRunAt, sched.LastRunStatus, nextRun, true); err != nil {
		slog.Warn("scheduler: recompute next run", keySchedule, sched.ID, "err", err)
	}
}

// disableSchedule turns a schedule off after a terminal condition, clearing
// next_run_at so it stops coming back as due. The last-run fields are kept so
// the UI still shows what the schedule did before it stopped; callers log why.
func (s *Service) disableSchedule(ctx context.Context, sched store.OpsSchedule) {
	if err := s.repo.UpdateScheduleAfterRun(ctx, sched.ID, sched.LastRunAt, sched.LastRunStatus, "", false); err != nil {
		slog.Warn("scheduler: disable schedule", keySchedule, sched.ID, "err", err)
	}
}

func (s *Service) publish(eventType string, payload map[string]any) {
	if s == nil || s.opts.EventHub == nil {
		return
	}
	s.opts.EventHub.Publish(events.NewEvent(eventType, payload))
}
