//go:build contract

package api

import (
	"context"
	"github.com/opus-domini/sentinel/internal/tmux"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/runbook"
	"github.com/opus-domini/sentinel/internal/scheduler"
	"github.com/opus-domini/sentinel/internal/security"
)

type contractRoute struct {
	name   string
	method string
	path   string
	body   string
}

func contractRoutes() []contractRoute {
	return []contractRoute{
		{name: "connection-check", method: http.MethodPost, path: "/api/connection/check"},
		{name: "meta", method: http.MethodGet, path: "/api/meta"},
		{name: "dirs", method: http.MethodGet, path: "/api/fs/dirs?prefix=/tmp"},
		{name: "now", method: http.MethodGet, path: "/api/now"},
		{name: "now-service-runbook", method: http.MethodPost, path: "/api/now/services/sentinel/runbook", body: `{}`},

		{name: "tmux-sessions", method: http.MethodGet, path: "/api/tmux/sessions"},
		{name: "tmux-create", method: http.MethodPost, path: "/api/tmux/sessions", body: `{"name":"dev","cwd":"/tmp"}`},
		{name: "tmux-reorder", method: http.MethodPatch, path: "/api/tmux/sessions/order", body: `{"names":["dev","api"]}`},
		{name: "tmux-presets", method: http.MethodGet, path: "/api/tmux/session-presets"},
		{name: "tmux-preset-create", method: http.MethodPost, path: "/api/tmux/session-presets", body: `{"name":"api","cwd":"/tmp","icon":"server"}`},
		{name: "tmux-preset-reorder", method: http.MethodPatch, path: "/api/tmux/session-presets/order", body: `{"names":["api","web"]}`},
		{name: "tmux-preset-update", method: http.MethodPatch, path: "/api/tmux/session-presets/api", body: `{"name":"api","cwd":"/tmp","icon":"server"}`},
		{name: "tmux-preset-delete", method: http.MethodDelete, path: "/api/tmux/session-presets/api"},
		{name: "tmux-preset-launch", method: http.MethodPost, path: "/api/tmux/session-presets/api/launch"},
		{name: "tmux-session-launchers", method: http.MethodGet, path: "/api/tmux/session-launchers"},
		{name: "tmux-session-launcher-create", method: http.MethodPost, path: "/api/tmux/session-launchers", body: `{"name":"api","cwd":"/tmp","icon":"server"}`},
		{name: "tmux-session-launcher-reorder", method: http.MethodPatch, path: "/api/tmux/session-launchers/order", body: `{"ids":["l1","l2"]}`},
		{name: "tmux-session-launcher-update", method: http.MethodPatch, path: "/api/tmux/session-launchers/launcher-1", body: `{"name":"api","cwd":"/tmp","icon":"server"}`},
		{name: "tmux-session-launcher-delete", method: http.MethodDelete, path: "/api/tmux/session-launchers/launcher-1"},
		{name: "tmux-session-launcher-launch", method: http.MethodPost, path: "/api/tmux/session-launchers/launcher-1/launch"},
		{name: "tmux-launchers", method: http.MethodGet, path: "/api/tmux/launchers"},
		{name: "tmux-launcher-create", method: http.MethodPost, path: "/api/tmux/launchers", body: `{"name":"Codex","icon":"code","command":"codex","cwdMode":"active-pane","windowName":"codex"}`},
		{name: "tmux-launcher-reorder", method: http.MethodPatch, path: "/api/tmux/launchers/order", body: `{"ids":["l1","l2"]}`},
		{name: "tmux-launcher-update", method: http.MethodPatch, path: "/api/tmux/launchers/launcher-1", body: `{"name":"Codex","icon":"code","command":"codex","cwdMode":"session","windowName":"codex"}`},
		{name: "tmux-launcher-delete", method: http.MethodDelete, path: "/api/tmux/launchers/launcher-1"},
		{name: "tmux-launcher-launch", method: http.MethodPost, path: "/api/tmux/sessions/dev/launchers/launcher-1/launch"},
		{name: "tmux-rename", method: http.MethodPatch, path: "/api/tmux/sessions/dev", body: `{"sessionIdentity":"` + tmux.SessionIdentity("", "1/1/$1") + `","newName":"dev2"}`},
		{name: "tmux-delete", method: http.MethodDelete, path: "/api/tmux/sessions/dev", body: `{"sessionIdentity":"` + tmux.SessionIdentity("", "1/1/$1") + `"}`},
		{name: "tmux-windows", method: http.MethodGet, path: "/api/tmux/sessions/dev/windows"},
		{name: "tmux-panes", method: http.MethodGet, path: "/api/tmux/sessions/dev/panes"},
		{name: "tmux-activity-delta", method: http.MethodGet, path: "/api/tmux/activity/delta"},
		{name: "tmux-mark-seen", method: http.MethodPost, path: "/api/tmux/sessions/dev/seen", body: `{"scope":"session"}`},

		{name: "ops-overview", method: http.MethodGet, path: "/api/ops/overview"},
		{name: "ops-services", method: http.MethodGet, path: "/api/ops/services"},
		{name: "ops-service-status", method: http.MethodGet, path: "/api/ops/services/sentinel/status"},
		{name: "ops-service-action", method: http.MethodPost, path: "/api/ops/services/sentinel/action", body: `{"action":"restart"}`},
		{name: "ops-services-browse", method: http.MethodGet, path: "/api/ops/services/browse"},
		{name: "ops-unit-status", method: http.MethodGet, path: "/api/ops/services/unit/status?unit=ssh.service&scope=system&manager=systemd"},
		{name: "ops-unit-logs", method: http.MethodGet, path: "/api/ops/services/unit/logs?unit=ssh.service&scope=system&manager=systemd"},
		{name: "ops-unit-action", method: http.MethodPost, path: "/api/ops/services/unit/action", body: `{"unit":"ssh.service","scope":"system","manager":"systemd","action":"restart"}`},

		{name: "metrics", method: http.MethodGet, path: "/api/ops/metrics"},

		{name: "runbooks-list", method: http.MethodGet, path: "/api/ops/runbooks"},
		{name: "runbooks-create", method: http.MethodPost, path: "/api/ops/runbooks", body: `{"id":"noop","name":"Noop","description":"noop","steps":[{"type":"run","title":"echo","command":"echo ok"}]}`},
		{name: "runbooks-update", method: http.MethodPut, path: "/api/ops/runbooks/noop", body: `{"name":"Noop","description":"noop","steps":[{"type":"run","title":"echo","command":"echo ok"}]}`},
		{name: "runbooks-delete", method: http.MethodDelete, path: "/api/ops/runbooks/noop"},
		{name: "runbooks-run", method: http.MethodPost, path: "/api/ops/runbooks/noop/run", body: `{"trigger":"manual"}`},
		{name: "runbooks-job", method: http.MethodGet, path: "/api/ops/jobs/noop"},
		{name: "runbooks-job-delete", method: http.MethodDelete, path: "/api/ops/jobs/noop"},
		{name: "runs-approve", method: http.MethodPost, path: "/api/ops/runs/noop/approve"},
		{name: "runs-reject", method: http.MethodPost, path: "/api/ops/runs/noop/reject"},
		{name: "schedules-list", method: http.MethodGet, path: "/api/ops/schedules"},
		{name: "schedules-create", method: http.MethodPost, path: "/api/ops/schedules", body: `{"runbookID":"noop","scheduleType":"once","timezone":"UTC","runAt":"2030-01-01T00:00:00Z","enabled":true}`},
		{name: "schedules-update", method: http.MethodPut, path: "/api/ops/schedules/noop", body: `{"runbookID":"noop","scheduleType":"once","timezone":"UTC","runAt":"2030-01-01T00:00:00Z","enabled":true}`},
		{name: "schedules-delete", method: http.MethodDelete, path: "/api/ops/schedules/noop"},
		{name: "schedules-trigger", method: http.MethodPost, path: "/api/ops/schedules/noop/trigger"},

		{name: "settings-get", method: http.MethodGet, path: "/api/ops/settings"},
		{name: "settings-patch", method: http.MethodPatch, path: "/api/ops/settings", body: `{"experience":{"timezone":"UTC"}}`},
		{name: "settings-restart", method: http.MethodPost, path: "/api/ops/settings/restart"},
		{name: "storage-stats", method: http.MethodGet, path: "/api/ops/storage/stats"},
		{name: "storage-flush", method: http.MethodPost, path: "/api/ops/storage/flush", body: `{"resource":"activity-journal"}`},
	}
}

func TestContractRoutesAreMountedByFeature(t *testing.T) {
	t.Parallel()

	mux := newContractMux(t)
	for _, tc := range contractRoutes() {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			var bodyReader *strings.Reader
			if tc.body == "" {
				bodyReader = strings.NewReader("")
			} else {
				bodyReader = strings.NewReader(tc.body)
			}
			req := httptest.NewRequest(tc.method, tc.path, bodyReader)
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			notFoundByMux := rec.Code == http.StatusNotFound &&
				strings.Contains(rec.Body.String(), "404 page not found") &&
				!strings.Contains(rec.Header().Get("Content-Type"), "application/json")
			if notFoundByMux {
				t.Fatalf("route %s %s is not mounted", tc.method, tc.path)
			}
		})
	}
}

func TestContractRemovedSettingsRoutesAreNotMounted(t *testing.T) {
	t.Parallel()

	mux := newContractMux(t)
	removed := []struct {
		contractRoute
		wantStatus int
	}{
		{contractRoute: contractRoute{name: "raw-config-get", method: http.MethodGet, path: "/api/ops/config"}, wantStatus: http.StatusNotFound},
		{contractRoute: contractRoute{name: "raw-config-patch", method: http.MethodPatch, path: "/api/ops/config"}, wantStatus: http.StatusNotFound},
		{contractRoute: contractRoute{name: "timezone", method: http.MethodPatch, path: "/api/ops/settings/timezone"}, wantStatus: http.StatusNotFound},
		{contractRoute: contractRoute{name: "locale", method: http.MethodPatch, path: "/api/ops/settings/locale"}, wantStatus: http.StatusNotFound},
		{contractRoute: contractRoute{name: "mcp-get", method: http.MethodGet, path: "/api/ops/settings/mcp"}, wantStatus: http.StatusNotFound},
		{contractRoute: contractRoute{name: "mcp-patch", method: http.MethodPatch, path: "/api/ops/settings/mcp"}, wantStatus: http.StatusNotFound},
		// Removed with the collector telemetry it read: the six runtime keys are
		// gone, and the endpoint reported counters that survived restarts.
		{contractRoute: contractRoute{name: "tmux-activity-stats", method: http.MethodGet, path: "/api/tmux/activity/stats"}, wantStatus: http.StatusNotFound},
		// Removed in favor of GET /api/ops/services/browse; DELETE /api/ops/services/{service}
		// still matches the path shape, so Go's ServeMux returns 405 Method Not Allowed.
		{contractRoute: contractRoute{name: "ops-services-discover", method: http.MethodGet, path: "/api/ops/services/discover"}, wantStatus: http.StatusMethodNotAllowed},
	}
	for _, tc := range removed {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
			if rec.Code != tc.wantStatus {
				t.Fatalf("%s %s status = %d, want %d", tc.method, tc.path, rec.Code, tc.wantStatus)
			}
		})
	}
}

func TestContractEveryProtectedRouteEnforcesAuthAndOrigin(t *testing.T) {
	t.Parallel()

	mux := newContractMuxWithGuard(t, security.New("contract-secret", []string{"https://trusted.example"}, security.CookieSecureAuto))
	for _, tc := range contractRoutes() {
		tc := tc
		t.Run(tc.name+"/missing-token", func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s %s without token = %d, want 401", tc.method, tc.path, rec.Code)
			}
		})
		t.Run(tc.name+"/untrusted-origin", func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			req.Header.Set("Authorization", "Bearer contract-secret")
			req.Header.Set("Origin", "https://evil.example")
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("%s %s with untrusted origin = %d, want 403", tc.method, tc.path, rec.Code)
			}
		})
	}

	publicRoutes := []contractRoute{
		{name: "liveness", method: http.MethodGet, path: "/livez"},
		{name: "readiness", method: http.MethodGet, path: "/readyz"},
		{name: "auth-token-put", method: http.MethodPut, path: "/api/auth/token", body: `{"token":"contract-secret"}`},
		{name: "auth-token-delete", method: http.MethodDelete, path: "/api/auth/token"},
	}
	for _, tc := range publicRoutes {
		tc := tc
		t.Run(tc.name+"/untrusted-origin", func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			req.Header.Set("Origin", "https://evil.example")
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("%s %s with untrusted origin = %d, want 403", tc.method, tc.path, rec.Code)
			}
		})
	}
}

func newContractMux(t *testing.T) *http.ServeMux {
	t.Helper()
	return newContractMuxWithGuard(t, security.New("", nil, security.CookieSecureAuto))
}

func newContractMuxWithGuard(t *testing.T, guard *security.Guard) *http.ServeMux {
	t.Helper()
	mux := http.NewServeMux()
	st := newTestStore(t)
	hub := events.NewHub()
	ops := &mockOpsControlPlane{}
	rbMgr := runbook.NewManager(st, ops, func(eventType string, payload map[string]any) {
		hub.Publish(events.NewEvent(eventType, payload))
	}, 5, nil)
	t.Cleanup(func() { rbMgr.Shutdown(context.Background()) })
	configService, settings := newTestSettings(t, nil)
	handler := Register(mux, Options{
		Guard:         guard,
		Store:         st,
		Ops:           ops,
		Events:        hub,
		Version:       "test",
		ConfigService: configService,
		Settings:      settings,
		Runbooks:      rbMgr,
		Schedules:     scheduler.New(st, rbMgr, scheduler.Options{EventHub: hub}),
	})
	handler.tmux = &mockTmux{}
	return mux
}
