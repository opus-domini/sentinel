package runbook

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/opus-domini/sentinel/internal/store"
)

// mockRepo implements Repo for testing the runner.
type mockRepo struct {
	mu sync.Mutex

	runbook   store.OpsRunbook
	runbookOK bool

	updatedRuns []store.OpsRunbookRunUpdate
	gotRunIDs   []string

	// getRunbookErr, if set, is returned by GetOpsRunbook.
	getRunbookErr error
}

func successfulTestCommandRunner(context.Context, string, ...string) (string, error) {
	return "ok\n", nil
}

func blockingTestCommandRunner(ctx context.Context, _ string, _ ...string) (string, error) {
	<-ctx.Done()
	return "", ctx.Err()
}

func (m *mockRepo) UpdateOpsRunbookRun(_ context.Context, update store.OpsRunbookRunUpdate) (store.OpsRunbookRun, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.updatedRuns = append(m.updatedRuns, update)
	return store.OpsRunbookRun{ID: update.RunID, Status: update.Status}, nil
}

func (m *mockRepo) GetOpsRunbook(_ context.Context, id string) (store.OpsRunbook, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.getRunbookErr != nil {
		return store.OpsRunbook{}, m.getRunbookErr
	}
	if m.runbookOK {
		return m.runbook, nil
	}
	return store.OpsRunbook{ID: id}, nil
}

func (m *mockRepo) GetOpsRunbookRun(_ context.Context, id string) (store.OpsRunbookRun, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.gotRunIDs = append(m.gotRunIDs, id)
	return store.OpsRunbookRun{ID: id}, nil
}

func (m *mockRepo) lastUpdate() store.OpsRunbookRunUpdate {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.updatedRuns) == 0 {
		return store.OpsRunbookRunUpdate{}
	}
	return m.updatedRuns[len(m.updatedRuns)-1]
}

func executionJob(runID string, runbook store.OpsRunbook) store.OpsRunbookRun {
	steps := append([]store.OpsRunbookStep(nil), runbook.Steps...)
	if steps == nil {
		steps = []store.OpsRunbookStep{}
	}
	parameters := append([]store.RunbookParameter(nil), runbook.Parameters...)
	if parameters == nil {
		parameters = []store.RunbookParameter{}
	}
	targetKind := ""
	if runbook.TargetService != "" {
		targetKind = store.OpsRunbookRunTargetService
	}
	return store.OpsRunbookRun{
		ID:             runID,
		RunbookID:      runbook.ID,
		RunbookName:    runbook.Name,
		ParametersUsed: map[string]string{},
		Definition: &store.OpsRunbookExecutionSnapshot{
			SchemaVersion: 1,
			RunbookID:     runbook.ID,
			Name:          runbook.Name,
			Description:   runbook.Description,
			Steps:         steps,
			Parameters:    parameters,
			WebhookURL:    runbook.WebhookURL,
			TargetKind:    targetKind,
			TargetName:    runbook.TargetService,
		},
	}
}

func TestRunPersistsTerminalStateOnCancelledContext(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-1",
			Name: "test-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "slow step", Command: "sleep 60"},
			},
		},
	}

	var emittedEvents []string
	emit := func(eventType string, _ map[string]any) {
		emittedEvents = append(emittedEvents, eventType)
	}

	// Create a context that we cancel immediately to simulate shutdown.
	ctx, cancel := context.WithCancel(context.Background())
	cancel() // Cancel before Run starts — simulates shutdown.

	Run(ctx, repo, emit, RunParams{
		Job:           executionJob("run-1", repo.runbook),
		StepTimeout:   1 * time.Second,
		RunTimeout:    1 * time.Second,
		CommandRunner: successfulTestCommandRunner,
	})

	// The final update must have a terminal status and finished_at,
	// even though the context was cancelled before execution started.
	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusFailed {
		t.Errorf("last update status = %q, want %q", last.Status, store.OpsRunbookStatusFailed)
	}
	if last.FinishedAt == "" {
		t.Error("last update FinishedAt is empty, want non-empty timestamp")
	}
}

func TestRunPersistsTerminalStateOnTimeout(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-2",
			Name: "timeout-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "slow step", Command: "sleep 60"},
			},
		},
	}

	emit := func(_ string, _ map[string]any) {}

	// Use a very short RunTimeout so it expires mid-execution.
	Run(context.Background(), repo, emit, RunParams{
		Job:           executionJob("run-2", repo.runbook),
		StepTimeout:   5 * time.Second,
		RunTimeout:    100 * time.Millisecond,
		CommandRunner: blockingTestCommandRunner,
	})

	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusFailed {
		t.Errorf("last update status = %q, want %q", last.Status, store.OpsRunbookStatusFailed)
	}
	if last.FinishedAt == "" {
		t.Error("last update FinishedAt is empty, want non-empty timestamp")
	}
}

func TestRunOnFinishReceivesFinalizeContext(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-3",
			Name: "callback-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "quick", Command: "echo ok"},
			},
		},
	}

	emit := func(_ string, _ map[string]any) {}

	// Cancel before Run starts.
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	var onFinishCtxErr error
	var onFinishStatus string

	Run(ctx, repo, emit, RunParams{
		Job:           executionJob("run-3", repo.runbook),
		StepTimeout:   1 * time.Second,
		RunTimeout:    1 * time.Second,
		CommandRunner: successfulTestCommandRunner,
		OnFinish: func(ctx context.Context, status string) {
			onFinishCtxErr = ctx.Err()
			onFinishStatus = status
		},
	})

	// OnFinish must have been called with a non-cancelled context.
	if onFinishCtxErr != nil {
		t.Errorf("OnFinish ctx.Err() = %v, want nil (finalize context should not be cancelled)", onFinishCtxErr)
	}
	if onFinishStatus != store.OpsRunbookStatusFailed {
		t.Errorf("OnFinish status = %q, want %q", onFinishStatus, store.OpsRunbookStatusFailed)
	}
}

func TestRunSuccessfulEndToEnd(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-ok",
			Name: "quick-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "step-1", Command: "echo hello"},
			},
		},
	}

	var emittedTypes []string
	emit := func(eventType string, _ map[string]any) {
		emittedTypes = append(emittedTypes, eventType)
	}

	var onFinishStatus string
	Run(context.Background(), repo, emit, RunParams{
		Job:           executionJob("run-ok", repo.runbook),
		StepTimeout:   5 * time.Second,
		RunTimeout:    10 * time.Second,
		CommandRunner: successfulTestCommandRunner,
		OnFinish: func(_ context.Context, status string) {
			onFinishStatus = status
		},
	})

	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusSucceeded {
		t.Errorf("last update status = %q, want %q", last.Status, store.OpsRunbookStatusSucceeded)
	}
	if last.FinishedAt == "" {
		t.Error("last update FinishedAt is empty, want non-empty timestamp")
	}
	if last.CurrentStep != "step-1" {
		t.Errorf("last update CurrentStep = %q, want %q", last.CurrentStep, "step-1")
	}
	if onFinishStatus != store.OpsRunbookStatusSucceeded {
		t.Errorf("OnFinish status = %q, want %q", onFinishStatus, store.OpsRunbookStatusSucceeded)
	}
}

func TestRunFailsTerminallyWithoutExecutionReceipt(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{}

	emit := func(_ string, _ map[string]any) {}

	Run(context.Background(), repo, emit, RunParams{
		Job:           store.OpsRunbookRun{ID: "run-fail", RunbookID: "rb-missing"},
		StepTimeout:   1 * time.Second,
		RunTimeout:    1 * time.Second,
		CommandRunner: successfulTestCommandRunner,
	})

	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusFailed {
		t.Errorf("status = %q, want %q", last.Status, store.OpsRunbookStatusFailed)
	}
	if last.Error == "" {
		t.Error("error should be set when the receipt is missing")
	}
	if !strings.Contains(last.Error, "execution receipt is missing") {
		t.Errorf("error = %q, want it to contain 'execution receipt is missing'", last.Error)
	}
}

func TestRunWithWebhookURL(t *testing.T) {
	t.Parallel()

	var receivedPayload webhookPayload
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&receivedPayload); err != nil {
			t.Errorf("decode webhook: %v", err)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:         "rb-wh",
			Name:       "webhook-runbook",
			WebhookURL: server.URL,
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "ok", Command: "echo done"},
			},
		},
	}

	emit := func(_ string, _ map[string]any) {}

	Run(context.Background(), repo, emit, RunParams{
		Job:           executionJob("run-wh", repo.runbook),
		StepTimeout:   1 * time.Second,
		RunTimeout:    5 * time.Second,
		CommandRunner: successfulTestCommandRunner,
	})

	if receivedPayload.Event != "runbook.completed" {
		t.Errorf("webhook event = %q, want runbook.completed", receivedPayload.Event)
	}
	if receivedPayload.Runbook.ID != "rb-wh" {
		t.Errorf("webhook runbook ID = %q, want rb-wh", receivedPayload.Runbook.ID)
	}
}

func TestRunDefaultTimeouts(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-defaults",
			Name: "defaults-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "ok", Command: "echo done"},
			},
		},
	}

	emit := func(_ string, _ map[string]any) {}

	// Zero timeouts — should use defaults and still succeed.
	Run(context.Background(), repo, emit, RunParams{
		Job:           executionJob("run-defaults", repo.runbook),
		CommandRunner: successfulTestCommandRunner,
	})

	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusSucceeded {
		t.Errorf("status = %q, want %q", last.Status, store.OpsRunbookStatusSucceeded)
	}
}

func TestBuildWebhookPayload(t *testing.T) {
	t.Parallel()

	params := RunParams{
		Job: store.OpsRunbookRun{
			ID:          "run-42",
			RunbookID:   "rb-7",
			RunbookName: "Deploy Service",
		},
	}
	job := store.OpsRunbookRun{
		ID:             "run-42",
		Source:         store.OpsRunbookRunSourceScheduler,
		TargetKind:     store.OpsRunbookRunTargetService,
		TargetName:     "nginx",
		Status:         "succeeded",
		TotalSteps:     3,
		CompletedSteps: 3,
		StartedAt:      "2026-02-20T22:00:00Z",
		FinishedAt:     "2026-02-20T22:01:00Z",
		StepResults: []store.OpsRunbookStepResult{
			{StepIndex: 0, Title: "Build", Type: "run", Output: "ok", DurationMs: 120},
			{StepIndex: 1, Title: "Test", Type: "run", Output: "passed", DurationMs: 340},
			{StepIndex: 2, Title: "Verify", Type: "run", DurationMs: 50},
		},
	}

	payload := buildWebhookPayload(params, job)

	if payload.Event != "runbook.completed" {
		t.Fatalf("event = %q, want runbook.completed", payload.Event)
	}
	if payload.SentAt == "" {
		t.Fatal("sentAt should not be empty")
	}
	if payload.Runbook.ID != "rb-7" {
		t.Fatalf("runbook.id = %q, want rb-7", payload.Runbook.ID)
	}
	if payload.Runbook.Name != "Deploy Service" {
		t.Fatalf("runbook.name = %q, want Deploy Service", payload.Runbook.Name)
	}
	if payload.Job.ID != "run-42" {
		t.Fatalf("job.id = %q, want run-42", payload.Job.ID)
	}
	if payload.Job.Status != "succeeded" {
		t.Fatalf("job.status = %q, want succeeded", payload.Job.Status)
	}
	if payload.Job.Source != "scheduler" {
		t.Fatalf("job.source = %q, want scheduler", payload.Job.Source)
	}
	if payload.Job.TargetKind != "service" || payload.Job.TargetName != "nginx" {
		t.Fatalf("job target = (%q, %q), want service/nginx", payload.Job.TargetKind, payload.Job.TargetName)
	}
	if payload.Job.TotalSteps != 3 {
		t.Fatalf("job.totalSteps = %d, want 3", payload.Job.TotalSteps)
	}
	if payload.Job.CompletedSteps != 3 {
		t.Fatalf("job.completedSteps = %d, want 3", payload.Job.CompletedSteps)
	}
	if payload.Job.StartedAt != "2026-02-20T22:00:00Z" {
		t.Fatalf("job.startedAt = %q, want 2026-02-20T22:00:00Z", payload.Job.StartedAt)
	}
	if payload.Job.FinishedAt != "2026-02-20T22:01:00Z" {
		t.Fatalf("job.finishedAt = %q, want 2026-02-20T22:01:00Z", payload.Job.FinishedAt)
	}

	// Step details.
	if len(payload.Job.Steps) != 3 {
		t.Fatalf("len(steps) = %d, want 3", len(payload.Job.Steps))
	}
	if payload.Job.Steps[0].Title != "Build" {
		t.Fatalf("steps[0].title = %q, want Build", payload.Job.Steps[0].Title)
	}
	if payload.Job.Steps[0].Output != "ok" {
		t.Fatalf("steps[0].output = %q, want ok", payload.Job.Steps[0].Output)
	}
	if payload.Job.Steps[0].DurationMs != 120 {
		t.Fatalf("steps[0].durationMs = %d, want 120", payload.Job.Steps[0].DurationMs)
	}
	if payload.Job.Steps[1].Type != "run" {
		t.Fatalf("steps[1].type = %q, want run", payload.Job.Steps[1].Type)
	}
	if payload.Job.Steps[2].Title != "Verify" {
		t.Fatalf("steps[2].title = %q, want Verify", payload.Job.Steps[2].Title)
	}
}

func TestBuildWebhookPayloadFailedRun(t *testing.T) {
	t.Parallel()

	params := RunParams{
		Job: store.OpsRunbookRun{
			ID:          "run-99",
			RunbookID:   "rb-1",
			RunbookName: "Health Check",
		},
	}
	job := store.OpsRunbookRun{
		ID:             "run-99",
		Source:         store.OpsRunbookRunSourceRunbooks,
		Status:         "failed",
		TotalSteps:     2,
		CompletedSteps: 1,
		Error:          "step 2 timed out",
		StartedAt:      "2026-02-20T22:00:00Z",
		FinishedAt:     "2026-02-20T22:00:35Z",
		StepResults: []store.OpsRunbookStepResult{
			{StepIndex: 0, Title: "Setup", Type: "run", Output: "done", DurationMs: 200},
			{StepIndex: 1, Title: "Deploy", Type: "run", Error: "timed out", DurationMs: 30000},
		},
	}

	payload := buildWebhookPayload(params, job)

	if payload.Job.Status != "failed" {
		t.Fatalf("job.status = %q, want failed", payload.Job.Status)
	}
	if payload.Job.Error != "step 2 timed out" {
		t.Fatalf("job.error = %q, want 'step 2 timed out'", payload.Job.Error)
	}
	if payload.Job.CompletedSteps != 1 {
		t.Fatalf("job.completedSteps = %d, want 1", payload.Job.CompletedSteps)
	}
	if len(payload.Job.Steps) != 2 {
		t.Fatalf("len(steps) = %d, want 2", len(payload.Job.Steps))
	}
	if payload.Job.Steps[1].Error != "timed out" {
		t.Fatalf("steps[1].error = %q, want 'timed out'", payload.Job.Steps[1].Error)
	}
}

func TestResumeRunUsesImmutableReceiptAfterDefinitionChanges(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbook: store.OpsRunbook{
			ID:   "rb-approval",
			Name: "Approval",
			Steps: []store.OpsRunbookStep{
				{Type: "approval", Title: "Approve"},
				{Type: "run", Title: "Original", Command: "echo original"},
			},
		},
	}
	job := executionJob("run-approval", repo.runbook)
	job.Status = store.OpsRunbookStatusWaitingApproval
	job.StepResults = []store.OpsRunbookStepResult{{
		StepIndex: 0,
		Title:     "Approve",
		Type:      "approval",
	}}
	repo.runbook.Steps[1] = store.OpsRunbookStep{
		Type: "run", Title: "Edited", Command: "echo edited",
	}
	var emitted []string
	var commands []string
	emit := func(eventType string, _ map[string]any) {
		emitted = append(emitted, eventType)
	}

	ResumeRun(context.Background(), repo, emit, RunParams{
		Job:         job,
		StepTimeout: time.Second,
		RunTimeout:  time.Second,
		CommandRunner: func(_ context.Context, name string, args ...string) (string, error) {
			commands = append(commands, strings.Join(append([]string{name}, args...), " "))
			return "ok", nil
		},
	}, 0)

	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusSucceeded {
		t.Fatalf("last status = %q, want %q", last.Status, store.OpsRunbookStatusSucceeded)
	}
	if last.CompletedSteps != 2 {
		t.Fatalf("completed steps = %d, want 2", last.CompletedSteps)
	}
	if len(emitted) == 0 {
		t.Fatal("expected emitted events")
	}
	if len(commands) != 1 || !strings.Contains(commands[0], "echo original") {
		t.Fatalf("commands = %q, want immutable original command", commands)
	}
}

func TestResumeRunPreservesRecordedStartedAt(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbook: store.OpsRunbook{
			ID:   "rb-approval",
			Name: "Approval",
			Steps: []store.OpsRunbookStep{
				{Type: "approval", Title: "Approve", Description: "confirm"},
				{Type: "run", Title: "Apply", Command: "echo ok"},
			},
		},
	}
	job := executionJob("run-approval", repo.runbook)
	job.Status = store.OpsRunbookStatusWaitingApproval
	job.StartedAt = "2026-02-20T22:00:00Z"
	job.StepResults = []store.OpsRunbookStepResult{{
		StepIndex: 0,
		Title:     "Approve",
		Type:      "approval",
	}}

	ResumeRun(context.Background(), repo, func(string, map[string]any) {}, RunParams{
		Job:           job,
		StepTimeout:   time.Second,
		RunTimeout:    time.Second,
		CommandRunner: successfulTestCommandRunner,
	}, 0)

	repo.mu.Lock()
	defer repo.mu.Unlock()
	if len(repo.updatedRuns) == 0 {
		t.Fatal("expected the resume path to update the run")
	}
	for i, update := range repo.updatedRuns {
		if update.StartedAt != "" {
			t.Fatalf("update %d wrote startedAt = %q, want empty so the store keeps the original start time", i, update.StartedAt)
		}
	}
}

func TestBuildWebhookPayloadOmitsEmptyFields(t *testing.T) {
	t.Parallel()

	params := RunParams{
		Job: store.OpsRunbookRun{
			ID:          "run-0",
			RunbookID:   "rb-0",
			RunbookName: "Minimal",
		},
	}
	job := store.OpsRunbookRun{
		ID:             "run-0",
		Status:         "succeeded",
		TotalSteps:     1,
		CompletedSteps: 1,
	}

	payload := buildWebhookPayload(params, job)

	// Marshal to JSON and verify omitempty fields are absent.
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	raw := string(data)
	if strings.Contains(raw, `"error"`) {
		t.Fatalf("JSON should omit empty error field: %s", raw)
	}
	if strings.Contains(raw, `"startedAt"`) {
		t.Fatalf("JSON should omit empty startedAt field: %s", raw)
	}
	if strings.Contains(raw, `"finishedAt"`) {
		t.Fatalf("JSON should omit empty finishedAt field: %s", raw)
	}
}

// lockedBuffer collects log output. Writes are serialized because the default
// slog handler is process-wide and other parallel tests log into it too.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func TestFinishRunDeliversWebhookPayload(t *testing.T) {
	t.Parallel()

	received := make(chan webhookPayload, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %s, want POST", r.Method)
		}
		var payload webhookPayload
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Errorf("decode body: %v", err)
		}
		select {
		case received <- payload:
		default:
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	repo := &mockRepo{}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	finishRun(ctx, repo, func(string, map[string]any) {}, RunParams{
		Job: store.OpsRunbookRun{ID: "run-1", RunbookID: "rb-1", RunbookName: "Test"},
	}, 1, "step", "", "", server.URL)

	select {
	case payload := <-received:
		if payload.Event != "runbook.completed" {
			t.Fatalf("event = %q, want runbook.completed", payload.Event)
		}
		if payload.Runbook.ID != "rb-1" {
			t.Fatalf("runbook.id = %q, want rb-1", payload.Runbook.ID)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("webhook payload not delivered")
	}
}

// TestFinishRunDoesNotLogWebhookURL pins the redaction guarantee the notify
// package provides by construction: the webhook URL is the credential for
// Slack and Discord targets, so a delivery failure must never write it to the
// journal. It fails if the runner ever goes back to logging a transport error,
// which wraps a *url.Error carrying the full URL with its query string.
func TestFinishRunDoesNotLogWebhookURL(t *testing.T) {
	t.Parallel()

	const secret = "s3cret-webhook-token"

	logs := &lockedBuffer{}
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(previous) })

	// Bind then close, so the address refuses connections immediately and the
	// sender's failure path runs without waiting on the network.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatalf("close listener: %v", err)
	}
	webhookURL := "http://" + addr + "/services/" + secret + "?token=" + secret

	repo := &mockRepo{}
	// Short budget: the sender abandons its retry backoff with the context.
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	finishRun(ctx, repo, func(string, map[string]any) {}, RunParams{
		Job: store.OpsRunbookRun{ID: "run-leak", RunbookID: "rb-leak", RunbookName: "Leak"},
	}, 1, "step", "", "", webhookURL)

	if got := logs.String(); strings.Contains(got, secret) {
		t.Fatalf("webhook URL leaked into logs: %s", got)
	}
}

func TestRunApprovalStepPauses(t *testing.T) {
	t.Parallel()

	repo := &mockRepo{
		runbookOK: true,
		runbook: store.OpsRunbook{
			ID:   "rb-approval",
			Name: "approval-runbook",
			Steps: []store.OpsRunbookStep{
				{Type: "run", Title: "build", Command: "echo ok"},
				{Type: "approval", Title: "confirm deploy", Description: "Please approve"},
				{Type: "run", Title: "deploy", Command: "deploy.sh"},
			},
		},
	}

	emit := func(_ string, _ map[string]any) {}

	Run(context.Background(), repo, emit, RunParams{
		Job:           executionJob("run-approval", repo.runbook),
		StepTimeout:   5 * time.Second,
		RunTimeout:    10 * time.Second,
		CommandRunner: successfulTestCommandRunner,
	})

	// The run should be paused at waiting_approval, not finished.
	last := repo.lastUpdate()
	if last.Status != store.OpsRunbookStatusWaitingApproval {
		t.Errorf("last update status = %q, want %q", last.Status, store.OpsRunbookStatusWaitingApproval)
	}
}
