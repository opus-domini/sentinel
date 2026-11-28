package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const (
	// OpsRunbookStatusQueued identifies a run waiting to start.
	OpsRunbookStatusQueued = "queued"
	// OpsRunbookStatusRunning identifies a run currently executing.
	OpsRunbookStatusRunning = "running"
	// OpsRunbookStatusSucceeded identifies a completed successful run.
	OpsRunbookStatusSucceeded = "succeeded"
	// OpsRunbookStatusFailed identifies a completed failed run.
	OpsRunbookStatusFailed = "failed"
	// OpsRunbookStatusWaitingApproval identifies a run paused for operator approval.
	OpsRunbookStatusWaitingApproval = "waiting_approval"

	// OpsRunbookRunSourceRunbooks identifies runs started from the Runbooks surface or MCP.
	OpsRunbookRunSourceRunbooks = "runbooks"
	// OpsRunbookRunSourceScheduler identifies periodic or manually triggered schedules.
	OpsRunbookRunSourceScheduler = "scheduler"
	// OpsRunbookRunSourceNow identifies runs started from the Now action surface.
	OpsRunbookRunSourceNow = "now"
	// OpsRunbookRunTargetService identifies a service target copied from a runbook definition.
	OpsRunbookRunTargetService = "service"

	opsRunbookOrphanError = "interrupted by server restart"
)

// OpsRunbookStep represents ops runbook step data.
type OpsRunbookStep struct {
	Type            string `json:"type"`
	Title           string `json:"title"`
	Command         string `json:"command,omitempty"`
	Script          string `json:"script,omitempty"`
	Description     string `json:"description,omitempty"`
	ContinueOnError bool   `json:"continueOnError,omitempty"`
	Timeout         int    `json:"timeout,omitempty"`
	Retries         int    `json:"retries,omitempty"`
	RetryDelay      int    `json:"retryDelay,omitempty"`
}

// RunbookParameter defines a single parameter that a runbook accepts.
// Parameters are substituted into step commands before execution.
type RunbookParameter struct {
	Name     string   `json:"name"`
	Label    string   `json:"label"`
	Type     string   `json:"type"` // "string", "number", "boolean", "select"
	Default  string   `json:"default"`
	Required bool     `json:"required"`
	Options  []string `json:"options,omitempty"` // for type "select"
}

// OpsRunbook represents ops runbook data.
type OpsRunbook struct {
	ID            string             `json:"id"`
	Name          string             `json:"name"`
	Description   string             `json:"description"`
	Enabled       bool               `json:"enabled"`
	WebhookURL    string             `json:"webhookURL"`
	TargetService string             `json:"targetService,omitempty"`
	Steps         []OpsRunbookStep   `json:"steps"`
	Parameters    []RunbookParameter `json:"parameters"`
	CreatedAt     string             `json:"createdAt"`
	UpdatedAt     string             `json:"updatedAt"`
}

// OpsRunbookExecutionSnapshot is the immutable definition persisted with a run.
type OpsRunbookExecutionSnapshot struct {
	SchemaVersion int                `json:"schemaVersion"`
	RunbookID     string             `json:"runbookId"`
	Name          string             `json:"name"`
	Description   string             `json:"description"`
	Steps         []OpsRunbookStep   `json:"steps"`
	Parameters    []RunbookParameter `json:"parameters"`
	WebhookURL    string             `json:"webhookURL"`
	TargetKind    string             `json:"targetKind,omitempty"`
	TargetName    string             `json:"targetName,omitempty"`
}

// OpsRunbookStepResult represents ops runbook step result data.
type OpsRunbookStepResult struct {
	StepIndex  int    `json:"stepIndex"`
	Title      string `json:"title"`
	Type       string `json:"type"`
	Output     string `json:"output"`
	Error      string `json:"error"`
	DurationMs int64  `json:"durationMs"`
}

// OpsRunbookRun represents ops runbook run data.
type OpsRunbookRun struct {
	ID             string                       `json:"id"`
	RunbookID      string                       `json:"runbookId"`
	RunbookName    string                       `json:"runbookName"`
	Status         string                       `json:"status"`
	TotalSteps     int                          `json:"totalSteps"`
	CompletedSteps int                          `json:"completedSteps"`
	CurrentStep    string                       `json:"currentStep"`
	Error          string                       `json:"error"`
	StepResults    []OpsRunbookStepResult       `json:"stepResults"`
	ParametersUsed map[string]string            `json:"parametersUsed"`
	Source         string                       `json:"source,omitempty"`
	TargetKind     string                       `json:"targetKind,omitempty"`
	TargetName     string                       `json:"targetName,omitempty"`
	Definition     *OpsRunbookExecutionSnapshot `json:"definition,omitempty"`
	CreatedAt      string                       `json:"createdAt"`
	StartedAt      string                       `json:"startedAt,omitempty"`
	FinishedAt     string                       `json:"finishedAt,omitempty"`
}

// OpsRunbookWrite represents ops runbook write data.
type OpsRunbookWrite struct {
	ID            string
	Name          string
	Description   string
	Steps         []OpsRunbookStep
	Parameters    []RunbookParameter
	Enabled       bool
	WebhookURL    string
	TargetService string
}

// OpsRunbookRunWrite is the single input contract for creating a run. The
// definition is the same validated read used to resolve parameters.
type OpsRunbookRunWrite struct {
	Definition OpsRunbook
	Source     string
	Parameters map[string]string
	At         time.Time
}

// OpsRunbookDeleteResult describes an atomic runbook deletion.
type OpsRunbookDeleteResult struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	DeletedSchedules int64  `json:"deletedSchedules"`
}

// OpsRunbookRunUpdate represents ops runbook run update data.
//
// Status, CompletedSteps, CurrentStep and Error are always written. StepResults,
// StartedAt and FinishedAt are preserve-on-empty: an empty string leaves the
// stored column untouched, any other value overwrites it. Clearing step results
// therefore requires the explicit "[]", and a caller that must not move an
// already-recorded timestamp (a resumed run, for example) passes "".
type OpsRunbookRunUpdate struct {
	RunID          string
	Status         string
	CompletedSteps int
	CurrentStep    string
	Error          string
	StepResults    string
	StartedAt      string
	FinishedAt     string
	// FromStatus, when non-empty, guards the UPDATE with `AND status = ?` so the
	// transition is atomic. If no row matches (another request already changed
	// the status) the update returns ErrOpsRunbookRunConflict.
	FromStatus string
}

// ErrOpsRunbookRunConflict is returned by UpdateOpsRunbookRun when a guarded
// transition (FromStatus set) matches no row because the run already moved on.
var ErrOpsRunbookRunConflict = errors.New("ops runbook run status conflict")

// ErrOpsRunbookRunSource is returned when a new run has no canonical source.
var ErrOpsRunbookRunSource = errors.New("ops runbook run source must be runbooks, scheduler, or now")

// ErrOpsRunbookTargetBusy is returned when a service already has a queued,
// running, or approval-paused execution.
var ErrOpsRunbookTargetBusy = errors.New("ops runbook target already has an active execution")

// ErrOpsRunbookActive is returned when a queued, running, or approval-paused
// execution prevents deletion of its runbook definition.
var ErrOpsRunbookActive = errors.New("ops runbook has an active execution")

// ErrOpsRunbookNameMismatch is returned when destructive confirmation does
// not match the persisted runbook name.
var ErrOpsRunbookNameMismatch = errors.New("ops runbook confirmation name does not match")

// ErrOpsRunbookTargetConflict is returned when a tracked service is already
// associated with another runbook definition.
var ErrOpsRunbookTargetConflict = errors.New("ops runbook target service already assigned")

func wrapRunbookWriteErr(err error) error {
	if err == nil {
		return nil
	}
	msg := strings.ToLower(err.Error())
	if strings.Contains(msg, "unique constraint") && strings.Contains(msg, "ops_runbooks.target_service") {
		return fmt.Errorf("%w: %w", ErrOpsRunbookTargetConflict, err)
	}
	return wrapUniqueErr(err)
}

// ListOpsRunbooks lists ops runbooks.
func (s *Store) ListOpsRunbooks(ctx context.Context) ([]OpsRunbook, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT
		id, name, description, steps_json, enabled, webhook_url, target_service, parameters, created_at, updated_at
	FROM ops_runbooks
	ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	runbooks := make([]OpsRunbook, 0, 8)
	for rows.Next() {
		var (
			item       OpsRunbook
			stepsJSON  string
			paramsJSON string
			enabled    int
		)
		if err := rows.Scan(
			&item.ID,
			&item.Name,
			&item.Description,
			&stepsJSON,
			&enabled,
			&item.WebhookURL,
			&item.TargetService,
			&paramsJSON,
			&item.CreatedAt,
			&item.UpdatedAt,
		); err != nil {
			return nil, err
		}
		item.Enabled = enabled == 1
		if err := json.Unmarshal([]byte(stepsJSON), &item.Steps); err != nil {
			item.Steps = []OpsRunbookStep{}
		}
		if err := json.Unmarshal([]byte(paramsJSON), &item.Parameters); err != nil || item.Parameters == nil {
			item.Parameters = []RunbookParameter{}
		}
		runbooks = append(runbooks, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return runbooks, nil
}

// ListOpsRunbookRuns lists ops runbook runs.
func (s *Store) ListOpsRunbookRuns(ctx context.Context, limit int) ([]OpsRunbookRun, error) {
	if limit <= 0 {
		limit = 20
	}
	if limit > 500 {
		limit = 500
	}
	rows, err := s.db.QueryContext(ctx, `SELECT`+opsRunbookRunSelect+`
	FROM ops_runbook_runs
	ORDER BY created_at DESC, id DESC
	LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]OpsRunbookRun, 0, limit)
	for rows.Next() {
		item, err := scanOpsRunbookRun(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// GetOpsRunbookRun returns ops runbook run.
func (s *Store) GetOpsRunbookRun(ctx context.Context, runID string) (OpsRunbookRun, error) {
	runID = strings.TrimSpace(runID)
	if runID == "" {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	rows, err := s.db.QueryContext(ctx, `SELECT`+opsRunbookRunSelect+`
	FROM ops_runbook_runs
	WHERE id = ?
	LIMIT 1`, runID)
	if err != nil {
		return OpsRunbookRun{}, err
	}
	defer func() { _ = rows.Close() }()

	if !rows.Next() {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	item, err := scanOpsRunbookRun(rows)
	if err != nil {
		return OpsRunbookRun{}, err
	}
	if err := rows.Err(); err != nil {
		return OpsRunbookRun{}, err
	}
	return item, nil
}

// GetLatestOpsRunbookRunByTarget returns the newest execution receipt for one
// canonical target.
func (s *Store) GetLatestOpsRunbookRunByTarget(
	ctx context.Context,
	kind, name string,
) (OpsRunbookRun, error) {
	kind = strings.TrimSpace(kind)
	name = strings.TrimSpace(name)
	if kind == "" || name == "" {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	rows, err := s.db.QueryContext(ctx, `SELECT`+opsRunbookRunSelect+`
	FROM ops_runbook_runs
	WHERE target_kind = ? AND target_name = ?
	ORDER BY created_at DESC, id DESC
	LIMIT 1`, kind, name)
	if err != nil {
		return OpsRunbookRun{}, err
	}
	defer func() { _ = rows.Close() }()

	if !rows.Next() {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	item, err := scanOpsRunbookRun(rows)
	if err != nil {
		return OpsRunbookRun{}, err
	}
	if err := rows.Err(); err != nil {
		return OpsRunbookRun{}, err
	}
	return item, nil
}

// GetOpsRunbook returns a single runbook by ID using a direct DB lookup.
func (s *Store) GetOpsRunbook(ctx context.Context, id string) (OpsRunbook, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return OpsRunbook{}, sql.ErrNoRows
	}
	return s.getOpsRunbookByID(ctx, id)
}

func (s *Store) getOpsRunbookByID(ctx context.Context, runbookID string) (OpsRunbook, error) {
	var (
		out       OpsRunbook
		stepsRaw  string
		paramsRaw string
		enabled   int
	)
	err := s.db.QueryRowContext(ctx, `SELECT
		id, name, description, steps_json, enabled, webhook_url, target_service, parameters, created_at, updated_at
	FROM ops_runbooks
	WHERE id = ?`, runbookID).Scan(
		&out.ID,
		&out.Name,
		&out.Description,
		&stepsRaw,
		&enabled,
		&out.WebhookURL,
		&out.TargetService,
		&paramsRaw,
		&out.CreatedAt,
		&out.UpdatedAt,
	)
	if err != nil {
		return OpsRunbook{}, err
	}
	out.Enabled = enabled == 1
	if err := json.Unmarshal([]byte(stepsRaw), &out.Steps); err != nil {
		out.Steps = []OpsRunbookStep{}
	}
	if err := json.Unmarshal([]byte(paramsRaw), &out.Parameters); err != nil || out.Parameters == nil {
		out.Parameters = []RunbookParameter{}
	}
	return out, nil
}

type opsRunbookRunScanner interface {
	Scan(dest ...any) error
}

func scanOpsRunbookRun(scanner opsRunbookRunScanner) (OpsRunbookRun, error) {
	var (
		out            OpsRunbookRun
		stepResultsRaw string
		paramsUsedRaw  string
		definitionRaw  string
	)
	if err := scanner.Scan(
		&out.ID,
		&out.RunbookID,
		&out.RunbookName,
		&out.Status,
		&out.TotalSteps,
		&out.CompletedSteps,
		&out.CurrentStep,
		&out.Error,
		&stepResultsRaw,
		&paramsUsedRaw,
		&out.Source,
		&out.TargetKind,
		&out.TargetName,
		&definitionRaw,
		&out.CreatedAt,
		&out.StartedAt,
		&out.FinishedAt,
	); err != nil {
		return OpsRunbookRun{}, err
	}
	if err := json.Unmarshal([]byte(stepResultsRaw), &out.StepResults); err != nil || out.StepResults == nil {
		out.StepResults = []OpsRunbookStepResult{}
	}
	if err := json.Unmarshal([]byte(paramsUsedRaw), &out.ParametersUsed); err != nil || out.ParametersUsed == nil {
		out.ParametersUsed = map[string]string{}
	}
	if strings.TrimSpace(definitionRaw) != "" {
		var definition OpsRunbookExecutionSnapshot
		if err := json.Unmarshal([]byte(definitionRaw), &definition); err == nil {
			if definition.Steps == nil {
				definition.Steps = []OpsRunbookStep{}
			}
			if definition.Parameters == nil {
				definition.Parameters = []RunbookParameter{}
			}
			out.Definition = &definition
		}
	}
	return out, nil
}

// InsertOpsRunbook inserts ops runbook.
func (s *Store) InsertOpsRunbook(ctx context.Context, w OpsRunbookWrite) (OpsRunbook, error) {
	id := strings.TrimSpace(w.ID)
	if id == "" {
		id = randomID()
	}
	name := strings.TrimSpace(w.Name)
	if name == "" {
		return OpsRunbook{}, fmt.Errorf("runbook name is required")
	}
	steps := w.Steps
	if steps == nil {
		steps = []OpsRunbookStep{}
	}
	stepsJSON, err := json.Marshal(steps)
	if err != nil {
		return OpsRunbook{}, err
	}
	params := w.Parameters
	if params == nil {
		params = []RunbookParameter{}
	}
	paramsJSON, err := json.Marshal(params)
	if err != nil {
		return OpsRunbook{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	enabled := 0
	if w.Enabled {
		enabled = 1
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO ops_runbooks (
		id, name, description, steps_json, enabled, webhook_url, target_service, parameters, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, name, strings.TrimSpace(w.Description), string(stepsJSON), enabled, strings.TrimSpace(w.WebhookURL), strings.TrimSpace(w.TargetService), string(paramsJSON), now, now,
	); err != nil {
		return OpsRunbook{}, wrapRunbookWriteErr(err)
	}
	return s.getOpsRunbookByID(ctx, id)
}

// UpdateOpsRunbook updates ops runbook.
func (s *Store) UpdateOpsRunbook(ctx context.Context, w OpsRunbookWrite) (OpsRunbook, error) {
	id := strings.TrimSpace(w.ID)
	if id == "" {
		return OpsRunbook{}, sql.ErrNoRows
	}
	name := strings.TrimSpace(w.Name)
	if name == "" {
		return OpsRunbook{}, fmt.Errorf("runbook name is required")
	}
	steps := w.Steps
	if steps == nil {
		steps = []OpsRunbookStep{}
	}
	stepsJSON, err := json.Marshal(steps)
	if err != nil {
		return OpsRunbook{}, err
	}
	params := w.Parameters
	if params == nil {
		params = []RunbookParameter{}
	}
	paramsJSON, err := json.Marshal(params)
	if err != nil {
		return OpsRunbook{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	enabled := 0
	if w.Enabled {
		enabled = 1
	}
	result, err := s.db.ExecContext(ctx, `UPDATE ops_runbooks SET
		name = ?, description = ?, steps_json = ?, enabled = ?, webhook_url = ?, target_service = ?, parameters = ?, updated_at = ?
	WHERE id = ?`,
		name, strings.TrimSpace(w.Description), string(stepsJSON), enabled, strings.TrimSpace(w.WebhookURL), strings.TrimSpace(w.TargetService), string(paramsJSON), now, id,
	)
	if err != nil {
		return OpsRunbook{}, wrapRunbookWriteErr(err)
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return OpsRunbook{}, err
	}
	if affected == 0 {
		return OpsRunbook{}, sql.ErrNoRows
	}
	return s.getOpsRunbookByID(ctx, id)
}

// DeleteOpsRunbook atomically removes a runbook and its schedules. Historical
// runs remain available. When expectedName is non-empty it must exactly match
// the persisted name.
func (s *Store) DeleteOpsRunbook(ctx context.Context, id, expectedName string) (OpsRunbookDeleteResult, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return OpsRunbookDeleteResult{}, sql.ErrNoRows
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var name string
	if err := tx.QueryRowContext(ctx, "SELECT name FROM ops_runbooks WHERE id = ?", id).Scan(&name); err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	if expectedName != "" && expectedName != name {
		return OpsRunbookDeleteResult{}, fmt.Errorf("%w: expected %q", ErrOpsRunbookNameMismatch, name)
	}

	var active int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM ops_runbook_runs
		WHERE runbook_id = ? AND status IN (?, ?, ?)`,
		id, OpsRunbookStatusQueued, OpsRunbookStatusRunning, OpsRunbookStatusWaitingApproval,
	).Scan(&active); err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	if active > 0 {
		return OpsRunbookDeleteResult{}, ErrOpsRunbookActive
	}

	schedules, err := tx.ExecContext(ctx, "DELETE FROM ops_schedules WHERE runbook_id = ?", id)
	if err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	deletedSchedules, err := schedules.RowsAffected()
	if err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM ops_runbooks WHERE id = ?", id); err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return OpsRunbookDeleteResult{}, err
	}
	return OpsRunbookDeleteResult{ID: id, Name: name, DeletedSchedules: deletedSchedules}, nil
}

// UpdateOpsRunbookRun updates ops runbook run.
func (s *Store) UpdateOpsRunbookRun(ctx context.Context, u OpsRunbookRunUpdate) (OpsRunbookRun, error) {
	runID := strings.TrimSpace(u.RunID)
	if runID == "" {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	stepResults := strings.TrimSpace(u.StepResults)
	startedAt := strings.TrimSpace(u.StartedAt)
	finishedAt := strings.TrimSpace(u.FinishedAt)
	fromStatus := strings.TrimSpace(u.FromStatus)

	query := `UPDATE ops_runbook_runs SET
		status = ?,
		completed_steps = ?,
		current_step = ?,
		error = ?,
		step_results = CASE WHEN ? != '' THEN ? ELSE step_results END,
		started_at = CASE WHEN ? != '' THEN ? ELSE started_at END,
		finished_at = CASE WHEN ? != '' THEN ? ELSE finished_at END
	WHERE id = ?`
	args := []any{
		strings.TrimSpace(u.Status),
		u.CompletedSteps,
		strings.TrimSpace(u.CurrentStep),
		strings.TrimSpace(u.Error),
		stepResults, stepResults,
		startedAt, startedAt,
		finishedAt, finishedAt,
		runID,
	}
	if fromStatus != "" {
		query += " AND status = ?"
		args = append(args, fromStatus)
	}

	result, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return OpsRunbookRun{}, err
	}
	if fromStatus != "" {
		affected, affErr := result.RowsAffected()
		if affErr != nil {
			return OpsRunbookRun{}, affErr
		}
		if affected == 0 {
			return OpsRunbookRun{}, ErrOpsRunbookRunConflict
		}
	}
	return s.GetOpsRunbookRun(ctx, runID)
}

// CreateOpsRunbookRun creates a queued run from one canonical write contract.
func (s *Store) CreateOpsRunbookRun(ctx context.Context, write OpsRunbookRunWrite) (OpsRunbookRun, error) {
	runbook := write.Definition
	runbookID := strings.TrimSpace(runbook.ID)
	if runbookID == "" {
		return OpsRunbookRun{}, sql.ErrNoRows
	}
	source := strings.TrimSpace(write.Source)
	if source != OpsRunbookRunSourceRunbooks &&
		source != OpsRunbookRunSourceScheduler &&
		source != OpsRunbookRunSourceNow {
		return OpsRunbookRun{}, ErrOpsRunbookRunSource
	}
	now := write.At.UTC()
	if now.IsZero() {
		now = time.Now().UTC()
	}
	runID := randomID()
	totalSteps := len(runbook.Steps)
	currentStep := ""
	if totalSteps > 0 {
		currentStep = runbook.Steps[0].Title
	}
	params := write.Parameters
	if params == nil {
		params = map[string]string{}
	}
	paramsJSON, err := json.Marshal(params)
	if err != nil {
		return OpsRunbookRun{}, fmt.Errorf("marshal parameters: %w", err)
	}
	targetKind := ""
	targetName := strings.TrimSpace(runbook.TargetService)
	if targetName != "" {
		targetKind = OpsRunbookRunTargetService
	}
	steps := runbook.Steps
	if steps == nil {
		steps = []OpsRunbookStep{}
	}
	parameters := runbook.Parameters
	if parameters == nil {
		parameters = []RunbookParameter{}
	}
	definition := OpsRunbookExecutionSnapshot{
		SchemaVersion: 1,
		RunbookID:     runbook.ID,
		Name:          runbook.Name,
		Description:   runbook.Description,
		Steps:         steps,
		Parameters:    parameters,
		WebhookURL:    runbook.WebhookURL,
		TargetKind:    targetKind,
		TargetName:    targetName,
	}
	definitionJSON, err := json.Marshal(definition)
	if err != nil {
		return OpsRunbookRun{}, fmt.Errorf("marshal execution definition: %w", err)
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO ops_runbook_runs (
		id, runbook_id, runbook_name, status, total_steps, completed_steps, current_step, error, step_results, parameters_used, source, target_kind, target_name, definition_snapshot, created_at, started_at, finished_at
	) VALUES (?, ?, ?, ?, ?, 0, ?, '', '[]', ?, ?, ?, ?, ?, ?, '', '')`,
		runID, runbook.ID, runbook.Name, OpsRunbookStatusQueued, totalSteps, currentStep,
		string(paramsJSON), source, targetKind, targetName, string(definitionJSON), now.Format(time.RFC3339),
	); err != nil {
		if isOpsRunbookTargetBusyConstraint(err) {
			return OpsRunbookRun{}, ErrOpsRunbookTargetBusy
		}
		return OpsRunbookRun{}, err
	}
	return s.GetOpsRunbookRun(ctx, runID)
}

func isOpsRunbookTargetBusyConstraint(err error) bool {
	if err == nil {
		return false
	}
	return strings.Contains(
		strings.ToLower(err.Error()),
		"unique constraint failed: ops_runbook_runs.target_kind, ops_runbook_runs.target_name",
	)
}

// FailOrphanedRuns reconciles execution state left behind by a hard shutdown.
// It owns both tables that record a run in flight: the run rows themselves and
// the schedule's last-run column, which the scheduler stamps "running" at
// dispatch and only rewrites on completion. Without the second update a
// schedule reports "running" forever while its job row already reads failed.
// Schedules whose runbook still has an approval-paused run are left alone —
// that run legitimately survives a restart.
func (s *Store) FailOrphanedRuns(ctx context.Context) (int64, error) {
	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	result, err := tx.ExecContext(ctx,
		`UPDATE ops_runbook_runs
			SET status = ?, error = ?, finished_at = ?
		  WHERE status IN (?, ?)`,
		OpsRunbookStatusFailed, opsRunbookOrphanError, now,
		OpsRunbookStatusRunning, OpsRunbookStatusQueued,
	)
	if err != nil {
		return 0, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}

	if _, err := tx.ExecContext(ctx,
		`UPDATE ops_schedules
			SET last_run_status = ?, updated_at = datetime('now')
		  WHERE last_run_status = ?
			AND NOT EXISTS (
				SELECT 1 FROM ops_runbook_runs
				 WHERE ops_runbook_runs.runbook_id = ops_schedules.runbook_id
				   AND ops_runbook_runs.status = ?
			)`,
		OpsRunbookStatusFailed, OpsRunbookStatusRunning, OpsRunbookStatusWaitingApproval,
	); err != nil {
		return 0, err
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return affected, nil
}

// DeleteOpsRunbookRun removes a finished run. Deleting a queued, running or
// approval-paused run is refused with ErrOpsRunbookActive: the partial unique
// index on (target_kind, target_name) is what keeps two executions off the same
// service, and dropping the live row would release that lock mid-execution
// while the shell steps keep running unrecorded. It also discards a pending
// human approval decision without a trail.
func (s *Store) DeleteOpsRunbookRun(ctx context.Context, runID string) error {
	runID = strings.TrimSpace(runID)
	if runID == "" {
		return sql.ErrNoRows
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var status string
	if err := tx.QueryRowContext(ctx,
		"SELECT status FROM ops_runbook_runs WHERE id = ?", runID,
	).Scan(&status); err != nil {
		return err
	}
	switch status {
	case OpsRunbookStatusQueued, OpsRunbookStatusRunning, OpsRunbookStatusWaitingApproval:
		return ErrOpsRunbookActive
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM ops_runbook_runs WHERE id = ?", runID); err != nil {
		return err
	}
	return tx.Commit()
}
