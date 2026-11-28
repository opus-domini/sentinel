package api

import (
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/opus-domini/sentinel/internal/config"
)

var errInvalidSettingsRequest = errors.New("invalid settings request")

func (h *Handler) getSettings(w http.ResponseWriter, _ *http.Request) {
	if h.configService == nil || h.settings == nil {
		writeError(w, http.StatusServiceUnavailable, "SETTINGS_UNAVAILABLE", "settings are unavailable", nil)
		return
	}
	state, err := h.configService.Read()
	if err != nil {
		writeSettingsErrorWithFallback(w, err, "CONFIG_READ_FAILED", "failed to read settings")
		return
	}
	response := h.settingsResponse(state)
	w.Header().Set("ETag", quoteETag(state.Revision))
	writeData(w, http.StatusOK, response)
}

func (h *Handler) patchSettings(w http.ResponseWriter, r *http.Request) {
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

	var req patchSettingsRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
		return
	}
	current, err := h.configService.Read()
	if err != nil {
		writeSettingsError(w, err)
		return
	}
	if err := h.validateAccessRequest(req.Access); err != nil {
		writeSettingsError(w, err)
		return
	}
	keys, mutate, err := h.settingsMutation(req, current)
	if err != nil {
		writeSettingsError(w, err)
		return
	}
	state, err := h.configService.UpdateWithPreflight(
		r.Context(),
		revision,
		keys,
		mutate,
		h.accessCandidatePreflight(r, req.Access),
	)
	if err != nil {
		writeSettingsError(w, err)
		return
	}
	response := h.settingsResponse(state)
	w.Header().Set("ETag", quoteETag(state.Revision))
	writeData(w, http.StatusOK, response)
}

func (h *Handler) settingsMutation(
	req patchSettingsRequest,
	current config.State,
) ([]string, func(*config.Config) error, error) {
	if err := validateIntegrationSecretMutations(req.Integrations); err != nil {
		return nil, nil, err
	}
	if err := validateAccessSecretMutation(req.Access); err != nil {
		return nil, nil, err
	}
	keys := settingsChangedKeys(req, current)
	if len(keys) == 0 && !hasExplicitSecretKeep(req.Integrations, req.Access) {
		return nil, nil, fmt.Errorf("%w: at least one supported settings field is required", errInvalidSettingsRequest)
	}

	return keys, func(candidate *config.Config) error {
		if err := h.applyExperienceSettings(candidate, req.Experience); err != nil {
			return err
		}
		if err := h.applyOperationsSettings(candidate, req.Operations); err != nil {
			return err
		}
		if err := h.applyIntegrationSettings(candidate, req.Integrations); err != nil {
			return err
		}
		if err := h.applyAccountSettings(candidate, req.Accounts, current); err != nil {
			return err
		}
		return h.applyAccessSettings(candidate, req.Access)
	}, nil
}

func (h *Handler) settingsResponse(state config.State) settingsResponse {
	deployment, detection := h.detectSettingsDeployment(state.Path)
	changedKeys := make([]string, 0)
	environmentKeys := make([]string, 0)
	readOnlyKeys := make([]string, 0)
	for _, key := range config.FieldKeys() {
		field, ok := state.Field(key)
		if !ok {
			continue
		}
		if field.RestartPending {
			changedKeys = append(changedKeys, key)
		}
		if field.Source == config.FieldSourceEnvironment {
			environmentKeys = append(environmentKeys, key)
		}
		if !field.Editable && field.Source != config.FieldSourceEnvironment {
			readOnlyKeys = append(readOnlyKeys, key)
		}
	}

	deploymentRestart := settingsRestartForDeployment(
		len(changedKeys) > 0,
		changedKeys,
		h.configService.BackupPath(),
		deployment,
	)
	return settingsResponse{
		Revision:     state.Revision,
		Metadata:     settingsMetadata{Version: h.settingsVersion()},
		Deployment:   deployment,
		Restart:      deploymentRestart,
		Experience:   buildExperienceSettings(state),
		Operations:   buildOperationsSettings(state),
		Integrations: h.buildIntegrationsSettings(state),
		Accounts:     h.buildAccountsSettings(state),
		Access:       h.buildAccessSettings(state, deployment, deploymentRestart),
		Diagnostics: settingsDiagnostics{
			ConfigExists:         state.Exists,
			EnvironmentOwnedKeys: environmentKeys,
			ReadOnlyKeys:         readOnlyKeys,
			DeploymentDetection:  detection,
		},
	}
}

func (h *Handler) settingsVersion() string {
	version := strings.TrimSpace(h.version)
	if version == "" {
		return defaultMetaVersion
	}
	return version
}

func quoteETag(revision string) string {
	return `"` + revision + `"`
}

func parseETag(value string) (string, error) {
	if strings.HasPrefix(value, "W/") || strings.Contains(value, ",") {
		return "", errors.New("weak or multiple ETags are not supported")
	}
	if len(value) != 66 || value[0] != '"' || value[len(value)-1] != '"' {
		return "", errors.New("ETag must be a quoted SHA-256 revision")
	}
	revision := value[1 : len(value)-1]
	decoded, err := hex.DecodeString(revision)
	if err != nil || len(decoded) != 32 {
		return "", errors.New("ETag must be a quoted SHA-256 revision")
	}
	return revision, nil
}

func writeSettingsError(w http.ResponseWriter, err error) {
	writeSettingsErrorWithFallback(w, err, "CONFIG_WRITE_FAILED", "failed to update settings")
}

func writeSettingsErrorWithFallback(w http.ResponseWriter, err error, fallbackCode, fallbackMsg string) {
	switch {
	case errors.Is(err, config.ErrRevisionConflict):
		writeError(w, http.StatusPreconditionFailed, "CONFIG_CONFLICT", "settings changed since they were loaded", nil)
	case errors.Is(err, config.ErrEnvironmentOwned):
		writeError(
			w,
			http.StatusConflict,
			"ENVIRONMENT_OWNED",
			"setting is controlled by an environment variable",
			struct {
				Field string `json:"field"`
			}{Field: config.EnvironmentOwnedField(err)},
		)
	case errors.Is(err, config.ErrConfigLocked):
		writeError(w, http.StatusLocked, "CONFIG_LOCKED", "settings are being updated by another process", nil)
	case errors.Is(err, errInvalidSettingsRequest):
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", err.Error(), nil)
	default:
		if issues := config.ValidationIssues(err); len(issues) > 0 {
			writeError(
				w,
				http.StatusUnprocessableEntity,
				"CONFIG_INVALID",
				"one or more settings are invalid",
				struct {
					Issues []string `json:"issues"`
				}{Issues: issues},
			)
			return
		}
		writeError(w, http.StatusInternalServerError, fallbackCode, fallbackMsg, nil)
	}
}
