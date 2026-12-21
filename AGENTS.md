# Repository Guidelines

## Language & Conventions
- **Code, comments, identifiers, CLI flags/help, `Makefile`, `.golangci.yml`, and Conventional Commits:** `en`
- **Living documentation (`docs/`):** `en` (shown by `faber config show`)
- **Specs (`specs/`):** `en` (shown by `faber config show`)

## Project Structure & Module Organization
- `cmd/sentinel/`: thin CLI entrypoint (`main()` -> `cli.Run()` -> `server.Serve()` -> `run()`; `Serve()`/`run()` split avoids `exitAfterDefer`, leaving `os.Exit` exclusively in `main()`).
- `internal/`: core backend packages (`api`, `cli`, `config` [TOML + `SENTINEL_*`], `daemon`, `events` [in-process pub/sub Hub], `humanize`, `mcpserver` [Streamable HTTP MCP], `notify`, `report`, `runbook`, `scheduler`, `security` [cookie/bearer auth, proxy TLS, CORS], `server`, `services` [systemd/launchd], `store` [SQLite WAL, `SetMaxOpenConns(1)`, `~/.sentinel/sentinel.db`], `term`, `tmux` [typed `Error` + `tmux.IsKind`], `tmuxlifecycle`, `ui` [SPA + WebSocket `/ws/tmux`, `/ws/events`, `/ws/logs`, shared `attachPTY()`], `updater`, `userswitch`, `validate`, `watchtower`, `ws` [zero-dep RFC 6455: `ws.OpText`, `ws.OpBinary`]).
- `web/src/`: React 19 + TypeScript SPA (TanStack Router [no SSR], TanStack Query, Tailwind CSS v4, shadcn/Radix UI, xterm.js, `@/*` -> `src/*`; contexts in `__root.tsx`: Meta -> ConnectionHealth -> OpsEvents -> Toast -> Layout -> TooltipProvider); static assets and PWA files live in `web/public/`.
- `internal/ui/dist/`: Vite build output embedded via `//go:embed`; only `.gitkeep` is tracked.
- `docs/`: documentation site content and reference specs.
- `scripts/`: quality, docs, coverage, and isolation verification scripts.
- Tests live next to implementation files: Go uses `*_test.go` (every Go test package must include `host_isolation_test.go`), frontend uses `*.test.ts` / `*.test.tsx`.

## Architectural Boundaries (Enforced by CI)
- Backend domain and platform packages (`config`, `daemon`, `events`, `humanize`, `notify`, `runbook`, `scheduler`, `security`, `services`, `store`, `term`, `tmux`, `tmuxlifecycle`, `updater`, `userswitch`, `validate`, `watchtower`) must never import transport/wiring packages (`api`, `ui`, `mcpserver`, `server`, `cli`) — enforced by `depguard` in `.golangci.yml`.
- `internal/cli` must not import `unsafe` (use `github.com/mattn/go-isatty`).
- `modernc.org/sqlite` imports must remain isolated inside `internal/store/**` (enforced by `sqlite-adapter-boundary` in `.golangci.yml`).
- `internal/api` routes must register via `routes.go` helpers, decode JSON through `decodeJSON`/`decodeOptionalJSON`, classify errors with typed sentinels (`errors.Is`/`errors.As`), and emit JSON errors via `writeError` — enforced by `internal/api/architecture_test.go` and `api_contract_test.go`.
- Structured `slog` calls must use the canonical `"err"` key (never `"error"`).
- Web SPA enforces strict directional imports (`routes`/`components` -> `hooks` -> `contexts` -> `api` -> `lib` -> `types`), pure `src/lib/` (no React/lucide-react), zero cycles (`import/no-cycle`), and no raw `fetch()` outside `src/api/**` (enforced by `web/.oxlintrc.json`).

## Build, Test, and Development Commands
- `make dev`: run Go server and Vite dev server together.
- `make run`: build frontend, then run the backend locally.
- `make build`: build embedded web assets and produce `bin/sentinel`.
- `make test`, `make test-short`, `make fuzz`, and `make test-web`: run Go (`-race -shuffle=on`), fast Go `-short`, Go fuzz targets, and web Vitest suites.
- `make test-contract` and `make test-e2e`: run API contract tests and web end-to-end component flows.
- `make lint`, `make lint-web`, `make typecheck-web`, and `make fix`: run `golangci-lint`, `oxlint` + `oxfmt --check`, `tsc`, and Go format/tidy autofix.
- `make docs-serve` and `make docs-check`: serve Docsify docs on `127.0.0.1:3000` (`[blocking]`) and validate links plus the `TestDocsSidebar` contract.
- `make coverage-html`: write HTML coverage report to `.work/tmp/coverage.html` without opening a browser.
- `make ci-fast` / `make ci`: PR and full mainline validation gates.
- `make install`: follows invoking user (no `require-user` guard, since Sentinel supports both user and system service scope): non-root installs to `~/.local/bin` + `~/.config/systemd/user`; `sudo make install` installs to `/usr/local/bin` + `/etc/systemd/system` (`service install` picks scope from effective uid).
- Web-only equivalents: `npm --prefix web run dev|build|test|test:e2e|lint|typecheck|format|check`.

## Coding Style & Naming Conventions
- Go: idiomatic Go, lowercase packages, local consumer interfaces (mocked via function fields), `fmt.Errorf("...: %w", err)`, nil receiver guards, context timeouts on blocking ops, `//nolint` with explanation, formatted/linted via `golangci-lint` (`gofmt` + `goimports` + `depguard`).
- TypeScript/React: formatted with `oxfmt` (`singleQuote: true`, `semi: false`, `trailingComma: 'all'`) and linted with `oxlint --deny-warnings` (type imports precede regular imports from the same module; co-locate shared state in route components to avoid hook cycles).
- UI conventions: header refresh buttons are icon-only (`variant="outline" size="icon"`) wrapped in `<TooltipHelper content="Refresh">`; tmux header actions are icon-only ghost buttons with tooltips; tmux-scoped dialogs use `min-h-[24rem] max-h-[88vh] sm:min-h-[38rem] sm:max-w-6xl`.
- Keep names descriptive (`SessionListPanel.tsx`, `service_test.go`) and changes focused.

## Testing Guidelines
- Backend: Go `testing` package with deterministic, parallel (`t.Parallel()`) unit tests in `*_test.go`.
- Frontend: Vitest (`vitest run`) with colocated `*.test.ts`/`*.test.tsx` files.
- Use `make test-coverage` (`-race` + coverage gate) for non-trivial backend changes, and `scripts/go-test-nonempty.sh <TestName> -run '^<TestName>$' <pkg>` for focused Go test runs (preventing silent zero-test false positives).
- Add or update tests whenever behavior, API responses, or state transitions change.

## SDLC Workflow & Local Workspace (Faber Harness)

For feature work, confirm scope before planning and design before implementation. When resuming, recover the approved scope, design, revision, evidence and next authorized action. Reuse decisions that still apply. Locate the ADR catalog through the `<!-- adr -->` marker in `docs/_sidebar.md`. Run review builds in isolation if they could change tracked files.
- Sentinel uses the `faber` managed harness tracked in `.faber.json` (verify with `faber check`, preview managed changes with `faber update --dry-run` and apply them with `faber update`).
- **Canonical Faber skills (`.agents/skills/faber-*`):** `faber-requirements`, `faber-research`, `faber-plan`, `faber-execution`, `faber-review`, `faber-docs`, plus optional read-only `faber-preview` (a whole spec in a browser with `faber ui`, and disposable mockups in `.work/tmp/previews/` with mandatory Markdown Sync-Back) and `faber-challenge` (bounded adversarial consensus for pre-implementation One-Way Doors).
- **Versioned history vs living truth:** point-in-time requirements, research, plans, execution evidence and reviews live in `specs/{YYYY-MM}/{DD}-{slug}/` (text-only, no binary media or HTML previews); living documentation lives in `docs/`.
- **Unified local gitignored workspace (`.work/`):** `.work/tmp/` holds disposable logs, coverage, showcase captures, and previews (wiped by `make clean`); `.work/refs/` holds external read-only references (preserved by `make clean`); `.work/notes/` holds optional personal scratchpads (preserved by `make clean`, never written by skills or cited in `docs/`).

## Commit & Pull Request Guidelines
- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:`).
- For breaking changes, use `feat!:`/`fix!:` and include `BREAKING CHANGE:` in the body.
- PRs should include summary, why, validation steps (for example `make ci-fast`), and linked issues (`Closes #42`).
- Keep PR scope to one logical change and update docs when behavior or interfaces change.

## Security & Configuration Tips
- If exposing Sentinel beyond localhost, configure both `token` and `allowed_origins`.
- Do not commit secrets, local tokens, or host-specific runtime artifacts.
