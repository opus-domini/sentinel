package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/opus-domini/sentinel/internal/events"
	"github.com/opus-domini/sentinel/internal/runbook"
	"github.com/opus-domini/sentinel/internal/scheduler"
	"github.com/opus-domini/sentinel/internal/security"
	"github.com/opus-domini/sentinel/internal/store"
)

func BenchmarkPerfRouteMeta(b *testing.B) {
	mux := newPerfMux(b)
	req := httptest.NewRequest(http.MethodGet, "/api/meta", nil)
	b.ReportAllocs()
	b.ResetTimer()

	for range b.N {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			b.Fatalf("unexpected status: %d", rec.Code)
		}
	}
}

func BenchmarkPerfRouteOpsMetrics(b *testing.B) {
	mux := newPerfMux(b)
	req := httptest.NewRequest(http.MethodGet, "/api/ops/metrics", nil)
	b.ReportAllocs()
	b.ResetTimer()

	for range b.N {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code == http.StatusNotFound {
			b.Fatalf("metrics route is not mounted")
		}
	}
}

func newPerfMux(tb testing.TB) *http.ServeMux {
	tb.Helper()
	st, err := store.New(filepath.Join(tb.TempDir(), "perf.db"))
	if err != nil {
		tb.Fatalf("store.New() error = %v", err)
	}
	tb.Cleanup(func() { _ = st.Close() })

	mux := http.NewServeMux()
	configService, settings := newTestSettings(tb, nil)
	hub := events.NewHub()
	ops := &mockOpsControlPlane{}
	rbMgr := runbook.NewManager(st, ops, func(eventType string, payload map[string]any) {
		hub.Publish(events.NewEvent(eventType, payload))
	}, 5, nil)
	tb.Cleanup(func() { rbMgr.Shutdown(context.Background()) })
	Register(mux, Options{
		Guard:         security.New("", nil, security.CookieSecureAuto),
		Store:         st,
		Ops:           ops,
		Events:        hub,
		Version:       "test",
		ConfigService: configService,
		Settings:      settings,
		Runbooks:      rbMgr,
		Schedules:     scheduler.New(st, rbMgr, scheduler.Options{EventHub: hub}),
	})
	return mux
}
