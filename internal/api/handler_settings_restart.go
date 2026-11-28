package api

import (
	"log/slog"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/daemon"
)

const settingsDeploymentStandalone = "standalone"
const defaultSettingsRestartDelay = 750 * time.Millisecond

type deploymentDetector func() ([]daemon.Deployment, error)

var installedDeployments deploymentDetector = daemon.InstalledDeployments
var controlManagedService = daemon.Control

func (h *Handler) restartSettings(w http.ResponseWriter, r *http.Request) {
	if h.configService == nil || h.settings == nil {
		writeError(w, http.StatusServiceUnavailable, "SETTINGS_UNAVAILABLE", "settings are unavailable", nil)
		return
	}
	rawRevision := strings.TrimSpace(r.Header.Get("If-Match"))
	if rawRevision == "" {
		writeError(w, http.StatusPreconditionRequired, "REVISION_REQUIRED", "If-Match is required", nil)
		return
	}
	revision, err := parseETag(rawRevision)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REVISION", "If-Match must contain the current Settings ETag", nil)
		return
	}
	state, err := h.configService.Read()
	if err != nil {
		writeSettingsErrorWithFallback(w, err, "CONFIG_READ_FAILED", "failed to read settings")
		return
	}
	if state.Revision != revision {
		writeError(w, http.StatusPreconditionFailed, "CONFIG_CONFLICT", "settings changed since they were loaded", nil)
		return
	}
	response := h.settingsResponse(state)
	if !response.Restart.Required {
		writeError(w, http.StatusConflict, "RESTART_NOT_REQUIRED", "no saved settings are waiting for restart", nil)
		return
	}
	if !response.Restart.Available || h.settingsControl == nil {
		writeError(
			w,
			http.StatusConflict,
			"RESTART_UNAVAILABLE",
			"Sentinel cannot restart this deployment from the SPA",
			nil,
		)
		return
	}
	if !h.restartScheduled.CompareAndSwap(false, true) {
		writeError(
			w,
			http.StatusConflict,
			"RESTART_ALREADY_SCHEDULED",
			"Sentinel restart is already scheduled",
			nil,
		)
		return
	}

	accepted := settingsRestartAccepted{
		Status:      "accepted",
		Scope:       response.Deployment.Scope,
		ChangedKeys: slices.Clone(response.Restart.ChangedKeys),
	}
	writeData(w, http.StatusAccepted, accepted)
	h.scheduleSettingsRestart(response.Deployment.Scope)
}

func (h *Handler) scheduleSettingsRestart(scope string) {
	delay := h.settingsRestartIn
	if delay <= 0 {
		delay = defaultSettingsRestartDelay
	}
	time.AfterFunc(delay, func() {
		if err := h.settingsControl("restart", scope); err != nil {
			h.restartScheduled.Store(false)
			slog.Error("settings service restart failed", "scope", scope, "err", err)
		}
	})
}

func (h *Handler) detectSettingsDeployment(configPath string) (settingsDeployment, string) {
	standalone := settingsDeployment{
		Scope:       settingsDeploymentStandalone,
		RuntimeMode: settingsDeploymentStandalone,
		ConfigPath:  configPath,
	}
	if h.deployments == nil {
		return standalone, "unavailable"
	}
	deployments, err := h.deployments()
	if err != nil {
		return standalone, "unavailable"
	}
	cleanConfigPath := filepath.Clean(configPath)
	for _, deployment := range deployments {
		if filepath.Clean(deployment.ConfigPath) != cleanConfigPath {
			continue
		}
		if deployment.Scope != daemon.ScopeUser && deployment.Scope != daemon.ScopeSystem {
			continue
		}
		return settingsDeployment{
			Scope:       deployment.Scope,
			RuntimeMode: "service",
			ConfigPath:  configPath,
		}, "matched"
	}
	return standalone, settingsDeploymentStandalone
}

func settingsRestartForDeployment(
	required bool,
	changedKeys []string,
	backupPath string,
	deployment settingsDeployment,
) settingsRestart {
	restart := settingsRestart{
		Required:    required,
		Available:   settingsDeploymentRestartAvailable(deployment),
		ChangedKeys: slices.Clone(changedKeys),
		BackupPath:  backupPath,
	}
	switch deployment.Scope {
	case daemon.ScopeUser:
		restart.Command = "sentinel service restart --scope user"
		restart.Instruction = "Restart Sentinel here after reviewing the saved configuration."
	case daemon.ScopeSystem:
		restart.Command = "sudo sentinel service restart --scope system"
		restart.Instruction = "Restart Sentinel here after reviewing the saved configuration."
	default:
		restart.Instruction = "Restart Sentinel with the external supervisor that owns this process."
	}
	return restart
}

func settingsDeploymentRestartAvailable(deployment settingsDeployment) bool {
	if deployment.RuntimeMode != "service" {
		return false
	}
	if deployment.Scope != daemon.ScopeUser && deployment.Scope != daemon.ScopeSystem {
		return false
	}
	return daemon.RequireScopeAccess(deployment.Scope) == nil
}
