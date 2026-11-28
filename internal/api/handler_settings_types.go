package api

import "github.com/opus-domini/sentinel/internal/config"

type settingsResponse struct {
	Revision     string               `json:"revision"`
	Metadata     settingsMetadata     `json:"metadata"`
	Deployment   settingsDeployment   `json:"deployment"`
	Restart      settingsRestart      `json:"restart"`
	Experience   settingsExperience   `json:"experience"`
	Operations   settingsOperations   `json:"operations"`
	Integrations settingsIntegrations `json:"integrations"`
	Accounts     settingsAccounts     `json:"accounts"`
	Access       settingsAccess       `json:"access"`
	Diagnostics  settingsDiagnostics  `json:"diagnostics"`
}

type settingsMetadata struct {
	Version string `json:"version"`
}

type settingsDeployment struct {
	Scope       string `json:"scope"`
	RuntimeMode string `json:"runtimeMode"`
	ConfigPath  string `json:"configPath"`
}

type settingsRestart struct {
	Required    bool     `json:"required"`
	Available   bool     `json:"available"`
	ChangedKeys []string `json:"changedKeys"`
	Command     string   `json:"command,omitempty"`
	BackupPath  string   `json:"backupPath"`
	Instruction string   `json:"instruction"`
}

type settingsRestartAccepted struct {
	Status      string   `json:"status"`
	Scope       string   `json:"scope"`
	ChangedKeys []string `json:"changedKeys"`
}

type settingsExperience struct {
	Timezone stringSetting `json:"timezone"`
	Locale   stringSetting `json:"locale"`
}

type settingsOperations struct {
	Watchtower settingsWatchtower `json:"watchtower"`
	Runbooks   settingsRunbooks   `json:"runbooks"`
	Log        settingsLog        `json:"log"`
}

type settingsWatchtower struct {
	Enabled        boolSetting    `json:"enabled"`
	TickInterval   stringSetting  `json:"tickInterval"`
	CaptureLines   integerSetting `json:"captureLines"`
	CaptureTimeout stringSetting  `json:"captureTimeout"`
	JournalRows    integerSetting `json:"journalRows"`
}

type settingsRunbooks struct {
	MaxConcurrent integerSetting `json:"maxConcurrent"`
}

type settingsLog struct {
	Level stringSetting `json:"level"`
}

type settingsIntegrations struct {
	MCP          settingsMCP          `json:"mcp"`
	HealthReport settingsHealthReport `json:"healthReport"`
}

type settingsMCP struct {
	Enabled                boolSetting      `json:"enabled"`
	Token                  sensitiveSetting `json:"token"`
	RuntimeTokenConfigured bool             `json:"runtimeTokenConfigured"`
	Endpoint               string           `json:"endpoint"`
}

type settingsHealthReport struct {
	Schedule       stringSetting    `json:"schedule"`
	WebhookURL     sensitiveSetting `json:"webhookUrl"`
	NextActivation string           `json:"nextActivation,omitempty"`
}

type settingsAccounts struct {
	ProcessUser        string                     `json:"processUser"`
	ProcessIsRoot      bool                       `json:"processIsRoot"`
	InventoryAvailable bool                       `json:"inventoryAvailable"`
	Users              []settingsSystemUser       `json:"users"`
	AllowedUsers       stringListSetting          `json:"allowedUsers"`
	AllowRootTarget    boolSetting                `json:"allowRootTarget"`
	UserSwitchMethod   stringSetting              `json:"userSwitchMethod"`
	MethodCapabilities []settingsMethodCapability `json:"methodCapabilities"`
	PrivilegeGuidance  string                     `json:"privilegeGuidance"`
}

type settingsSystemUser struct {
	Name        string `json:"name"`
	ProcessUser bool   `json:"processUser"`
	Root        bool   `json:"root"`
	Allowed     bool   `json:"allowed"`
}

type settingsMethodCapability struct {
	Value     string `json:"value"`
	Label     string `json:"label"`
	Available bool   `json:"available"`
	Detail    string `json:"detail"`
}

type settingsDiagnostics struct {
	ConfigExists         bool     `json:"configExists"`
	EnvironmentOwnedKeys []string `json:"environmentOwnedKeys"`
	ReadOnlyKeys         []string `json:"readOnlyKeys"`
	DeploymentDetection  string   `json:"deploymentDetection"`
}

type settingOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type stringValidation struct {
	Required    bool            `json:"required"`
	Format      string          `json:"format,omitempty"`
	AllowCustom bool            `json:"allowCustom"`
	Options     []settingOption `json:"options"`
	Min         string          `json:"min,omitempty"`
	Max         string          `json:"max,omitempty"`
}

type boolValidation struct {
	Required bool `json:"required"`
}

type integerValidation struct {
	Required bool `json:"required"`
	Min      int  `json:"min"`
	Max      int  `json:"max"`
	Step     int  `json:"step"`
}

type stringSetting struct {
	PersistedValue *string            `json:"persistedValue,omitempty"`
	EffectiveValue string             `json:"effectiveValue"`
	DefaultValue   string             `json:"defaultValue"`
	Source         config.FieldSource `json:"source"`
	Editable       bool               `json:"editable"`
	ApplyMode      config.ApplyMode   `json:"applyMode"`
	RestartPending bool               `json:"restartPending"`
	Validation     stringValidation   `json:"validation"`
}

type stringListSetting struct {
	PersistedValue *[]string            `json:"persistedValue,omitempty"`
	EffectiveValue []string             `json:"effectiveValue"`
	DefaultValue   []string             `json:"defaultValue"`
	Source         config.FieldSource   `json:"source"`
	Editable       bool                 `json:"editable"`
	ApplyMode      config.ApplyMode     `json:"applyMode"`
	RestartPending bool                 `json:"restartPending"`
	Validation     stringListValidation `json:"validation"`
}

type stringListValidation struct {
	Required    bool            `json:"required"`
	AllowCustom bool            `json:"allowCustom"`
	Options     []settingOption `json:"options"`
}

type boolSetting struct {
	PersistedValue *bool              `json:"persistedValue,omitempty"`
	EffectiveValue bool               `json:"effectiveValue"`
	DefaultValue   bool               `json:"defaultValue"`
	Source         config.FieldSource `json:"source"`
	Editable       bool               `json:"editable"`
	ApplyMode      config.ApplyMode   `json:"applyMode"`
	RestartPending bool               `json:"restartPending"`
	Validation     boolValidation     `json:"validation"`
}

type integerSetting struct {
	PersistedValue *int               `json:"persistedValue,omitempty"`
	EffectiveValue int                `json:"effectiveValue"`
	DefaultValue   int                `json:"defaultValue"`
	Source         config.FieldSource `json:"source"`
	Editable       bool               `json:"editable"`
	ApplyMode      config.ApplyMode   `json:"applyMode"`
	RestartPending bool               `json:"restartPending"`
	Validation     integerValidation  `json:"validation"`
}

type sensitiveValidation struct {
	Required bool   `json:"required"`
	Format   string `json:"format,omitempty"`
}

type sensitiveSetting struct {
	Configured     bool                `json:"configured"`
	Source         config.FieldSource  `json:"source"`
	Editable       bool                `json:"editable"`
	ApplyMode      config.ApplyMode    `json:"applyMode"`
	RestartPending bool                `json:"restartPending"`
	Validation     sensitiveValidation `json:"validation"`
}

type patchSettingsRequest struct {
	Experience   *patchExperience   `json:"experience,omitempty"`
	Operations   *patchOperations   `json:"operations,omitempty"`
	Integrations *patchIntegrations `json:"integrations,omitempty"`
	Accounts     *patchAccounts     `json:"accounts,omitempty"`
	Access       *patchAccess       `json:"access,omitempty"`
}

type patchExperience struct {
	Timezone *string `json:"timezone,omitempty"`
	Locale   *string `json:"locale,omitempty"`
}

type patchOperations struct {
	Watchtower *patchWatchtower `json:"watchtower,omitempty"`
	Runbooks   *patchRunbooks   `json:"runbooks,omitempty"`
	Log        *patchLog        `json:"log,omitempty"`
}

type patchWatchtower struct {
	Enabled        *bool   `json:"enabled,omitempty"`
	TickInterval   *string `json:"tickInterval,omitempty"`
	CaptureLines   *int    `json:"captureLines,omitempty"`
	CaptureTimeout *string `json:"captureTimeout,omitempty"`
	JournalRows    *int    `json:"journalRows,omitempty"`
}

type patchRunbooks struct {
	MaxConcurrent *int `json:"maxConcurrent,omitempty"`
}

type patchLog struct {
	Level *string `json:"level,omitempty"`
}

type patchIntegrations struct {
	MCP          *patchMCP          `json:"mcp,omitempty"`
	HealthReport *patchHealthReport `json:"healthReport,omitempty"`
}

type patchMCP struct {
	Enabled *bool `json:"enabled,omitempty"`
}

type patchHealthReport struct {
	Schedule   *string              `json:"schedule,omitempty"`
	WebhookURL *patchSecretMutation `json:"webhookUrl,omitempty"`
}

type patchSecretMutation struct {
	Action string `json:"action"`
	Value  string `json:"value,omitempty"`
}

type patchAccounts struct {
	AllowedUsers     *[]string `json:"allowedUsers,omitempty"`
	AllowRootTarget  *bool     `json:"allowRootTarget,omitempty"`
	UserSwitchMethod *string   `json:"userSwitchMethod,omitempty"`
}
