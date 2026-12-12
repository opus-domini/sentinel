# Security Model

Sentinel is local-first and assumes one trusted operator boundary around one
host. Remote access is supported only when the shared credential, origin policy,
transport, and network exposure are configured together.

## Trust Boundary

- `server.token` is one shared operator secret. It authenticates access; it
  does not identify an individual.
- Sentinel has no application users, per-user sessions, roles, RBAC, tenants,
  resource scopes, or attributable approval principals.
- [OS Account Targeting](/extensions/os-account-targeting.md) chooses the host
  account used by a Tmux process. An OS account is not a Sentinel identity.
- MCP uses the same shared secret and trust boundary. It does not create an
  agent identity or grant per-agent scopes.

Treat every client that knows the token as a trusted operator with access to
the enabled Sentinel surfaces.

Configuration secrets are never safe diagnostic data. CLI output redacts the
shared token and webhook URLs, and delivery logs report only whether a webhook
is configured and whether delivery succeeded. Sentinel does not log the full
webhook URL because its path or query may contain a credential.

The Settings HTTP contract follows the same rule. `GET /api/ops/settings`
returns only non-secret values and `configured` booleans; it never returns raw
TOML, `server.token`, or a webhook URL. PATCH can mutate secrets only through
explicit `keep`, `replace`, and `clear` actions. `replace` is submitted once and
removed from the form immediately; `keep` and `clear` carry no value. No secret
is copied into the Settings response, query cache, toast, connection snippet,
or browser storage.

Every PATCH requires the ETag from the latest GET so a stale browser tab cannot
silently overwrite a concurrent CLI or browser change. A conflict refetches
safe metadata and discards any submitted replacement value instead of trying
to replay it.

Environment-owned secrets are reported as configured and read-only. A forged
PATCH is rejected by the canonical config service before any file write.

Access-boundary PATCHes add an anti-lockout contract. The browser must send the
exact origin it will use after restart, derived from its current scheme and the
candidate listener. Sentinel validates that origin against the complete
candidate and bind-checks a changed endpoint before writing. The old
credential authorizes the response; the new credential is never echoed or
retained for an automatic retry.

## Request Surfaces

When `server.token` is configured, the request boundaries are:

| Surface | Origin policy | Credential |
| --- | --- | --- |
| SPA shell and `/manifest.webmanifest` | Required | None; these remain loadable so the browser can present the auth gate |
| `GET /livez` and `GET /readyz` | Required | None. [Probes](/reference/http-api.md#http-probes) return only an HTTP status. |
| `PUT`/`DELETE /api/auth/token` | Required | Submitted token for login; no existing cookie required |
| Other `/api/*` routes | Required | `sentinel_auth` cookie |
| `/ws/tmux`, `/ws/events`, `/ws/logs` | Required | `sentinel_auth` cookie |
| `/mcp` | Required | `Authorization: Bearer <server.token>` |

When no token is configured, API and WebSocket credential checks are
effectively open inside the configured origin/network boundary. MCP cannot be
enabled without a token.

## Browser Authentication

The browser presents a dedicated authentication gate before the application.
Enter the shared token there; Settings is not available until authentication
succeeds.

```http
PUT /api/auth/token
Content-Type: application/json

{ "token": "<shared-token>" }
```

On success, Sentinel sets the `sentinel_auth` HttpOnly cookie. The browser sends
that cookie automatically to protected HTTP and WebSocket routes. Clearing the
credential uses `DELETE /api/auth/token`.

WebSocket connections use subprotocol `sentinel.v1`; tokens never belong in WS
query parameters.

## MCP Authentication

Every `/mcp` request must send:

```http
Authorization: Bearer <server.token>
```

The browser cookie is intentionally not accepted for MCP. The endpoint returns
`404` while `[mcp].enabled` is false, and configuration validation refuses MCP
when `server.token` is empty.

There is no separate MCP token, agent principal, role, or scope. MCP also has no
tool for approving or rejecting a Runbook approval step; that decision remains
in the authenticated Sentinel UI. See [MCP Control](/extensions/mcp.md).

The opaque lease returned for an ephemeral MCP-created Tmux session is a
resource-lifecycle handle, not an authentication secret or agent ownership
claim. It is valid only for the exact persisted Tmux runtime ID and confirmed
session name. The shared token remains the authorization boundary, so trusted
clients must protect lease values as operational handles and must not treat
them as per-agent isolation. Persistent, human-created, and preexisting
sessions have no lifecycle lease and cannot be adopted by the restricted MCP
keep/close tools.

Replacing the shared token does not change the credential held by the running
process. The new value and MCP enablement remain restart pending until Sentinel
restarts. Clearing the token requires a candidate configuration in which MCP is
disabled and all remote-exposure rules remain valid.

After a token rotation and restart, the previous HttpOnly cookie fails normal
authentication and the SPA returns to the authentication gate. Sentinel does
not cache, recover, or reuse the submitted replacement token. The operator must
enter it again.

Health-report webhook failures expose only a delivery category or HTTP status.
The URL, path, query, userinfo, and fragments are never included in returned
errors or logs.

## Origin Validation

`allowed_origins` can be configured explicitly. If omitted on a loopback bind,
Sentinel checks for the same host and scheme. A non-loopback bind requires at
least one explicit allowed origin at startup.

Recommendations:

- Set explicit origins when using a reverse proxy.
- Keep a token required for every non-local binding.
- Do not confuse an allowed origin with authentication; both checks matter.

## Trusted Proxies

Sentinel trusts `X-Forwarded-Proto` only from IPv4 or IPv6 loopback proxies by
default. Add IPs or CIDRs to `trusted_proxies` when the direct proxy peer is not
local:

```toml
[server]
trusted_proxies = ["10.0.0.0/8"]
```

Requests from untrusted remotes cannot force HTTPS origin or cookie decisions
with forwarded headers.

## OS Account Targeting

The `[multi_user]` config section controls process targeting, despite its
historical internal name:

1. When `allowed_users` is non-empty, a target must be in that allowlist.
2. Otherwise, a target must be in the eligible OS-account inventory loaded at
   startup.
3. `root` remains blocked unless `allow_root_target = true`.
4. An unavailable OS-account inventory blocks non-default account targeting
   with `ErrNoSystemUsers`.

These checks do not create a login, role, tenant, or per-user audit identity in
Sentinel.

`/settings/accounts` exposes that same boundary as configuration, not account
administration. Detected accounts and the Sentinel process identity are
read-only. The allowlist accepts only unique names from the startup inventory,
root requires a separate confirmation and gate, and the switch method is
closed to `sudo` or `systemd-run`. A save only writes the desired config and
marks a restart pending; it never creates an account, grants sudo policy, or
starts/stops a tmux session.

Executable availability shown in Settings is advisory. Operators must configure
and audit passwordless sudo policy outside Sentinel. An environment-owned
allowlist, root gate, or switch method remains read-only in the browser and
cannot be shadowed by a forged Settings PATCH.

## Remote Exposure Baseline

For `server.host = "0.0.0.0"`:

- Set `token`.
- Set `allowed_origins`.
- Prefer a private overlay network, VPN, or authenticated tunnel.
- Terminate TLS at a trusted reverse proxy when HTTPS is needed.
- Avoid direct public exposure without additional network controls.

Sentinel refuses a non-loopback startup when either the token or allowed origins
are missing.

The same remote-exposure and cookie rules run during daemon startup, CLI
validation, and managed configuration saves. A configuration that would expose
Sentinel without the required token and origins is rejected before it is
persisted. Environment-owned security fields must be changed in the process
environment; file-based updates cannot shadow them.

The Access UI additionally rejects an HTTP reconnect target with
`cookie_secure = "always"` because a browser cannot return that Secure cookie
over HTTP. A remote `cookie_secure = "never"` candidate still requires the
explicit `allow_insecure_cookie` exception.

Sentinel never restarts merely because Access was saved and never auto-rolls
back. For an exact managed deployment, the pending notice can perform an
explicitly confirmed restart and reconnect the SPA. The UI still exposes the
adjacent config backup and exact restore, effective-validation, and restart
commands. Keep them available in a separate shell before restarting a listener
or token change.

## Security-Related Error Codes

- `401 UNAUTHORIZED` — missing or invalid shared credential
- `403 ORIGIN_DENIED` — browser origin is not allowed
- `403 UNTRUSTED_PROXY` — forwarded HTTPS came from an untrusted direct peer
- `403 USER_NOT_ALLOWED` — requested OS account failed target validation

Authorization and origin failures are returned before protected handlers run.
