package api

// Payload field keys and recurring string values shared across REST
// responses, WebSocket event payloads and activity metadata.
// Centralising them keeps the wire vocabulary consistent and typo-safe
// across every handler.
const (
	keyOperationID   = "operationId"
	keyAction        = "action"
	keyAuthenticated = "authenticated"
	keyCreated       = "created"
	keyDeleted       = "deleted"
	keyDirs          = "dirs"
	keyGlobalRev     = "globalRev"
	keyIndex         = "index"
	keyJob           = "job"
	keyJobID         = "jobId"
	keyLauncher      = "launcher"
	keyMessage       = "message"
	keyName          = "name"
	keyOverview      = "overview"
	keyPaneID        = "paneId"
	keyRemoved       = "removed"
	keyRunbook       = "runbook"
	keyRunbooks      = "runbooks"
	keySchedule      = "schedule"
	keyScope         = "scope"
	keyService       = "service"
	keyServices      = "services"
	keySession       = "session"
	keyStatus        = "status"
	keyVerification  = "verification"
)

// Action values carried by the "action" field of event payloads.
const (
	actionSessionCreate = "session.create"
	actionWindowCount   = "window-count"
)
