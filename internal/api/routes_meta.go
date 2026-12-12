package api

import (
	"context"
	"net/http"
	"time"
)

func (h *Handler) registerMetaRoutes(mux *http.ServeMux) {
	h.registerPublicRoutes(mux, []routeBinding{
		{pattern: "GET /livez", handler: liveness},
		{pattern: "GET /readyz", handler: h.readiness},
		{pattern: "PUT /api/auth/token", handler: h.setAuthToken},
		{pattern: "DELETE /api/auth/token", handler: h.clearAuthToken},
	})

	h.registerRoutes(mux, []routeBinding{
		{pattern: "POST /api/connection/check", handler: h.connectionCheck},
		{pattern: "GET /api/meta", handler: h.meta},
		{pattern: "GET /api/fs/dirs", handler: h.listDirectories},
	})
}

func liveness(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
}

func (h *Handler) readiness(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
	defer cancel()
	if h.repo == nil || h.repo.Ping(ctx) != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
}
