GOCMD ?= go
NPM   ?= npm

# Keep in sync with mise.toml. Run the pinned tools even on older CI images.
GOLANGCI_LINT_VERSION := v2.15.0
GOVULNCHECK_VERSION  := v1.10.0
LINT = $(GOCMD) run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(GOLANGCI_LINT_VERSION)
VULN = $(GOCMD) run golang.org/x/vuln/cmd/govulncheck@$(GOVULNCHECK_VERSION)

APP      := sentinel
BIN_DIR  := bin
BIN      := $(BIN_DIR)/$(APP)
ENTRY    := ./cmd/sentinel
PKG_LIST := ./...
WEB      := web
DOCS_CHECK := ./scripts/docs-check.sh
DOCS_SHOWCASE_OUTPUT := $(if $(strip $(SENTINEL_DOCS_SHOWCASE_OUTPUT)),$(SENTINEL_DOCS_SHOWCASE_OUTPUT),.work/tmp/docs-showcase)
WEB_URL    := http://127.0.0.1:4040
DOCS_HOST  ?= 127.0.0.1
DOCS_PORT  ?= 3000

VERSION ?= dev
LDFLAGS ?= -s -w -X github.com/opus-domini/sentinel/pkg/sentinel.version=$(VERSION)
COVERAGE_PROFILE ?= .work/tmp/coverage.out
COVERAGE_PKGS    ?= $(shell $(GOCMD) list ./... | grep -v '/internal/testenv$$' | paste -sd, -)
COVERAGE_CHECK    = ./scripts/coverage-check.sh
COVERAGE_MIN     ?= 80
FUZZ_TIME        ?= 15s

.DEFAULT_GOAL := help

# --- Development -----------------------------------------------

.PHONY: run
run: check-go build-web ## Run the server with go run
	$(GOCMD) run $(ENTRY)

.PHONY: dev
dev: check-go web-install-dev ## Run Go server and Vite dev server concurrently [blocking]
	@$(GOCMD) run $(ENTRY) & GO_PID=$$!; \
	$(NPM) --prefix "$(WEB)" run dev & NPM_PID=$$!; \
	trap 'kill $$GO_PID $$NPM_PID 2>/dev/null; wait' INT TERM; \
	wait

.PHONY: dev-web
dev-web: web-install-dev ## Run the Vite dev server only [blocking]
	$(NPM) --prefix "$(WEB)" run dev

.PHONY: docs-serve
docs-serve: ## Serve Docsify documentation locally on loopback [blocking]
	@command -v python3 >/dev/null 2>&1 || { echo "error: python3 is required to serve docs locally"; exit 1; }
	@echo "Serving docs at http://$(DOCS_HOST):$(DOCS_PORT) (press Ctrl+C to stop)"
	python3 -m http.server --bind "$(DOCS_HOST)" -d docs "$(DOCS_PORT)"

# --- Build -----------------------------------------------------

.PHONY: all
all: build ## Build the web SPA and binary

.PHONY: build
build: build-server ## Build the web SPA and binary

.PHONY: build-server
build-server: check-go build-web ## Build the binary into $(BIN)
	@mkdir -p "$(BIN_DIR)"
	$(GOCMD) build -trimpath -ldflags="$(LDFLAGS)" -o "$(BIN)" $(ENTRY)

.PHONY: build-web
build-web: web-install ## Build embedded web SPA assets
	$(NPM) --prefix "$(WEB)" run build

.PHONY: web-install
web-install: check-npm ## Install web dependencies reproducibly
	$(NPM) ci --prefix "$(WEB)"

.PHONY: web-install-dev
web-install-dev: check-npm ## Install web dependencies for the local loop, skipping when present
	@test -d "$(WEB)/node_modules" || $(NPM) --prefix "$(WEB)" install

# --- Quality ---------------------------------------------------

.PHONY: test-isolation
test-isolation: ## Verify every test suite loads the host-isolation guard
	./scripts/test-isolation-check.sh

.PHONY: test
test: check-go test-isolation ## Run Go tests with race detection and shuffle
	$(GOCMD) test -race -shuffle=on $(PKG_LIST)

.PHONY: test-short
test-short: check-go test-isolation ## Run fast Go tests (-short) with race detection and shuffle
	$(GOCMD) test -short -race -shuffle=on $(PKG_LIST)

.PHONY: test-unit
test-unit: check-go web-install-dev test-isolation ## Run fast unit test layer (Go + web)
	$(GOCMD) test $(PKG_LIST)
	$(NPM) --prefix "$(WEB)" run test:unit

.PHONY: test-contract
test-contract: check-go test-isolation ## Run API contract tests
	$(GOCMD) test -tags=contract -run '^TestContract' $(PKG_LIST)

.PHONY: test-integration
test-integration: check-go test-isolation ## Run integration tests
	$(GOCMD) test -tags=integration -run '^TestIntegration' $(PKG_LIST)

.PHONY: test-coverage
test-coverage: check-go test-isolation build-web ## Run tests with race detection and the coverage gate
	@mkdir -p "$(dir $(COVERAGE_PROFILE))"
	$(GOCMD) test -race -shuffle=on -covermode=atomic -coverpkg=$(COVERAGE_PKGS) -coverprofile="$(COVERAGE_PROFILE)" $(PKG_LIST)
	COVERAGE_MIN=$(COVERAGE_MIN) $(COVERAGE_CHECK) "$(COVERAGE_PROFILE)"

.PHONY: coverage-html
coverage-html: test-coverage ## Generate HTML coverage report under .work/tmp/coverage.html
	@mkdir -p .work/tmp
	$(GOCMD) tool cover -html="$(COVERAGE_PROFILE)" -o ".work/tmp/coverage.html"
	@echo "Coverage report written to file://$(CURDIR)/.work/tmp/coverage.html"

.PHONY: test-cover
test-cover: test-coverage ## Alias for test-coverage

.PHONY: coverage-check
coverage-check: check-go ## Validate an existing coverage profile against COVERAGE_MIN
	COVERAGE_MIN=$(COVERAGE_MIN) $(COVERAGE_CHECK) "$(COVERAGE_PROFILE)"

.PHONY: test-web
test-web: web-install test-isolation ## Run web SPA tests
	$(NPM) --prefix "$(WEB)" test

.PHONY: test-e2e
test-e2e: web-install test-isolation ## Run web end-to-end component flows
	$(NPM) --prefix "$(WEB)" run test:e2e

.PHONY: fuzz
fuzz: check-go test-isolation ## Run Go Fuzz* targets (FUZZ_TIME=$(FUZZ_TIME) per target)
	@found=0; \
	for pkg in $$($(GOCMD) list $(PKG_LIST)); do \
	  for target in $$($(GOCMD) test -list '^Fuzz' "$$pkg" 2>/dev/null | grep '^Fuzz' || true); do \
	    found=1; \
	    echo "==> fuzz $$pkg :: $$target ($(FUZZ_TIME))"; \
	    $(GOCMD) test -run='^$$' -fuzz="^$${target}$$" -fuzztime="$(FUZZ_TIME)" "$$pkg" || exit 1; \
	  done; \
	done; \
	if [ "$$found" -eq 0 ]; then \
	  echo "No Fuzz* targets found."; \
	fi

.PHONY: benchmark
benchmark: check-go test-isolation ## Run Go benchmarks
	$(GOCMD) test -run=^$$ -bench=. -benchmem $(PKG_LIST)

.PHONY: test-perf
test-perf: benchmark ## Run performance benchmark suite

.PHONY: fmt
fmt: check-go ## Format Go code
	$(LINT) fmt

.PHONY: fmt-check
fmt-check: check-go ## Verify Go files are gofmt-clean
	@unformatted="$$(gofmt -l .)"; \
	if [ -n "$$unformatted" ]; then \
	  echo "These files are not gofmt-clean:"; \
	  echo "$$unformatted"; \
	  exit 1; \
	fi

.PHONY: vet
vet: check-go ## Run go vet
	$(GOCMD) vet $(PKG_LIST)

.PHONY: lint
lint: check-go ## Run golangci-lint
	$(LINT) run

.PHONY: lint-web
lint-web: web-install ## Lint web SPA code
	$(NPM) --prefix "$(WEB)" run lint

.PHONY: typecheck-web
typecheck-web: web-install ## Typecheck web SPA code
	$(NPM) --prefix "$(WEB)" run typecheck

.PHONY: tidy
tidy: check-go ## Tidy go.mod and go.sum
	$(GOCMD) mod tidy

.PHONY: tidy-check
tidy-check: check-go ## Verify go.mod and go.sum are tidy
	$(GOCMD) mod tidy
	git diff --exit-code go.mod go.sum

.PHONY: fix
fix: fmt tidy ## Auto-format Go code and tidy module dependencies

.PHONY: vuln
vuln: check-go ## Run vulnerability scanner
	$(VULN) $(PKG_LIST)

.PHONY: docs-check
docs-check: check-go ## Validate docs navigation, file references, and sidebar contract
	$(DOCS_CHECK) --self-test
	$(DOCS_CHECK)
	GOCMD="$(GOCMD)" ./scripts/go-test-nonempty.sh TestDocsSidebar -count=1 -run '^TestDocsSidebar$$' ./internal/contract

.PHONY: docs-showcase
docs-showcase: ## Capture the isolated Orbital Station documentation showcase
	SENTINEL_DOCS_SHOWCASE_OUTPUT="$(abspath $(DOCS_SHOWCASE_OUTPUT))" ./scripts/docs-showcase-capture.sh

.PHONY: docs-showcase-check
docs-showcase-check: ## Validate the captured documentation showcase
	./scripts/docs-showcase-check.sh "$(abspath $(DOCS_SHOWCASE_OUTPUT))"

.PHONY: smoke-frontend-terminal
smoke-frontend-terminal: check-go web-install-dev ## Run browser smoke for tmux terminal rendering
	./scripts/frontend-terminal-smoke.sh

.PHONY: smoke-frontend-terminal-soak
smoke-frontend-terminal-soak: check-go web-install-dev ## Run heavier browser soak for tmux terminal rendering
	SENTINEL_SMOKE_INITIAL_LINES=4000 SENTINEL_SMOKE_LIVE_LINES=12000 ./scripts/frontend-terminal-smoke.sh

.PHONY: ci-fast
ci-fast: tidy-check fmt-check vet lint lint-web typecheck-web test-coverage test-web docs-check build ## Fast CI gate for pull requests

.PHONY: ci-full
ci-full: ci-fast test-contract test-integration test-e2e test-perf vuln ## Full CI gate for mainline

.PHONY: ci
ci: ci-full ## Run the full CI pipeline

.PHONY: check
check: fmt tidy vet lint lint-web typecheck-web test-coverage test-web vuln docs-check ## Run local validation and apply formatting

# --- Install ---------------------------------------------------

.PHONY: install
install: build ## Install binary, service and shell completion; fresh installs ask for user or system scope
	@SENTINEL_INSTALL_SOURCE="$(abspath $(BIN))" INSTALL_SCOPE="$(INSTALL_SCOPE)" ./install.sh

.PHONY: uninstall
uninstall: build ## Remove service, binary and shell completion
	"$(BIN)" service uninstall --scope "$(or $(INSTALL_SCOPE),auto)" --purge
	@echo "Sentinel uninstalled."

# --- Release ---------------------------------------------------

# Real releases go through the release-pr.yml and release.yml workflows. The
# default-branch push CI is the single ci-full gate. Publication verifies that
# exact SHA, pins GoReleaser, and signs artifacts with keyless cosign via GitHub
# OIDC. Use release-snapshot/release-check for local validation.
.PHONY: release
release:
	@printf '%s\n' 'Releases are published by the Release Please workflow (gated, pinned, cosign-signed).' \
		'Merge the prepared Release Please PR; use `make release-snapshot` or `make release-check` locally.'
	@exit 1

.PHONY: release-check
release-check: check-goreleaser ## Validate the GoReleaser config
	goreleaser check

.PHONY: release-snapshot
release-snapshot: check-goreleaser ## Build a local snapshot release (no publish)
	goreleaser release --snapshot --clean

# --- Maintenance -----------------------------------------------

.PHONY: clean
clean: ## Remove build, web and ephemeral .work/tmp artifacts
	$(GOCMD) clean
	rm -rf "$(BIN_DIR)" dist .work/tmp "$(COVERAGE_PROFILE)" coverage.txt cover.out coverage.out coverage.html test-results "$(WEB)/dist"
	find internal/ui/dist -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec rm -rf {} +

.PHONY: help
help: ## Show available targets
	@awk '\
		/^# --- / { printf "\n\033[1m%s\033[0m\n", substr($$0, 7) } \
		/^[a-zA-Z_-]+:.*## / { \
			target = $$0; \
			sub(/:.*/, "", target); \
			desc = $$0; \
			sub(/.*## /, "", desc); \
			printf "  \033[36m%-24s\033[0m %s\n", target, desc; \
		}' $(MAKEFILE_LIST)
	@echo

# Dependency checks (internal)

.PHONY: check-go check-npm check-goreleaser

check-go:
	@command -v $(GOCMD) >/dev/null 2>&1 || { echo "error: go is not installed - https://go.dev/doc/install"; exit 1; }

check-npm:
	@command -v $(NPM) >/dev/null 2>&1 || { echo "error: npm is not installed - https://nodejs.org"; exit 1; }

check-goreleaser:
	@command -v goreleaser >/dev/null 2>&1 || { echo "error: goreleaser is not installed - https://goreleaser.com/install"; exit 1; }
