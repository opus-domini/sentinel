# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is Sentinel

Sentinel is a host operations platform delivered as a single Go binary with an embedded React SPA. It provides a browser-based interface for managing tmux sessions, monitoring systemd/launchd services and metrics, running operational runbooks, and recovering from failures.

## Build & Development Commands

```bash
make build          # Build web SPA + Go binary -> bin/sentinel
make dev            # Run Go server + Vite dev server concurrently (hot reload)
make ci             # Full CI: fmt + lint + lint-web + test + test-web + build

make test           # Go tests (go test -race -shuffle=on ./...)
make test-short     # Fast Go tests (-short -race -shuffle=on ./...)
make test-web       # Web SPA tests (vitest)
make test-coverage  # Go tests with race detection + coverage (.work/tmp/coverage.out locally)
make coverage-html  # HTML coverage report under .work/tmp/coverage.html
make fuzz           # Run Go Fuzz* targets (FUZZ_TIME=15s)
make docs-serve     # Serve Docsify docs on 127.0.0.1:3000 [blocking]
make docs-check     # Validate docs links + TestDocsSidebar contract

make fmt            # Format Go (golangci-lint fmt)
make fix            # Auto-format Go and tidy go.mod/go.sum
make lint           # Lint Go (golangci-lint run)
make lint-web       # Lint web SPA (oxlint + oxfmt)
make typecheck-web  # Typecheck web SPA (tsc)
```

### Install scope (user vs system)

Sentinel is the only ecosystem service that can run as a **system** service, so its
Makefile has no `require-user` guard (the other CLIs/services keep one). `make install`
follows the invoking user: run as your user for a **user** service (binary in
`~/.local/bin`, unit under `~/.config/systemd/user`); run as **root** (`sudo make
install`) for a **system** service (binary in `/usr/local/bin`, unit at
`/etc/systemd/system`). `PREFIX` defaults to `/usr/local` under root and `$HOME/.local`
otherwise; the binary's `service install` picks the unit scope from the effective uid.

Run a single Go test (with non-empty match guard):
```bash
./scripts/go-test-nonempty.sh TestSessionName -run '^TestSessionName$' ./internal/validate
```

Run benchmarks:
```bash
go test -run=^$ -bench=. -benchmem ./internal/watchtower/...
```

Web format + lint fix:
```bash
npm --prefix web run check    # oxfmt --write + oxlint --fix
```

## Architecture

**Go backend** (`cmd/sentinel/main.go` -> `internal/` packages): `cmd/sentinel/main.go` is a thin entrypoint that calls `cli.Run()`; flow is `main()` -> `cli.Run()` -> `server.Serve()` -> `run()`. The `Serve()`/`run()` split (in `internal/server`) avoids the `exitAfterDefer` lint issue (`run()` returns an exit code and `os.Exit` lives only in `main()`).

**React web SPA** (`web/`): TanStack Router SPA (file-based routes), built with Vite. The build emits into `internal/ui/dist/`, which is embedded into the Go binary via `//go:embed all:dist` in `internal/ui/embed.go`. Only `internal/ui/dist/.gitkeep` is committed; the compiled assets are produced by the web build in the Makefile, CI and GoReleaser before each Go build.

**WebSocket routes**: `/ws/tmux` (PTY attach), `/ws/events` (pub/sub event stream), `/ws/logs` (service log streaming). Shared PTY logic in `attachPTY()` helper in `internal/ui/ui.go`.

**Data layer**: SQLite via `modernc.org/sqlite` (pure Go, no CGO), WAL mode, single connection (`SetMaxOpenConns(1)`). DB at `~/.sentinel/sentinel.db`.

### Key packages

| Package | Role |
|---------|------|
| `internal/cli` | Command parsing, help, shell completion, formatted terminal output |
| `internal/server` | HTTP server bootstrap, background tickers, pinned-session restore |
| `internal/api` | REST handlers (tmux, services, metrics, runbooks, scheduler, settings) |
| `internal/config` | TOML config + env var overrides (`SENTINEL_*`) |
| `internal/events` | In-process pub/sub Hub for WebSocket broadcasting |
| `internal/ui` | SPA serving, WebSocket routes, PTY attach logic |
| `internal/mcpserver` | Streamable HTTP MCP server for tmux, runbooks, and sensors |
| `internal/ws` | Zero-dependency WebSocket (RFC 6455); opcodes: `ws.OpText`, `ws.OpBinary` |
| `internal/tmux` | tmux CLI wrapper + `SessionRegistry`; typed `Error` with `ErrorKind`; use `tmux.IsKind(err, kind)` |
| `internal/store` | SQLite persistence layer |
| `internal/validate` | Shared validators (`SessionName`, `IconKey`, `CronExpression`, `Timezone`, `WebhookURL`) |
| `internal/watchtower` | Background pane activity monitor, unread journal, presence/seen/managed-window ops |
| `internal/security` | Cookie/Bearer token auth, trusted proxy TLS detection, CORS origin check |
| `internal/services` | systemd/launchd service management and metrics |

### Frontend stack

- React 19, TanStack Router (NOT TanStack Start — no SSR), TanStack Query
- Vite with `@tanstack/router-plugin`, `@tailwindcss/vite`, `vite-tsconfig-paths`
- xterm.js for terminal rendering, Tailwind CSS v4, shadcn/Radix UI components
- Path alias: `@/*` → `src/*`
- Contexts (in `__root.tsx`): MetaContext → ConnectionHealthContext → OpsEventsContext → ToastContext → LayoutContext → TooltipProvider
- Enforced layer hierarchy (`web/.oxlintrc.json`): `routes`/`components` -> `hooks` -> `contexts` -> `api` -> `lib` -> `types` (no `fetch()` outside `src/api/**`; no React/lucide-react inside `src/lib/**`)

## Code Conventions

**Go patterns:**
- Dependencies expressed as local interfaces in consuming packages, mocked via function fields in tests
- Errors wrapped with `fmt.Errorf("context: %w", err)`
- All tests use `t.Parallel()`, table-driven with `t.Run`, sub-tests also parallel
- Structured logging via `log/slog` with key-value pairs
- Nil receiver guards on methods (e.g., `if h == nil { return }`)
- Context timeouts on all blocking operations
- Inline `//nolint` with explanation when suppressing linters

**Frontend patterns:**
- oxlint import rules: type imports must precede regular imports from the same module
- When hooks need each other's outputs, co-locate state in the route component to avoid circular dependencies
- Header refresh buttons are icon-only (`variant="outline" size="icon"`) wrapped in `<TooltipHelper content="Refresh">`
- Tmux header actions are icon-only ghost buttons with tooltips
- Tmux-scoped dialogs use a standardized size: `min-h-[24rem] max-h-[88vh] sm:min-h-[38rem] sm:max-w-6xl`

## Commit Convention

Conventional Commits (used by release-please for automated releases):
- `feat:` / `fix:` / `feat!:` / `test:` / `chore:` / `ci:` / `docs:`
