package api

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/opus-domini/sentinel/internal/config"
	"github.com/opus-domini/sentinel/internal/humanize"
	"github.com/opus-domini/sentinel/internal/userswitch"
	"github.com/opus-domini/sentinel/internal/validate"
)

const settingsRootAccount = "root"

const (
	secretActionKeep    = "keep"
	secretActionReplace = "replace"
	secretActionClear   = "clear"
)

func settingsChangedKeys(req patchSettingsRequest, current config.State) []string {
	keys := experienceSettingsKeys(req.Experience)
	keys = append(keys, operationsSettingsKeys(req.Operations)...)
	keys = append(keys, integrationSettingsKeys(req.Integrations)...)
	keys = append(keys, accountSettingsKeys(req.Accounts, current)...)
	return append(keys, accessSettingsKeys(req.Access)...)
}

func experienceSettingsKeys(req *patchExperience) []string {
	if req == nil {
		return nil
	}
	var keys []string
	if req.Timezone != nil {
		keys = append(keys, config.FieldServerTimezone)
	}
	if req.Locale != nil {
		keys = append(keys, config.FieldServerLocale)
	}
	return keys
}

func operationsSettingsKeys(req *patchOperations) []string {
	if req == nil {
		return nil
	}
	var keys []string
	if req.Watchtower != nil {
		if req.Watchtower.Enabled != nil {
			keys = append(keys, config.FieldWatchtowerEnabled)
		}
		if req.Watchtower.TickInterval != nil {
			keys = append(keys, config.FieldWatchtowerTickInterval)
		}
		if req.Watchtower.CaptureLines != nil {
			keys = append(keys, config.FieldWatchtowerCaptureLines)
		}
		if req.Watchtower.CaptureTimeout != nil {
			keys = append(keys, config.FieldWatchtowerCaptureTimeout)
		}
		if req.Watchtower.JournalRows != nil {
			keys = append(keys, config.FieldWatchtowerJournalRows)
		}
	}
	if req.Runbooks != nil && req.Runbooks.MaxConcurrent != nil {
		keys = append(keys, config.FieldRunbooksMaxConcurrent)
	}
	if req.Log != nil && req.Log.Level != nil {
		keys = append(keys, config.FieldLogLevel)
	}
	return keys
}

func integrationSettingsKeys(req *patchIntegrations) []string {
	if req == nil {
		return nil
	}
	var keys []string
	if req.MCP != nil {
		if req.MCP.Enabled != nil {
			keys = append(keys, config.FieldMCPEnabled)
		}
	}
	if req.HealthReport != nil {
		if req.HealthReport.Schedule != nil {
			keys = append(keys, config.FieldHealthReportSchedule)
		}
		if secretMutationChangesValue(req.HealthReport.WebhookURL) {
			keys = append(keys, config.FieldHealthReportWebhookURL)
		}
	}
	return keys
}

func accountSettingsKeys(req *patchAccounts, current config.State) []string {
	if req == nil {
		return nil
	}
	var keys []string
	allowedField, _ := current.Field(config.FieldMultiUserAllowedUsers)
	if req.AllowedUsers != nil ||
		req.AllowRootTarget != nil && allowedField.Editable && len(current.Effective.MultiUser.AllowedUsers) > 0 {
		keys = append(keys, config.FieldMultiUserAllowedUsers)
	}
	if req.AllowRootTarget != nil {
		keys = append(keys, config.FieldMultiUserAllowRootTarget)
	}
	if req.UserSwitchMethod != nil {
		keys = append(keys, config.FieldMultiUserUserSwitchMethod)
	}
	return keys
}

func (h *Handler) applyExperienceSettings(candidate *config.Config, req *patchExperience) error {
	if req == nil {
		return nil
	}
	if req.Timezone != nil {
		timezone := strings.TrimSpace(*req.Timezone)
		if timezone == "" {
			return config.ValidationError{Path: h.configService.Path(), Issues: []string{"server.timezone is required"}}
		}
		candidate.Server.Timezone = timezone
	}
	if req.Locale != nil {
		candidate.Server.Locale = strings.TrimSpace(*req.Locale)
	}
	return nil
}

func (h *Handler) applyOperationsSettings(candidate *config.Config, req *patchOperations) error {
	if req == nil {
		return nil
	}
	if err := h.applyWatchtowerSettings(candidate, req.Watchtower); err != nil {
		return err
	}
	if req.Runbooks != nil && req.Runbooks.MaxConcurrent != nil {
		candidate.Runbooks.MaxConcurrent = *req.Runbooks.MaxConcurrent
	}
	if req.Log != nil && req.Log.Level != nil {
		candidate.Log.Level = strings.TrimSpace(*req.Log.Level)
	}
	return nil
}

func (h *Handler) applyWatchtowerSettings(candidate *config.Config, req *patchWatchtower) error {
	if req == nil {
		return nil
	}
	if req.Enabled != nil {
		candidate.Watchtower.Enabled = *req.Enabled
	}
	if req.TickInterval != nil {
		value, err := parseSettingsDuration(config.FieldWatchtowerTickInterval, *req.TickInterval, h.configService.Path())
		if err != nil {
			return err
		}
		candidate.Watchtower.TickInterval = value
	}
	if req.CaptureLines != nil {
		candidate.Watchtower.CaptureLines = *req.CaptureLines
	}
	if req.CaptureTimeout != nil {
		value, err := parseSettingsDuration(config.FieldWatchtowerCaptureTimeout, *req.CaptureTimeout, h.configService.Path())
		if err != nil {
			return err
		}
		candidate.Watchtower.CaptureTimeout = value
	}
	if req.JournalRows != nil {
		candidate.Watchtower.JournalRows = *req.JournalRows
	}
	return nil
}

func (h *Handler) applyIntegrationSettings(candidate *config.Config, req *patchIntegrations) error {
	if req == nil {
		return nil
	}
	if req.MCP != nil {
		if req.MCP.Enabled != nil {
			candidate.MCP.Enabled = *req.MCP.Enabled
		}
	}
	if req.HealthReport != nil {
		if req.HealthReport.Schedule != nil {
			candidate.HealthReport.Schedule = strings.TrimSpace(*req.HealthReport.Schedule)
		}
		applySecretMutation(&candidate.HealthReport.WebhookURL, req.HealthReport.WebhookURL)
	}
	return nil
}

func (h *Handler) applyAccountSettings(
	candidate *config.Config,
	req *patchAccounts,
	current config.State,
) error {
	if req == nil {
		return nil
	}

	systemUsers := h.systemUsers()
	finalRootAllowed := current.Effective.MultiUser.AllowRootTarget
	if req.AllowRootTarget != nil {
		finalRootAllowed = *req.AllowRootTarget
		if finalRootAllowed && !slices.Contains(systemUsers, settingsRootAccount) {
			return h.accountValidationError("multi_user.allow_root_target cannot be enabled because root was not detected")
		}
		candidate.MultiUser.AllowRootTarget = finalRootAllowed
	}

	allowedField, _ := current.Field(config.FieldMultiUserAllowedUsers)
	switch {
	case req.AllowedUsers != nil:
		allowed, err := h.validateAllowedUsers(*req.AllowedUsers, systemUsers)
		if err != nil {
			return err
		}
		if slices.Contains(allowed, settingsRootAccount) && !finalRootAllowed {
			if req.AllowRootTarget == nil || *req.AllowRootTarget {
				return h.accountValidationError("multi_user.allowed_users cannot include root while multi_user.allow_root_target is false")
			}
			allowed = removeString(allowed, settingsRootAccount)
		}
		if req.AllowRootTarget != nil && *req.AllowRootTarget && len(allowed) > 0 &&
			!slices.Contains(allowed, settingsRootAccount) {
			allowed = append(allowed, settingsRootAccount)
			slices.Sort(allowed)
		}
		candidate.MultiUser.AllowedUsers = allowed
	case req.AllowRootTarget != nil && allowedField.Editable &&
		len(current.Effective.MultiUser.AllowedUsers) > 0:
		allowed := slices.Clone(candidate.MultiUser.AllowedUsers)
		if *req.AllowRootTarget {
			if !slices.Contains(allowed, settingsRootAccount) {
				allowed = append(allowed, settingsRootAccount)
				slices.Sort(allowed)
			}
		} else {
			allowed = removeString(allowed, settingsRootAccount)
		}
		candidate.MultiUser.AllowedUsers = allowed
	}

	if req.UserSwitchMethod != nil {
		method, err := userswitch.ParseMethod(*req.UserSwitchMethod)
		if err != nil {
			return h.accountValidationError("multi_user.user_switch_method " + err.Error())
		}
		candidate.MultiUser.UserSwitchMethod = method
	}
	return nil
}

func (h *Handler) validateAllowedUsers(values, systemUsers []string) ([]string, error) {
	if len(values) > 0 && len(systemUsers) == 0 {
		return nil, h.accountValidationError("multi_user.allowed_users cannot be changed because the system user inventory is unavailable")
	}
	seen := make(map[string]struct{}, len(values))
	allowed := make([]string, 0, len(values))
	for _, raw := range values {
		value := strings.TrimSpace(raw)
		if value == "" || value != raw {
			return nil, h.accountValidationError("multi_user.allowed_users entries must be non-empty exact account names")
		}
		if _, duplicate := seen[value]; duplicate {
			return nil, h.accountValidationError("multi_user.allowed_users contains duplicate account " + value)
		}
		if !slices.Contains(systemUsers, value) {
			return nil, h.accountValidationError("multi_user.allowed_users contains unknown account " + value)
		}
		seen[value] = struct{}{}
		allowed = append(allowed, value)
	}
	slices.Sort(allowed)
	return allowed, nil
}

func (h *Handler) accountValidationError(issue string) error {
	return config.ValidationError{Path: h.configService.Path(), Issues: []string{issue}}
}

func removeString(values []string, target string) []string {
	filtered := make([]string, 0, len(values))
	for _, value := range values {
		if value != target {
			filtered = append(filtered, value)
		}
	}
	return filtered
}

func validateIntegrationSecretMutations(req *patchIntegrations) error {
	if req == nil {
		return nil
	}
	if req.HealthReport != nil {
		if err := validateSecretMutation("integrations.healthReport.webhookUrl", req.HealthReport.WebhookURL); err != nil {
			return err
		}
	}
	return nil
}

func validateSecretMutation(field string, mutation *patchSecretMutation) error {
	if mutation == nil {
		return nil
	}
	switch mutation.Action {
	case secretActionKeep, secretActionClear:
		if mutation.Value != "" {
			return fmt.Errorf("%w: %s does not accept a value for action %q", errInvalidSettingsRequest, field, mutation.Action)
		}
	case secretActionReplace:
		if strings.TrimSpace(mutation.Value) == "" {
			return fmt.Errorf("%w: %s requires a non-empty replacement", errInvalidSettingsRequest, field)
		}
	default:
		return fmt.Errorf("%w: %s action must be keep, replace, or clear", errInvalidSettingsRequest, field)
	}
	return nil
}

func secretMutationChangesValue(mutation *patchSecretMutation) bool {
	return mutation != nil && (mutation.Action == secretActionReplace || mutation.Action == secretActionClear)
}

func hasExplicitSecretKeep(integrations *patchIntegrations, access *patchAccess) bool {
	integrationKeep := integrations != nil &&
		integrations.HealthReport != nil &&
		integrations.HealthReport.WebhookURL != nil &&
		integrations.HealthReport.WebhookURL.Action == secretActionKeep
	accessKeep := access != nil &&
		access.Token != nil &&
		access.Token.Action == secretActionKeep
	return integrationKeep || accessKeep
}

func applySecretMutation(target *string, mutation *patchSecretMutation) {
	if mutation == nil {
		return
	}
	switch mutation.Action {
	case secretActionReplace:
		*target = strings.TrimSpace(mutation.Value)
	case secretActionClear:
		*target = ""
	}
}

func buildExperienceSettings(state config.State) settingsExperience {
	timezoneField, _ := state.Field(config.FieldServerTimezone)
	localeField, _ := state.Field(config.FieldServerLocale)
	return settingsExperience{
		Timezone: buildStringSetting(
			timezoneField,
			state.Persisted.Server.Timezone,
			state.Effective.Server.Timezone,
			state.Default.Server.Timezone,
			stringValidation{
				Required:    true,
				Format:      "iana-timezone",
				AllowCustom: true,
				Options:     timezoneOptions(),
			},
		),
		Locale: buildStringSetting(
			localeField,
			state.Persisted.Server.Locale,
			state.Effective.Server.Locale,
			state.Default.Server.Locale,
			stringValidation{
				Required:    false,
				Format:      "bcp-47",
				AllowCustom: false,
				Options:     localeOptions(),
			},
		),
	}
}

func buildOperationsSettings(state config.State) settingsOperations {
	watchtowerEnabledField, _ := state.Field(config.FieldWatchtowerEnabled)
	watchtowerTickField, _ := state.Field(config.FieldWatchtowerTickInterval)
	watchtowerLinesField, _ := state.Field(config.FieldWatchtowerCaptureLines)
	watchtowerTimeoutField, _ := state.Field(config.FieldWatchtowerCaptureTimeout)
	watchtowerJournalField, _ := state.Field(config.FieldWatchtowerJournalRows)
	runbooksConcurrentField, _ := state.Field(config.FieldRunbooksMaxConcurrent)
	logLevelField, _ := state.Field(config.FieldLogLevel)

	return settingsOperations{
		Watchtower: settingsWatchtower{
			Enabled: buildBoolSetting(
				watchtowerEnabledField,
				state.Persisted.Watchtower.Enabled,
				state.Effective.Watchtower.Enabled,
				state.Default.Watchtower.Enabled,
			),
			TickInterval: buildStringSetting(
				watchtowerTickField,
				humanize.Duration(state.Persisted.Watchtower.TickInterval),
				humanize.Duration(state.Effective.Watchtower.TickInterval),
				humanize.Duration(state.Default.Watchtower.TickInterval),
				stringValidation{
					Required:    true,
					Format:      "duration",
					AllowCustom: true,
					Options:     []settingOption{},
					Min:         humanize.Duration(config.MinWatchtowerTickInterval),
					Max:         humanize.Duration(config.MaxWatchtowerTickInterval),
				},
			),
			CaptureLines: buildIntegerSetting(
				watchtowerLinesField,
				state.Persisted.Watchtower.CaptureLines,
				state.Effective.Watchtower.CaptureLines,
				state.Default.Watchtower.CaptureLines,
				config.MinWatchtowerCaptureLines,
				config.MaxWatchtowerCaptureLines,
			),
			CaptureTimeout: buildStringSetting(
				watchtowerTimeoutField,
				humanize.Duration(state.Persisted.Watchtower.CaptureTimeout),
				humanize.Duration(state.Effective.Watchtower.CaptureTimeout),
				humanize.Duration(state.Default.Watchtower.CaptureTimeout),
				stringValidation{
					Required:    true,
					Format:      "duration",
					AllowCustom: true,
					Options:     []settingOption{},
					Min:         humanize.Duration(config.MinWatchtowerCaptureTimeout),
					Max:         humanize.Duration(config.MaxWatchtowerCaptureTimeout),
				},
			),
			JournalRows: buildIntegerSetting(
				watchtowerJournalField,
				state.Persisted.Watchtower.JournalRows,
				state.Effective.Watchtower.JournalRows,
				state.Default.Watchtower.JournalRows,
				config.MinWatchtowerJournalRows,
				config.MaxWatchtowerJournalRows,
			),
		},
		Runbooks: settingsRunbooks{
			MaxConcurrent: buildIntegerSetting(
				runbooksConcurrentField,
				state.Persisted.Runbooks.MaxConcurrent,
				state.Effective.Runbooks.MaxConcurrent,
				state.Default.Runbooks.MaxConcurrent,
				config.MinRunbooksMaxConcurrent,
				config.MaxRunbooksMaxConcurrent,
			),
		},
		Log: settingsLog{
			Level: buildStringSetting(
				logLevelField,
				state.Persisted.Log.Level,
				state.Effective.Log.Level,
				state.Default.Log.Level,
				stringValidation{
					Required:    true,
					AllowCustom: false,
					Options:     logLevelOptions(),
				},
			),
		},
	}
}

func (h *Handler) buildIntegrationsSettings(state config.State) settingsIntegrations {
	serverTokenField, _ := state.Field(config.FieldServerToken)
	mcpField, _ := state.Field(config.FieldMCPEnabled)
	healthReportScheduleField, _ := state.Field(config.FieldHealthReportSchedule)
	healthReportWebhookField, _ := state.Field(config.FieldHealthReportWebhookURL)

	return settingsIntegrations{
		MCP: settingsMCP{
			Enabled: buildBoolSetting(
				mcpField,
				state.Persisted.MCP.Enabled,
				state.Effective.MCP.Enabled,
				state.Default.MCP.Enabled,
			),
			Token:                  buildSensitiveSetting(serverTokenField, ""),
			RuntimeTokenConfigured: h.settings.TokenConfigured(),
			Endpoint:               "/mcp",
		},
		HealthReport: settingsHealthReport{
			Schedule: buildStringSetting(
				healthReportScheduleField,
				state.Persisted.HealthReport.Schedule,
				state.Effective.HealthReport.Schedule,
				state.Default.HealthReport.Schedule,
				stringValidation{
					Required:    false,
					Format:      "cron",
					AllowCustom: true,
					Options:     []settingOption{},
				},
			),
			WebhookURL: buildSensitiveSetting(healthReportWebhookField, "url"),
			NextActivation: nextHealthReportActivation(
				state.Effective.HealthReport.Schedule,
				state.Effective.Server.Timezone,
				healthReportWebhookField.Configured,
			),
		},
	}
}

func (h *Handler) buildAccountsSettings(state config.State) settingsAccounts {
	allowedUsersField, _ := state.Field(config.FieldMultiUserAllowedUsers)
	allowRootField, _ := state.Field(config.FieldMultiUserAllowRootTarget)
	switchMethodField, _ := state.Field(config.FieldMultiUserUserSwitchMethod)
	systemUsers := h.systemUsers()
	processUser, processIsRoot := settingsProcessIdentity()

	return settingsAccounts{
		ProcessUser:        processUser,
		ProcessIsRoot:      processIsRoot,
		InventoryAvailable: len(systemUsers) > 0,
		Users: settingsSystemUsers(
			systemUsers,
			processUser,
			state.Effective.MultiUser.AllowedUsers,
			state.Effective.MultiUser.AllowRootTarget,
		),
		AllowedUsers: buildStringListSetting(
			allowedUsersField,
			state.Persisted.MultiUser.AllowedUsers,
			state.Effective.MultiUser.AllowedUsers,
			state.Default.MultiUser.AllowedUsers,
			stringListValidation{
				Required:    false,
				AllowCustom: false,
				Options:     accountOptions(systemUsers),
			},
		),
		AllowRootTarget: buildBoolSetting(
			allowRootField,
			state.Persisted.MultiUser.AllowRootTarget,
			state.Effective.MultiUser.AllowRootTarget,
			state.Default.MultiUser.AllowRootTarget,
		),
		UserSwitchMethod: buildStringSetting(
			switchMethodField,
			state.Persisted.MultiUser.UserSwitchMethod,
			state.Effective.MultiUser.UserSwitchMethod,
			state.Default.MultiUser.UserSwitchMethod,
			stringValidation{
				Required:    true,
				AllowCustom: false,
				Options: []settingOption{
					{Value: userswitch.MethodSudo, Label: "sudo"},
					{Value: userswitch.MethodSystemdRun, Label: "systemd-run"},
				},
			},
		),
		MethodCapabilities: h.settingsMethodCapabilities(),
		PrivilegeGuidance:  "Sentinel detects executables but cannot grant sudo permissions. Configure passwordless policy for the process user and selected targets outside Sentinel.",
	}
}

func (h *Handler) buildAccessSettings(
	state config.State,
	deployment settingsDeployment,
	deploymentRestart settingsRestart,
) settingsAccess {
	serverTokenField, _ := state.Field(config.FieldServerToken)
	serverHostField, _ := state.Field(config.FieldServerHost)
	serverPortField, _ := state.Field(config.FieldServerPort)
	allowedOriginsField, _ := state.Field(config.FieldServerAllowedOrigins)
	trustedProxiesField, _ := state.Field(config.FieldServerTrustedProxies)
	cookieSecureField, _ := state.Field(config.FieldServerCookieSecure)
	allowInsecureCookieField, _ := state.Field(config.FieldServerAllowInsecureCookie)

	return settingsAccess{
		Listener: settingsListener{
			Host: buildStringSetting(
				serverHostField,
				state.Persisted.Server.Host,
				state.Effective.Server.Host,
				state.Default.Server.Host,
				stringValidation{
					Required:    true,
					Format:      "listen-host",
					AllowCustom: true,
					Options:     []settingOption{},
				},
			),
			Port: buildIntegerSetting(
				serverPortField,
				state.Persisted.Server.Port,
				state.Effective.Server.Port,
				state.Default.Server.Port,
				1,
				65535,
			),
			Classification: settingsListenerClassification(state.Effective.Server.Host),
			Address:        state.Effective.Address(),
		},
		Authentication: settingsAuthentication{
			Token:                  buildSensitiveSetting(serverTokenField, ""),
			RuntimeTokenConfigured: h.settings.TokenConfigured(),
		},
		Origins: settingsOrigins{
			Allowed: buildStringListSetting(
				allowedOriginsField,
				state.Persisted.Server.AllowedOrigins,
				state.Effective.Server.AllowedOrigins,
				state.Default.Server.AllowedOrigins,
				stringListValidation{
					Required:    false,
					AllowCustom: true,
					Options:     []settingOption{},
				},
			),
		},
		Proxies: settingsProxies{
			Trusted: buildStringListSetting(
				trustedProxiesField,
				state.Persisted.Server.TrustedProxies,
				state.Effective.Server.TrustedProxies,
				state.Default.Server.TrustedProxies,
				stringListValidation{
					Required:    false,
					AllowCustom: true,
					Options:     []settingOption{},
				},
			),
		},
		Cookies: settingsCookies{
			Secure: buildStringSetting(
				cookieSecureField,
				state.Persisted.Server.CookieSecure,
				state.Effective.Server.CookieSecure,
				state.Default.Server.CookieSecure,
				stringValidation{
					Required:    true,
					AllowCustom: false,
					Options: []settingOption{
						{Value: config.CookieSecureAuto, Label: "Auto"},
						{Value: config.CookieSecureAlways, Label: "Always secure"},
						{Value: config.CookieSecureNever, Label: "Never secure"},
					},
				},
			),
			AllowInsecure: buildBoolSetting(
				allowInsecureCookieField,
				state.Persisted.Server.AllowInsecureCookie,
				state.Effective.Server.AllowInsecureCookie,
				state.Default.Server.AllowInsecureCookie,
			),
		},
		Recovery: settingsRecoveryForDeployment(
			h.configService.Path(),
			h.configService.BackupPath(),
			deployment,
			deploymentRestart,
		),
	}
}

func (h *Handler) systemUsers() []string {
	if h == nil || h.guard == nil {
		return []string{}
	}
	users := slices.Clone(h.guard.SystemUsers())
	slices.Sort(users)
	return slices.Compact(users)
}

func settingsProcessIdentity() (string, bool) {
	isRoot := osGeteuid() == 0
	current, err := osCurrentUser()
	if err != nil || current == nil {
		if isRoot {
			return settingsRootAccount, true
		}
		return "", false
	}
	name := strings.TrimSpace(current.Username)
	return name, isRoot
}

func settingsSystemUsers(
	systemUsers []string,
	processUser string,
	explicitAllowed []string,
	allowRoot bool,
) []settingsSystemUser {
	users := make([]settingsSystemUser, 0, len(systemUsers))
	for _, name := range systemUsers {
		allowed := len(explicitAllowed) == 0 || slices.Contains(explicitAllowed, name)
		if name == settingsRootAccount && !allowRoot {
			allowed = false
		}
		users = append(users, settingsSystemUser{
			Name:        name,
			ProcessUser: name == processUser,
			Root:        name == settingsRootAccount,
			Allowed:     allowed,
		})
	}
	return users
}

func accountOptions(systemUsers []string) []settingOption {
	options := make([]settingOption, 0, len(systemUsers))
	for _, name := range systemUsers {
		options = append(options, settingOption{Value: name, Label: name})
	}
	return options
}

func (h *Handler) settingsMethodCapabilities() []settingsMethodCapability {
	provider := userswitch.Capabilities
	if h != nil && h.switchCapabilities != nil {
		provider = h.switchCapabilities
	}
	capabilities := provider()
	result := make([]settingsMethodCapability, 0, len(capabilities))
	for _, capability := range capabilities {
		result = append(result, settingsMethodCapability{
			Value:     capability.Method,
			Label:     capability.Method,
			Available: capability.Available,
			Detail:    capability.Detail,
		})
	}
	return result
}

func buildStringSetting(
	field config.FieldState,
	persisted string,
	effective string,
	defaultValue string,
	validation stringValidation,
) stringSetting {
	setting := stringSetting{
		EffectiveValue: effective,
		DefaultValue:   defaultValue,
		Source:         field.Source,
		Editable:       field.Editable,
		ApplyMode:      field.ApplyMode,
		RestartPending: field.RestartPending,
		Validation:     validation,
	}
	if field.Defined {
		value := persisted
		setting.PersistedValue = &value
	}
	return setting
}

func buildStringListSetting(
	field config.FieldState,
	persisted []string,
	effective []string,
	defaultValue []string,
	validation stringListValidation,
) stringListSetting {
	setting := stringListSetting{
		EffectiveValue: slices.Clone(effective),
		DefaultValue:   slices.Clone(defaultValue),
		Source:         field.Source,
		Editable:       field.Editable,
		ApplyMode:      field.ApplyMode,
		RestartPending: field.RestartPending,
		Validation:     validation,
	}
	if field.Defined {
		value := slices.Clone(persisted)
		setting.PersistedValue = &value
	}
	return setting
}

func buildBoolSetting(field config.FieldState, persisted, effective, defaultValue bool) boolSetting {
	setting := boolSetting{
		EffectiveValue: effective,
		DefaultValue:   defaultValue,
		Source:         field.Source,
		Editable:       field.Editable,
		ApplyMode:      field.ApplyMode,
		RestartPending: field.RestartPending,
		Validation:     boolValidation{Required: true},
	}
	if field.Defined {
		value := persisted
		setting.PersistedValue = &value
	}
	return setting
}

func buildIntegerSetting(
	field config.FieldState,
	persisted int,
	effective int,
	defaultValue int,
	minValue int,
	maxValue int,
) integerSetting {
	setting := integerSetting{
		EffectiveValue: effective,
		DefaultValue:   defaultValue,
		Source:         field.Source,
		Editable:       field.Editable,
		ApplyMode:      field.ApplyMode,
		RestartPending: field.RestartPending,
		Validation: integerValidation{
			Required: true,
			Min:      minValue,
			Max:      maxValue,
			Step:     1,
		},
	}
	if field.Defined {
		value := persisted
		setting.PersistedValue = &value
	}
	return setting
}

func buildSensitiveSetting(field config.FieldState, format string) sensitiveSetting {
	return sensitiveSetting{
		Configured:     field.Configured,
		Source:         field.Source,
		Editable:       field.Editable,
		ApplyMode:      field.ApplyMode,
		RestartPending: field.RestartPending,
		Validation: sensitiveValidation{
			Required: false,
			Format:   format,
		},
	}
}

func parseSettingsDuration(key, raw, path string) (time.Duration, error) {
	value, ok := config.ParseDuration(raw)
	if !ok {
		return 0, config.ValidationError{
			Path:   path,
			Issues: []string{key + " must be a positive duration such as 150ms, 1s, or 1m"},
		}
	}
	return value, nil
}

func nextHealthReportActivation(schedule, timezone string, webhookConfigured bool) string {
	schedule = strings.TrimSpace(schedule)
	if schedule == "" || !webhookConfigured {
		return ""
	}
	parsed, err := validate.ParseCron(schedule)
	if err != nil {
		return ""
	}
	location, err := time.LoadLocation(timezone)
	if err != nil {
		location = time.UTC
	}
	return parsed.Next(time.Now().In(location)).Format(time.RFC3339)
}

func timezoneOptions() []settingOption {
	values := []string{
		"Local",
		"UTC",
		"America/New_York",
		"America/Chicago",
		"America/Denver",
		"America/Los_Angeles",
		"America/Sao_Paulo",
		"America/Argentina/Buenos_Aires",
		"America/Mexico_City",
		"America/Toronto",
		"America/Vancouver",
		"Europe/London",
		"Europe/Paris",
		"Europe/Berlin",
		"Europe/Madrid",
		"Europe/Rome",
		"Europe/Amsterdam",
		"Europe/Moscow",
		"Europe/Istanbul",
		"Asia/Tokyo",
		"Asia/Shanghai",
		"Asia/Kolkata",
		"Asia/Singapore",
		"Asia/Seoul",
		"Asia/Dubai",
		"Australia/Sydney",
		"Australia/Melbourne",
		"Pacific/Auckland",
	}
	options := make([]settingOption, 0, len(values))
	for _, value := range values {
		options = append(options, settingOption{Value: value, Label: value})
	}
	return options
}

func localeOptions() []settingOption {
	options := make([]settingOption, 0, len(config.SupportedLocales()))
	for _, value := range config.SupportedLocales() {
		options = append(options, settingOption{Value: value, Label: localeLabel(value)})
	}
	return options
}

func logLevelOptions() []settingOption {
	return []settingOption{
		{Value: "debug", Label: "Debug"},
		{Value: "info", Label: "Info"},
		{Value: "warn", Label: "Warn"},
		{Value: "error", Label: "Error"},
	}
}

func localeLabel(value string) string {
	switch value {
	case "":
		return "Browser default"
	case "en-US":
		return "English (US)"
	case "en-GB":
		return "English (UK)"
	case "pt-BR":
		return "Português (Brasil)"
	case "pt-PT":
		return "Português (Portugal)"
	case "es-ES":
		return "Español (España)"
	case "es-MX":
		return "Español (México)"
	case "fr-FR":
		return "Français"
	case "de-DE":
		return "Deutsch"
	case "it-IT":
		return "Italiano"
	case "nl-NL":
		return "Nederlands"
	case "ja-JP":
		return "日本語"
	case "zh-CN":
		return "中文 (简体)"
	case "ko-KR":
		return "한국어"
	case "ru-RU":
		return "Русский"
	case "tr-TR":
		return "Türkçe"
	case "ar-SA":
		return "العربية"
	case "hi-IN":
		return "हिन्दी"
	default:
		return fmt.Sprintf("Locale %s", value)
	}
}
