package auth

import (
	"context"
	"net/http"
	"time"

	"github.com/rs/zerolog"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/auth/jwt"
)

// Middleware ensures incoming requests have a valid JWT token with the required scope.
func Middleware(secret []byte, scope string, logger *zerolog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			token, err := jwt.BearerFromHeader(r.Header.Get("Authorization"))
			if err != nil {
				logger.Warn().Err(err).Msg("authorization failed")
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			claims, err := jwt.Parse(secret, token)
			if err != nil {
				logger.Warn().Err(err).Msg("token parse failed")
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			if err := jwt.ValidateScope(claims, scope); err != nil {
				logger.Warn().Err(err).Msg("missing scope")
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}

			ctx := r.Context()
			deadline := time.Unix(claims.Expires, 0)
			if claims.Expires != 0 {
				var cancel context.CancelFunc
				ctx, cancel = context.WithDeadline(ctx, deadline)
				defer cancel()
			}

			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}
