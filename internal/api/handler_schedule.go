package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/runbook"
	"github.com/opus-domini/sentinel/internal/scheduler"
	"github.com/opus-domini/sentinel/internal/store"
	"github.com/opus-domini/sentinel/internal/validate"
)

func (h *Handler) listSchedules(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	schedules, err := h.repo.ListOpsSchedules(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to load schedules", nil)
		return
	}
	writeData(w, http.StatusOK, map[string]any{
		"schedules": schedules,
	})
}

type scheduleUpsertRequest struct {
	RunbookID    string `json:"runbookId"`
	Name         string `json:"name"`
	ScheduleType string `json:"scheduleType"`
	CronExpr     string `json:"cronExpr"`
	Timezone     string `json:"timezone"`
	RunAt        string `json:"runAt"`
	Enabled      bool   `json:"enabled"`
}

func decodeAndValidateScheduleWrite(ctx context.Context, r *http.Request, repo runbookLookup, id string) (store.OpsScheduleWrite, error) {
	var req scheduleUpsertRequest
	if err := decodeJSON(r, &req); err != nil {
		return store.OpsScheduleWrite{}, err
	}
	if strings.TrimSpace(req.RunbookID) == "" {
		return store.OpsScheduleWrite{}, errors.New("runbookId is required")
	}
	if strings.TrimSpace(req.Name) == "" {
		return store.OpsScheduleWrite{}, errors.New("name is required")
	}
	if req.ScheduleType != scheduleTypeCron && req.ScheduleType != scheduleTypeOnce {
		return store.OpsScheduleWrite{}, errors.New("scheduleType must be \"cron\" or \"once\"")
	}
	nextRunAt, err := validateScheduleRequest(ctx, repo, req.RunbookID, req.ScheduleType, req.CronExpr, req.Timezone, req.RunAt)
	if err != nil {
		return store.OpsScheduleWrite{}, err
	}
	if req.Timezone == "" && req.ScheduleType == scheduleTypeCron {
		req.Timezone = defaultTimezoneUTC
	}
	return store.OpsScheduleWrite{
		ID:           id,
		RunbookID:    req.RunbookID,
		Name:         req.Name,
		ScheduleType: req.ScheduleType,
		CronExpr:     req.CronExpr,
		Timezone:     req.Timezone,
		RunAt:        req.RunAt,
		Enabled:      req.Enabled,
		NextRunAt:    nextRunAt,
	}, nil
}

func (h *Handler) createSchedule(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	write, err := decodeAndValidateScheduleWrite(ctx, r, h.repo, "")
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	schedule, err := h.repo.InsertOpsSchedule(ctx, write)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to create schedule", nil)
		return
	}

	h.emit(events.TypeScheduleUpdated, map[string]any{
		keyAction:   keyCreated,
		keySchedule: schedule,
	})

	writeData(w, http.StatusCreated, map[string]any{
		keySchedule: schedule,
	})
}

func (h *Handler) updateSchedule(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}
	scheduleID := strings.TrimSpace(r.PathValue(keySchedule))
	if scheduleID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "schedule id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	write, err := decodeAndValidateScheduleWrite(ctx, r, h.repo, scheduleID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}

	schedule, err := h.repo.UpdateOpsSchedule(ctx, write)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SCHEDULE_NOT_FOUND", "schedule not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to update schedule", nil)
		return
	}

	h.emit(events.TypeScheduleUpdated, map[string]any{
		keyAction:   "updated",
		keySchedule: schedule,
	})

	writeData(w, http.StatusOK, map[string]any{
		keySchedule: schedule,
	})
}

func (h *Handler) deleteSchedule(w http.ResponseWriter, r *http.Request) {
	if h.repo == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "store is unavailable", nil)
		return
	}
	scheduleID := strings.TrimSpace(r.PathValue(keySchedule))
	if scheduleID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "schedule id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	if err := h.repo.DeleteOpsSchedule(ctx, scheduleID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "SCHEDULE_NOT_FOUND", "schedule not found", nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to delete schedule", nil)
		return
	}

	h.emit(events.TypeScheduleUpdated, map[string]any{
		keyAction:  keyDeleted,
		keyRemoved: scheduleID,
	})

	writeData(w, http.StatusOK, map[string]any{
		keyRemoved: scheduleID,
	})
}

func (h *Handler) triggerSchedule(w http.ResponseWriter, r *http.Request) {
	if h.schedules == nil {
		writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "scheduler is unavailable", nil)
		return
	}
	scheduleID := strings.TrimSpace(r.PathValue(keySchedule))
	if scheduleID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "schedule id is required", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Second)
	defer cancel()

	job, err := h.schedules.Trigger(ctx, scheduleID)
	if err != nil {
		switch {
		case errors.Is(err, scheduler.ErrScheduleNotFound):
			writeError(w, http.StatusNotFound, "SCHEDULE_NOT_FOUND", "schedule not found", nil)
		case errors.Is(err, sql.ErrNoRows):
			writeError(w, http.StatusNotFound, "OPS_RUNBOOK_NOT_FOUND", "runbook not found", nil)
		case errors.Is(err, runbook.ErrInvalidParameters):
			writeError(w, http.StatusBadRequest, "INVALID_PARAMETERS", err.Error(), nil)
		case errors.Is(err, scheduler.ErrScheduleBusy):
			writeError(w, http.StatusConflict, "SCHEDULE_BUSY", "schedule is already running", nil)
		case errors.Is(err, runbook.ErrTargetBusy):
			writeError(w, http.StatusConflict, "RUNBOOK_TARGET_BUSY", "target service already has an active execution", nil)
		case errors.Is(err, runbook.ErrTooManyExecutions):
			writeError(w, http.StatusTooManyRequests, "TOO_MANY_REQUESTS", err.Error(), nil)
		case errors.Is(err, runbook.ErrShuttingDown):
			writeError(w, http.StatusServiceUnavailable, "UNAVAILABLE", "server is shutting down", nil)
		default:
			writeError(w, http.StatusInternalServerError, "STORE_ERROR", "failed to trigger schedule run", nil)
		}
		return
	}

	writeData(w, http.StatusAccepted, map[string]any{
		keyJob: job,
	})
}

// validateScheduleRequest checks runbook existence, parses cron/once fields,
// and returns the computed nextRunAt. It returns a user-facing error message
// on any validation failure.
type runbookLookup interface {
	GetOpsRunbook(ctx context.Context, id string) (store.OpsRunbook, error)
}

func validateScheduleRequest(ctx context.Context, repo runbookLookup, runbookID, scheduleType, cronExpr, timezone, runAt string) (string, error) {
	if _, err := repo.GetOpsRunbook(ctx, runbookID); err != nil {
		return "", fmt.Errorf("runbook not found")
	}

	switch scheduleType {
	case scheduleTypeCron:
		tz := timezone
		if tz == "" {
			tz = defaultTimezoneUTC
		}
		loc, locErr := time.LoadLocation(tz)
		if locErr != nil {
			return "", fmt.Errorf("invalid timezone")
		}
		sched, cronErr := validate.ParseCron(cronExpr)
		if cronErr != nil {
			return "", fmt.Errorf("invalid cron expression")
		}
		next := sched.Next(time.Now().In(loc))
		if next.IsZero() {
			return "", fmt.Errorf("cron expression has no upcoming run")
		}
		return next.UTC().Format(time.RFC3339), nil
	case scheduleTypeOnce:
		parsed, parseErr := time.Parse(time.RFC3339, runAt)
		if parseErr != nil {
			return "", fmt.Errorf("runAt must be a valid RFC3339 timestamp")
		}
		if !parsed.After(time.Now().UTC()) {
			return "", fmt.Errorf("runAt must be in the future")
		}
		return parsed.UTC().Format(time.RFC3339), nil
	default:
		return "", fmt.Errorf("scheduleType must be \"cron\" or \"once\"")
	}
}
