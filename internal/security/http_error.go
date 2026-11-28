package security

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
)

// Canonical machine-readable HTTP error codes shared across Sentinel transports
// (/api/*, /mcp, and /ws/* pre-upgrade rejections).
const (
	ErrCodeOriginDenied   = "ORIGIN_DENIED"
	ErrCodeUntrustedProxy = "UNTRUSTED_PROXY"
	ErrCodeUnauthorized   = "UNAUTHORIZED"
)

// BearerToken extracts the token from an HTTP Authorization: Bearer header.
func BearerToken(headerValue string) string {
	scheme, token, ok := strings.Cut(strings.TrimSpace(headerValue), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") {
		return ""
	}
	return strings.TrimSpace(token)
}

// RequireBearerAuth verifies an HTTP Authorization: Bearer token against the
// guard's configured token. Unlike RequireAuth (cookie-based), it fails closed
// whenever no token is configured.
func (g *Guard) RequireBearerAuth(r *http.Request) error {
	if g == nil || r == nil || !g.TokenRequired() {
		return ErrUnauthorized
	}
	if !g.TokenMatches(BearerToken(r.Header.Get("Authorization"))) {
		return ErrUnauthorized
	}
	return nil
}

// WriteJSONError writes Sentinel's canonical HTTP JSON error envelope:
//
//	{"error": {"code": "...", "message": "...", "details": ...}}
func WriteJSONError(w http.ResponseWriter, status int, code, message string, details any) {
	errObj := map[string]any{
		"code":    code,
		"message": message,
	}
	if details != nil {
		errObj["details"] = details
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(true)
	if err := enc.Encode(map[string]any{"error": errObj}); err != nil {
		slog.Error("json error encode failed", "err", err)
	}
}

// WriteUnauthorizedError writes a canonical 401 UNAUTHORIZED JSON error.
func WriteUnauthorizedError(w http.ResponseWriter, message string) {
	if strings.TrimSpace(message) == "" {
		message = "missing or invalid token"
	}
	WriteJSONError(w, http.StatusUnauthorized, ErrCodeUnauthorized, message, nil)
}

// WriteBearerAuthError writes a canonical 401 UNAUTHORIZED JSON error with a
// WWW-Authenticate Bearer challenge header.
func WriteBearerAuthError(w http.ResponseWriter, realm, message string) {
	w.Header().Set("WWW-Authenticate", `Bearer realm=`+strconv.Quote(realm))
	WriteUnauthorizedError(w, message)
}

// OriginFailure maps an error returned by Guard.CheckOrigin into Sentinel's
// canonical error code, operator-facing message, and diagnostic details.
func OriginFailure(err error, configPath string) (code, message string, details map[string]any) {
	code = ErrCodeOriginDenied
	message = "request origin is not allowed"
	details = map[string]any{}
	if configPath != "" {
		details["configPath"] = configPath
	}

	var originErr *OriginError
	if !errors.As(err, &originErr) {
		if len(details) == 0 {
			return code, message, nil
		}
		return code, message, details
	}
	message = originErr.Message
	if errors.Is(originErr, ErrUntrustedProxy) {
		code = ErrCodeUntrustedProxy
	}
	if originErr.Origin != "" {
		details["origin"] = originErr.Origin
	}
	if originErr.ExpectedOrigin != "" {
		details["expectedOrigin"] = originErr.ExpectedOrigin
	}
	if originErr.Proxy != "" {
		details["proxy"] = originErr.Proxy
	}

	var lines []string
	if code == ErrCodeOriginDenied && originErr.Origin != "" {
		lines = append(lines, "allowed_origins = ["+strconv.Quote(originErr.Origin)+"]")
	}
	if code == ErrCodeUntrustedProxy && originErr.Proxy != "" {
		lines = append(lines, "trusted_proxies = ["+strconv.Quote(originErr.Proxy)+"]")
	}
	if len(lines) > 0 {
		details["configuration"] = "[server]\n" + strings.Join(lines, "\n")
	}
	if len(details) == 0 {
		return code, message, nil
	}
	return code, message, details
}

// WriteOriginError logs the origin denial and writes the canonical 403 JSON
// error response.
func (g *Guard) WriteOriginError(w http.ResponseWriter, r *http.Request, err error, configPath string) {
	g.LogOriginDenial(r, err)
	code, message, details := OriginFailure(err, configPath)
	WriteJSONError(w, http.StatusForbidden, code, message, details)
}
