package security

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestBearerToken(t *testing.T) {
	t.Parallel()

	cases := []struct {
		header string
		want   string
	}{
		{header: "Bearer secret", want: "secret"},
		{header: "bearer  my-token  ", want: "my-token"},
		{header: "Basic dXNlcjpwYXNz", want: ""},
		{header: "Bearer", want: ""},
		{header: "", want: ""},
	}
	for _, tc := range cases {
		if got := BearerToken(tc.header); got != tc.want {
			t.Errorf("BearerToken(%q) = %q, want %q", tc.header, got, tc.want)
		}
	}
}

func TestGuardRequireBearerAuth(t *testing.T) {
	t.Parallel()

	g := New("secret", nil, CookieSecureAuto)
	req := httptest.NewRequest(http.MethodPost, "/mcp", nil)
	if err := g.RequireBearerAuth(req); err == nil {
		t.Fatal("expected error without Authorization header")
	}
	req.Header.Set("Authorization", "Bearer secret")
	if err := g.RequireBearerAuth(req); err != nil {
		t.Fatalf("RequireBearerAuth valid token error = %v", err)
	}

	noTokenGuard := New("", nil, CookieSecureAuto)
	if err := noTokenGuard.RequireBearerAuth(req); err == nil {
		t.Fatal("RequireBearerAuth must fail closed when no token is configured")
	}
}

func TestWriteOriginAndBearerErrorsUseCanonicalJSONEnvelope(t *testing.T) {
	t.Parallel()

	g := New("secret", nil, CookieSecureAuto)

	t.Run("origin denied", func(t *testing.T) {
		t.Parallel()

		req := httptest.NewRequest(http.MethodGet, "http://sentinel.test/ws/events", nil)
		req.Header.Set("Origin", "https://evil.example")
		err := g.CheckOrigin(req)
		rec := httptest.NewRecorder()
		g.WriteOriginError(rec, req, err, "/etc/sentinel/config.toml")

		if rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, want 403", rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
			t.Fatalf("Content-Type = %q, want application/json", ct)
		}
		var payload struct {
			Error struct {
				Code    string         `json:"code"`
				Message string         `json:"message"`
				Details map[string]any `json:"details"`
			} `json:"error"`
		}
		if unmarshalErr := json.Unmarshal(rec.Body.Bytes(), &payload); unmarshalErr != nil {
			t.Fatalf("unmarshal: %v", unmarshalErr)
		}
		if payload.Error.Code != ErrCodeOriginDenied {
			t.Fatalf("code = %q, want %q", payload.Error.Code, ErrCodeOriginDenied)
		}
		if payload.Error.Details["configPath"] != "/etc/sentinel/config.toml" {
			t.Fatalf("details.configPath = %v", payload.Error.Details["configPath"])
		}
	})

	t.Run("bearer unauthorized", func(t *testing.T) {
		t.Parallel()

		rec := httptest.NewRecorder()
		WriteBearerAuthError(rec, "sentinel-mcp", "missing or invalid Bearer token")

		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", rec.Code)
		}
		if got := rec.Header().Get("WWW-Authenticate"); got != `Bearer realm="sentinel-mcp"` {
			t.Fatalf("WWW-Authenticate = %q", got)
		}
		var payload struct {
			Error struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		if unmarshalErr := json.Unmarshal(rec.Body.Bytes(), &payload); unmarshalErr != nil {
			t.Fatalf("unmarshal: %v", unmarshalErr)
		}
		if payload.Error.Code != ErrCodeUnauthorized || payload.Error.Message != "missing or invalid Bearer token" {
			t.Fatalf("error = %+v", payload.Error)
		}
	})
}
