package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/opus-domini/sentinel/internal/security"
)

func TestHTTPProbes(t *testing.T) {
	h, st := newTestHandler(t, nil)
	h.guard = security.New("probe-secret", nil, security.CookieSecureAuto)
	mux := http.NewServeMux()
	h.registerMetaRoutes(mux)
	check := func(path string, want int) {
		t.Helper()
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != want || rec.Body.Len() != 0 {
			t.Fatalf("GET %s = %d %q, want empty %d", path, rec.Code, rec.Body, want)
		}
	}

	check("/livez", http.StatusOK)
	check("/readyz", http.StatusOK)
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	check("/livez", http.StatusOK)
	check("/readyz", http.StatusServiceUnavailable)
}
