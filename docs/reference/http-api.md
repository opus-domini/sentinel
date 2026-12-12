# HTTP API Reference

## HTTP probes

| GET | Signal | If SQLite is unavailable |
|---|---|---|
| `/livez` | The HTTP server responds | `200` |
| `/readyz` | The shared store answers within 500 ms | `503` |

Both probes return empty bodies and enforce the Origin policy. Neither needs a session cookie. Check the authenticated `/api/meta` endpoint for product details.

The application endpoints below return JSON.

## Response Envelope

Success:

```json
{
  "data": {}
}
```

Error (also used consistently for `/mcp` auth/origin rejections and `/ws/*`
pre-upgrade HTTP rejections):

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "...",
    "details": {}
  }
}
```

## Auth and Origin

When token is configured, auth uses HttpOnly cookies:

1. Client sends `PUT /api/auth/token` with `{"token":"..."}`.
2. Server validates and sets HttpOnly cookie `sentinel_auth`.
3. All subsequent requests are authenticated via this cookie.

Origin checks apply to every API route. The two auth endpoints are public under
that origin policy so a browser can set or clear its credential. Every other
route under `/api/` requires the cookie when `server.token` is configured.

## Auth Endpoints

| Method   | Path              | Purpose           |
| -------- | ----------------- | ----------------- |
| `PUT`    | `/api/auth/token` | Set auth cookie   |
| `DELETE` | `/api/auth/token` | Clear auth cookie |

`PUT /api/auth/token` payload:

```json
{ "token": "..." }
```

## Connection, Metadata, and Filesystem

| Method | Path                    | Purpose                                                                                                                                                                     |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/connection/check` | Verify the authenticated origin/proxy path; returns `{ "status": "ready" }` after guards pass                                                                               |
| `GET`  | `/api/meta`             | Runtime metadata (`tokenRequired`, `defaultCwd`, `version`, `timezone`, `locale`, `hostname`, `processUser`, `isRoot`, `canSwitchUser`, `allowedUsers`, `userSwitchMethod`) |
| `GET`  | `/api/fs/dirs`          | Directory suggestions for session creation                                                                                                                                  |

`/api/fs/dirs` query params: `prefix`, `limit`.

## Tmux Sessions

| Method   | Path                                | Purpose                                 |
| -------- | ----------------------------------- | --------------------------------------- |
| `GET`    | `/api/tmux/sessions`                | List sessions (enriched projection)     |
| `POST`   | `/api/tmux/sessions`                | Create session                          |
| `PATCH`  | `/api/tmux/sessions/{session}`      | Rename session                          |
| `PATCH`  | `/api/tmux/sessions/{session}/icon` | Set session icon                        |
| `DELETE` | `/api/tmux/sessions/{session}`      | Kill session                            |
| `PATCH`  | `/api/tmux/sessions/order`          | Reorder sessions                        |
| `POST`   | `/api/tmux/sessions/{session}/seen` | Mark seen scope (`pane/window/session`) |

Create payload:

```json
{ "name": "dev", "cwd": "/absolute/path", "icon": "rocket", "user": "deploy" }
```

`icon` and `user` are optional. On name collision the server tries `name-1` through `name-99`, so the response `name` may differ from the requested name.

HTTP/SPA creation is always persistent. This endpoint does not accept an MCP
`lifetime` value.

`GET /api/tmux/sessions` includes `lifecycle` only for an ephemeral MCP session:

```json
{
  "data": {
    "sessions": [
      {
        "name": "agent-task",
        "lifecycle": {
          "mode": "ephemeral",
          "source": "mcp",
          "cleanupState": "active",
          "expiresAt": "2026-08-01T18:00:00Z"
        }
      }
    ]
  }
}
```

`cleanupState` is `active`, `grace`, or `cleanup_blocked`. `graceUntil` is
present when the lifecycle has a grace deadline. The HTTP projection never
exposes the MCP `leaseId`; control remains available only through the MCP
lifecycle tools. Sessions without `lifecycle` are persistent or unmanaged.

## Window Launchers

| Method   | Path                                                       | Purpose                       |
| -------- | ---------------------------------------------------------- | ----------------------------- |
| `GET`    | `/api/tmux/launchers`                                      | List window launchers         |
| `POST`   | `/api/tmux/launchers`                                      | Create window launcher        |
| `PATCH`  | `/api/tmux/launchers/order`                                | Reorder window launchers      |
| `PATCH`  | `/api/tmux/launchers/{launcher}`                           | Update window launcher        |
| `DELETE` | `/api/tmux/launchers/{launcher}`                           | Delete window launcher        |
| `POST`   | `/api/tmux/sessions/{session}/launchers/{launcher}/launch` | Launch a window from launcher |

## Session Presets

Session presets back the `Pinned` sessions panel. Pinned sessions are saved and restored on Sentinel startup, and their endpoint keeps the pinned lifecycle separate from reusable session launchers.

| Method   | Path                                        | Purpose                      |
| -------- | ------------------------------------------- | ---------------------------- |
| `GET`    | `/api/tmux/session-presets`                 | List pinned session presets  |
| `POST`   | `/api/tmux/session-presets`                 | Pin a session preset         |
| `PATCH`  | `/api/tmux/session-presets/order`           | Reorder pinned sessions      |
| `PATCH`  | `/api/tmux/session-presets/{preset}`        | Update pinned session preset |
| `DELETE` | `/api/tmux/session-presets/{preset}`        | Unpin session preset         |
| `POST`   | `/api/tmux/session-presets/{preset}/launch` | Start or open pinned session |

## Session Launchers

Session launchers are independent reusable presets shown in the session `+` split-button menu and in `Manage session launchers...`. Creating or updating a launcher only saves the preset; it does not start a tmux session. Launching a session launcher creates a new session from the saved name seed, cwd, icon, and optional target user. If the base name already exists, Sentinel tries `name-1` through `name-99`.

| Method   | Path                                            | Purpose                      |
| -------- | ----------------------------------------------- | ---------------------------- |
| `GET`    | `/api/tmux/session-launchers`                   | List session launchers       |
| `POST`   | `/api/tmux/session-launchers`                   | Create session launcher      |
| `PATCH`  | `/api/tmux/session-launchers/order`             | Reorder session launchers    |
| `PATCH`  | `/api/tmux/session-launchers/{launcher}`        | Update session launcher      |
| `DELETE` | `/api/tmux/session-launchers/{launcher}`        | Delete session launcher      |
| `POST`   | `/api/tmux/session-launchers/{launcher}/launch` | Create session from launcher |

## Tmux Windows and Panes

| Method  | Path                                         | Purpose                  |
| ------- | -------------------------------------------- | ------------------------ |
| `GET`   | `/api/tmux/sessions/{session}/windows`       | List windows             |
| `GET`   | `/api/tmux/sessions/{session}/panes`         | List panes               |
| `PATCH` | `/api/tmux/sessions/{session}/windows/order` | Reorder all live windows |
| `POST`  | `/api/tmux/sessions/{session}/select-window` | Select window            |
| `POST`  | `/api/tmux/sessions/{session}/select-pane`   | Select pane              |
| `POST`  | `/api/tmux/sessions/{session}/new-window`    | Create window            |
| `POST`  | `/api/tmux/sessions/{session}/kill-window`   | Kill window              |
| `POST`  | `/api/tmux/sessions/{session}/kill-pane`     | Kill pane                |
| `POST`  | `/api/tmux/sessions/{session}/split-pane`    | Split pane               |
| `POST`  | `/api/tmux/sessions/{session}/rename-window` | Rename window            |
| `POST`  | `/api/tmux/sessions/{session}/rename-pane`   | Rename pane              |

### Session, window and pane identity

**Breaking change.** Clients must read the opaque `sessionIdentity` from a live
session before mutating it. It binds the account, tmux server process, server
start time and session ID. A position or name can be reused. Read the IDs again
when a session ends or a server restarts. The UI and server ship together.

| Resource under `/api/tmux/sessions/{session}` | Required JSON fields |
| --- | --- |
| `PATCH` | `sessionIdentity`, `newName` |
| `DELETE` | `sessionIdentity` |
| `POST /new-window`, `POST /launchers/{launcher}/launch` | `sessionIdentity` |
| `PATCH /windows/order` | `sessionIdentity`, `windowIds` |
| `POST /select-window`, `POST /kill-window` | `sessionIdentity`, `tmuxWindowId` |
| `POST /rename-window` | `sessionIdentity`, `tmuxWindowId`, `name` |
| `POST /select-pane`, `POST /kill-pane` | `sessionIdentity`, `tmuxWindowId`, `paneId` |
| `POST /rename-pane` | `sessionIdentity`, `tmuxWindowId`, `paneId`, `title` |
| `POST /split-pane` | `sessionIdentity`, `tmuxWindowId`, `paneId`, `direction` |

Use the actual digest from the session in place of the illustrative value below.
Reorder requires each current window ID exactly once and preserves the active
window. A changed set returns `409 WINDOW_ORDER_STALE`.

```json
{
  "sessionIdentity": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "windowIds": ["@2", "@3", "@1"]
}
```

To split the specified pane, choose `vertical` or `horizontal`.

```json
{
  "sessionIdentity": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "tmuxWindowId": "@7",
  "paneId": "%3",
  "direction": "vertical"
}
```

Malformed IDs and panes outside the requested session return 400. A conflicting
identity or stale command target returns `409 WINDOW_TARGET_STALE`. Refresh
before choosing another action. Successful window and pane actions return 204,
except for launchers which return their created window and pane. An optional
`operationId` correlates events with commands. It does not guarantee idempotency.

Session routes share the same name space across known accounts. Session creation
and session launchers choose a free numeric suffix when a name is occupied.
Renaming to a name owned by another account or launching a conflicting pinned
preset returns `409 SESSION_ALREADY_EXISTS`. An unavailable account can prevent
Sentinel from confirming a name is free.

The sessions response lists `unavailableUsers` with the empty string denoting
the default account. A degraded row cannot establish absence. Windows and panes
responses include `sessionIdentity` and `degraded`. Each live pane carries
`tmuxWindowId` and `windowActive`. Clients can compare the server timestamp
`readStartedUs` with the collection time `capturedUs` in activity patches.
Sentinel reads both lists concurrently and retries an inconsistent pair once.
Input stays paused until the current view confirms the same active target.

## Tmux Activity

For `GET /api/tmux/activity/delta`, `overflow` also signals a pruned prefix,
a missing revision or a reset cursor. Refresh live state in these cases.

| Method | Path                       | Purpose                          |
| ------ | -------------------------- | -------------------------------- |
| `GET`  | `/api/tmux/activity/delta` | Delta patches by global revision |
| `GET`  | `/api/tmux/frequent-dirs`  | Frequently used directories      |

`/api/tmux/activity/delta` query params:

- `since` (int64 >= 0)
- `limit` (1..1000)

`/api/tmux/frequent-dirs` query params:

- `limit` (1..20, default 5)

## Presence

| Method | Path                 | Purpose                                  |
| ------ | -------------------- | ---------------------------------------- |
| `PUT`  | `/api/tmux/presence` | Upsert terminal presence (HTTP fallback) |

Payload:

```json
{
  "terminalId": "...",
  "session": "dev",
  "windowIndex": 1,
  "paneId": "%4",
  "visible": true,
  "focused": true
}
```

## Now

| Method | Path                                  | Purpose                                       |
| ------ | ------------------------------------- | --------------------------------------------- |
| `GET`  | `/api/now`                            | Compose the current operational read model    |
| `POST` | `/api/now/services/{service}/runbook` | Start the associated recovery procedure (202) |

`GET /api/now` fans out concurrently to Tmux, Services, Metrics, and Runbooks.
It returns `200` with every usable result when one source fails; only a missing
structural dependency returns `503 NOW_UNAVAILABLE`.

```json
{
  "now": {
    "generatedAt": "2026-07-27T12:00:00Z",
    "confidence": {
      "state": "current",
      "sources": {
        "tmux": {
          "status": "current",
          "observedAt": "2026-07-27T12:00:00Z"
        },
        "services": {
          "status": "current",
          "observedAt": "2026-07-27T12:00:00Z"
        },
        "metrics": {
          "status": "current",
          "observedAt": "2026-07-27T12:00:00Z"
        },
        "runbooks": {
          "status": "current",
          "observedAt": "2026-07-27T12:00:00Z"
        }
      }
    },
    "posture": {
      "state": "healthy",
      "services": {
        "tracked": 1,
        "running": 1,
        "failed": 0,
        "inactive": 0,
        "unknown": 0
      },
      "metrics": {
        "state": "normal",
        "severity": "ok",
        "warningCount": 0,
        "criticalCount": 0,
        "observedAt": "2026-07-27T12:00:00Z",
        "signals": []
      }
    },
    "attention": {
      "total": 0,
      "visible": [],
      "overflow": {
        "approvals": 0,
        "services": 0,
        "metrics": 0
      }
    },
    "inProgress": {
      "runs": [],
      "sessions": []
    }
  }
}
```

Source status is `current`, `stale`, `unavailable`, or `not_configured`.
Every source includes the owner's evidence timestamp in `observedAt`.
`confidence` is `degraded` whenever any source is not current. `posture` is
`unknown` when Services or Metrics is not current; otherwise it is `at_risk`
for a failed tracked service or metric pressure and `healthy` when neither
condition exists.

Attention items are discriminated by `type`: `runbook_approval`,
`service_failed`, or `metrics_pressure`. Terminal Runbook failures never enter
the current attention queue. The response keeps at most five visible items,
reserves a first-pass slot for each non-empty category, and reports exact hidden
counts in `overflow`. Failed services fill remaining slots by canonical name,
then approvals from oldest to newest; Metrics contributes at most one item.

In-progress runs include only `queued` and `running` executions. Pending
approvals appear only in attention. In-progress Tmux data contains at most
three live sessions with unread windows or panes, ordered by latest activity,
user, and name. Pin is returned only as metadata. Pane output, preview, and
command text are never included.

The procedure action accepts the same optional parameter shape as the Runbooks
execution endpoint:

```json
{
  "parameters": {
    "MODE": "safe"
  }
}
```

The backend reloads the service and requires its current state to remain
`failed`, resolves its unique enabled `targetService` association, validates
parameters, and creates the job with `source: "now"` and the target copied from
the Runbook definition. A recovered service returns
`409 NOW_SERVICE_NOT_FAILED`; missing, disabled, or conflicting associations
return `NOW_RUNBOOK_NOT_FOUND`, `NOW_RUNBOOK_DISABLED`, or
`NOW_RUNBOOK_CONFLICT`. This endpoint never starts, stops, or restarts the
service directly.

The cross-module contract is directional: Now links to typed owner URLs,
Services returns procedure/latest-run context, Runbook jobs persist immutable
execution evidence, and the receipt probes current target state separately.
No endpoint creates an Incident, timeline, or duplicate recovery record.

## Operations: Control Plane

### Overview and Metrics

| Method | Path                | Purpose                            |
| ------ | ------------------- | ---------------------------------- |
| `GET`  | `/api/ops/overview` | Host + Sentinel + services summary |
| `GET`  | `/api/ops/metrics`  | Host and Sentinel runtime metrics  |

`GET /api/ops/metrics` returns the raw sample and the canonical temporal
posture maintained by the shared Metrics evaluator:

```json
{
  "metrics": {
    "cpuPercent": 85,
    "memPercent": 65.2,
    "sensors": {
      "temperatures": [
        {
          "id": "hwmon0:temp1",
          "label": "Package id 0",
          "source": "coretemp",
          "celsius": 67.5,
          "maxCelsius": 80,
          "criticalCelsius": 95,
          "alarm": false
        }
      ],
      "fans": [],
      "power": []
    },
    "collectedAt": "2026-07-27T12:00:10Z"
  },
  "posture": {
    "state": "pressure",
    "severity": "warning",
    "warningCount": 1,
    "criticalCount": 0,
    "signals": [
      {
        "name": "cpu",
        "severity": "warning",
        "value": 85,
        "since": "2026-07-27T12:00:00Z"
      }
    ],
    "observedAt": "2026-07-27T12:00:10Z"
  }
}
```

Posture state is `normal`, `pressure`, or `unavailable`; severity is `ok`,
`warning`, `critical`, or `unknown`. `signals` contains only warning/critical
entries, each with its canonical `name`, `severity`, sampled `value`, and
threshold-crossing `since`. Hardware sensor signals also include the optional
`subject` that identified the device reading. `observedAt` records when the
shared evaluator last classified the posture. Arrays are always present,
including `signals: []` and empty sensor categories for normal, unavailable, or
unsupported states.

Capacity signals (`rootDisk`, `inodes`) and PSI averages enter immediately.
CPU, memory, and swap require ten continuous seconds above a threshold, as does
their warning-to-critical escalation. Exit thresholds use the hysteresis
documented in [Metrics](../features/metrics.md).

Sensor categories are best effort. Linux reads temperature and fan values from
`hwmon`, falls back to thermal zones when needed, reads instantaneous power from
`hwmon`, and derives watts from consecutive `powercap` energy samples. Missing
sensor files never invalidate the rest of the metrics response. Only
hardware-provided limits or alarms participate in posture.

### Services

| Method   | Path                                 | Purpose                                   |
| -------- | ------------------------------------ | ----------------------------------------- |
| `GET`    | `/api/ops/services`                  | Tracked service list and runtime status   |
| `GET`    | `/api/ops/services/browse`           | Browse all host units with tracked status |
| `POST`   | `/api/ops/services`                  | Register custom service                   |
| `DELETE` | `/api/ops/services/{service}`        | Unregister custom service                 |
| `POST`   | `/api/ops/services/{service}/action` | Execute a service action and verify it    |
| `GET`    | `/api/ops/services/{service}/status` | Detailed manager status for one service   |
| `GET`    | `/api/ops/services/{service}/logs`   | Service logs                              |
| `POST`   | `/api/ops/services/unit/action`      | Act on unit directly by name              |
| `GET`    | `/api/ops/services/unit/status`      | Inspect unit directly                     |
| `GET`    | `/api/ops/services/unit/logs`        | Unit logs directly                        |

Tracked service and Browse entries expose `trackingMode` as `builtin` or
`custom`. Built-ins are resolved from canonical systemd units or launchd labels
at request time and are not persisted in `ops_custom_services`. Registering a
reserved built-in name/unit or deleting a built-in identity returns
`409 OPS_SERVICE_BUILTIN`.

Service action payload:

```json
{ "action": "restart" }
```

Actions accept `start`, `stop`, `restart`, `enable`, or `disable`. An accepted
command returns HTTP `200` with bounded post-condition evidence:

```json
{
  "verification": {
    "state": "confirmed",
    "field": "activeState",
    "expected": "active",
    "observed": "active",
    "observedAt": "2026-07-27T15:30:01Z",
    "attempts": 2
  }
}
```

`state` is `confirmed`, `mismatch`, or `unavailable`. `mismatch` and
`unavailable` still return HTTP `200` because the manager accepted the command;
only `confirmed` proves its post-condition. Start/restart expect
`activeState=active`, stop expects `activeState=inactive`, enable expects
`enabledState=enabled`, and disable expects `enabledState=disabled`.

Custom service registration payload:

```json
{
  "name": "myapp",
  "displayName": "My App",
  "manager": "systemd",
  "unit": "myapp.service",
  "scope": "user"
}
```

Unit action payload:

```json
{
  "unit": "myapp.service",
  "scope": "user",
  "manager": "systemd",
  "action": "restart"
}
```

Status responses expose `status.observedAt` and a structured
`status.condition` with manager-supported values among `activeState`,
`subState`, `result`, `exitCode`, `exitStatus`, and `transitionedAt`. Tracked
status also returns `context.runbook` and `context.latestRun`; absent values are
JSON `null`.

Unit query params (status and logs): `unit`, `scope`, `manager`, `lines`.
Tracked and unit log endpoints also accept optional `since=<RFC3339>`. Invalid
timestamps return `400 INVALID_REQUEST`.

Frontend owner handoffs use validated search contracts:

- `/services?service=<name>&panel=status`
- `/services?service=<name>&panel=logs&since=<RFC3339>`; `since` is valid only
  for the logs panel
- `/metrics?signal=<name>&focusAt=<RFC3339>`; `signal` is one of `cpu`,
  `memory`, `rootDisk`, `inodes`, `swap`, `cpuPressure`, `memoryPressure`, or
  `ioPressure`, `temperature`, `fan`, or `power`, and `focusAt` is optional

`focusAt` is handoff context from Now, not an API promise of persisted metric
history. Invalid temporal values are omitted while valid owner identity is
retained.

### Runbooks

| Method   | Path                              | Purpose                               |
| -------- | --------------------------------- | ------------------------------------- |
| `GET`    | `/api/ops/runbooks`               | List runbooks and recent jobs         |
| `POST`   | `/api/ops/runbooks`               | Create custom runbook                 |
| `PUT`    | `/api/ops/runbooks/{runbook}`     | Update runbook                        |
| `DELETE` | `/api/ops/runbooks/{runbook}`     | Delete runbook                        |
| `POST`   | `/api/ops/runbooks/{runbook}/run` | Execute runbook asynchronously (202)  |
| `GET`    | `/api/ops/jobs/{job}`             | Query one runbook job                 |
| `DELETE` | `/api/ops/jobs/{job}`             | Delete a runbook job                  |
| `POST`   | `/api/ops/runs/{runId}/approve`   | Approve a waiting approval step (202) |
| `POST`   | `/api/ops/runs/{runId}/reject`    | Reject a waiting approval step        |

Runbook create/update payload:

```json
{
  "name": "Health Check",
  "description": "Verify service health",
  "enabled": true,
  "webhookURL": "https://hooks.example.com/sentinel",
  "targetService": "myapp",
  "steps": [
    { "type": "run", "title": "Check status", "command": "systemctl --user is-active myapp" },
    {
      "type": "run",
      "title": "Verify response",
      "command": "curl -sf http://localhost:8080/readyz"
    },
    {
      "type": "script",
      "title": "Rotate logs",
      "script": "#!/bin/bash\ncd /var/log && gzip *.log"
    },
    { "type": "approval", "title": "Review", "description": "Inspect output above." }
  ]
}
```

Step types:

- `run` — execute a single shell command (`command` field).
- `script` — execute a multi-line script (`script` field).
- `approval` — pause and wait for manual approval (`description` field).

Per-step options (all optional):

| Field             | Type | Description                          |
| ----------------- | ---- | ------------------------------------ |
| `continueOnError` | bool | Continue to the next step on failure |
| `timeout`         | int  | Step timeout in seconds              |
| `retries`         | int  | Number of retry attempts             |
| `retryDelay`      | int  | Delay between retries in seconds     |

The optional `webhookURL` field configures a webhook endpoint that receives a POST with run results on completion. Must be `http` or `https`. See [Runbooks — Webhooks](/features/runbooks.md#webhooks) for payload details.

`targetService` is optional, must be present in the tracked Services catalog,
and is unique across Runbooks. Conflicts return
`409 OPS_RUNBOOK_TARGET_CONFLICT`. Deleting an associated custom service returns
`409 OPS_SERVICE_IN_USE`.

New job objects include `source` (`runbooks`, `scheduler`, or `now`). Jobs
derived from an associated definition also include `targetKind: "service"` and
`targetName`. These fields are omitted from historical jobs where their stored
values are empty. New jobs include a versioned `definition` receipt containing
the exact runbook metadata, steps, parameter definitions, webhook, and target
used by the execution. `parametersUsed` values are persisted in clear text and
visible to operators; they must not contain secrets.

`GET /api/ops/jobs/{job}` returns that persisted job directly, including the
immutable `definition`, stored `parametersUsed`, correlated `stepResults`,
origin, target, and timestamps. It does not require the current runbook
definition to exist. The frontend uses `/runbooks?job=<id>` as the canonical
execution URL and fetches the target's current service state separately while
the receipt is expanded.

A service target can have only one queued, running, or waiting-for-approval
execution. Competing starts return typed `409 RUNBOOK_TARGET_BUSY`; callers
should retain the current context so the operator can review the existing
execution. Sentinel installs no default runbooks; procedures must be authored
explicitly for the host.

### Schedules

| Method   | Path                                    | Purpose                      |
| -------- | --------------------------------------- | ---------------------------- |
| `GET`    | `/api/ops/schedules`                    | List schedules               |
| `POST`   | `/api/ops/schedules`                    | Create schedule              |
| `PUT`    | `/api/ops/schedules/{schedule}`         | Update schedule              |
| `DELETE` | `/api/ops/schedules/{schedule}`         | Delete schedule              |
| `POST`   | `/api/ops/schedules/{schedule}/trigger` | Trigger schedule immediately |

### Settings

| Method  | Path                        | Purpose                                         |
| ------- | --------------------------- | ----------------------------------------------- |
| `GET`   | `/api/ops/settings`         | Read typed Settings state and current ETag      |
| `PATCH` | `/api/ops/settings`         | Persist a typed patch against a current ETag    |
| `POST`  | `/api/ops/settings/restart` | Restart the exact managed deployment explicitly |

Settings uses one typed read/write boundary. It never returns config-file
contents or secret values.

`GET /api/ops/settings` returns a `revision` in the body and the same SHA-256
revision as a quoted `ETag` header. Its current typed groups are:

- `metadata`: Sentinel version;
- `deployment`: exact config path, `user`/`system`/`standalone` scope, and
  service or standalone runtime mode;
- `restart`: pending keys, managed-restart availability, adjacent backup path,
  and the recovery command or supervisor instruction;
- `experience`: timezone and locale;
- `operations`: Watchtower, Runbook concurrency, and log level;
- `integrations.mcp`: desired endpoint state, runtime token capability, and
  write-only shared-token metadata;
- `integrations.healthReport`: cron, write-only webhook metadata, and the next
  server-calculated activation;
- `accounts`: process identity, read-only OS inventory, target allowlist, root
  gate, switch method, and executable capability;
- `access`: listener, write-only auth-token metadata, origins, trusted proxies,
  cookie policy, reconnect/recovery metadata;
- `diagnostics`: config existence, environment-owned keys, read-only keys, and
  deployment detection result.

Every editable field includes its persisted value when explicitly defined,
effective and default values, source (`default`, `file`, or `environment`),
editability, apply mode (`live`, `partial`, or `restart`), restart state, and
typed validation options. Environment-owned fields are read-only. Token and
webhook values are never included; their DTOs expose only safe metadata.

`PATCH` accepts only the capabilities currently exposed:

```json
{
  "experience": {
    "timezone": "America/Sao_Paulo",
    "locale": "pt-BR"
  },
  "integrations": {
    "mcp": {
      "enabled": true
    },
    "healthReport": {
      "schedule": "0 9 * * 1-5",
      "webhookUrl": {
        "action": "replace",
        "value": "https://hooks.example.test/sentinel"
      }
    }
  },
  "access": {
    "reconnectOrigin": "https://sentinel.example.test:4040",
    "host": "0.0.0.0",
    "port": 4040,
    "token": {
      "action": "replace",
      "value": "<new shared token>"
    },
    "allowedOrigins": ["https://sentinel.example.test"],
    "trustedProxies": ["127.0.0.1"],
    "cookieSecure": "auto",
    "allowInsecureCookie": false
  }
}
```

Secret actions are `keep`, `replace`, and `clear`. `keep` and `clear` contain
no value; `replace` requires one. Responses, conflicts, validation errors, and
subsequent GETs never echo the submitted value. MCP enable is applied live only
when the process started with a token; otherwise the desired state is persisted
as restart pending. Health-report fields are restart-based, and cron parsing is
owned by the backend. `server.token` can be mutated only through `access`, so
every rotation passes through reconnect and candidate validation.

Every patch containing `access` must include `reconnectOrigin`, even when the
listener itself is unchanged. Sentinel validates it against the complete
effective candidate. A host or port change also runs a bind preflight before
the config file is replaced. Access fields remain restart-based; the PATCH does
not restart the daemon, redirect the response, or roll back automatically.

Send the exact ETag from the latest GET:

```http
PATCH /api/ops/settings
If-Match: "<current-revision>"
Content-Type: application/json
```

A missing precondition returns `428 REVISION_REQUIRED`. A stale ETag returns
`412 CONFIG_CONFLICT` without applying any part of the patch. Configuration
validation returns `422 CONFIG_INVALID`; an environment-owned field returns
`409 ENVIRONMENT_OWNED`; concurrent file ownership returns
`423 CONFIG_LOCKED`. Successful PATCH responses contain the complete new typed
state and its new ETag.

`POST /api/ops/settings/restart` requires the same current ETag in `If-Match`.
It returns `202 Accepted` only when restart-based changes are pending and the
loaded config path exactly matches a user or system service visible to the
process. The response is completed before Sentinel asks that supervisor to
restart the service. A stale revision returns `412 CONFIG_CONFLICT`; no pending
changes returns `409 RESTART_NOT_REQUIRED`; standalone or inaccessible
deployments return `409 RESTART_UNAVAILABLE`; and a duplicate accepted request
returns `409 RESTART_ALREADY_SCHEDULED`.

## Operations: Storage

| Method | Path                     | Purpose                   |
| ------ | ------------------------ | ------------------------- |
| `GET`  | `/api/ops/storage/stats` | Storage usage by resource |
| `POST` | `/api/ops/storage/flush` | Flush resource data       |

Stats report `totalRows`, `flushableRows`, `protectedRows`, and
`approxBytes` for each resource.

Flush payload:

```json
{ "resource": "ops-jobs" }
```

Allowed resources:

- `activity-journal`
- `ops-jobs`
- `all`

`activity-journal` rows are all eligible. For `ops-jobs`, only `succeeded` and
`failed` rows are eligible; `queued`, `running`, and `waiting_approval` rows
are protected. Flush results include both `removedRows` and `protectedRows`.
An `all` request uses one SQLite transaction, so any resource failure rolls
back the complete operation.

## Common Error Codes

- `INVALID_REQUEST`
- `UNAUTHORIZED`
- `ORIGIN_DENIED`
- `STORE_ERROR`
- `OPS_RUNBOOK_TARGET_NOT_FOUND`
- `OPS_RUNBOOK_TARGET_CONFLICT`
- `RUNBOOK_TARGET_BUSY` — 409 — Service target already has an active execution
- `OPS_SERVICE_IN_USE`
- `UNAVAILABLE`
- `TMUX_*` (`TMUX_NOT_FOUND`, `SESSION_NOT_FOUND`, etc.)
- `OPS_RUNBOOK_NOT_FOUND`, `OPS_JOB_NOT_FOUND`
- `SCHEDULE_NOT_FOUND`
- `USER_NOT_ALLOWED` — 403 — Target user not in allowlist or system users
- `TMUX_LAUNCHER_NOT_FOUND` — 404 — Referenced launcher does not exist
- `TMUX_LAUNCHER_EXISTS` — 409 — Launcher with this name already exists
- `INVALID_STATE` — 409 — Operation not valid in the current state (e.g., runbook step approve/reject)
