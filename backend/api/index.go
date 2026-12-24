package handler

import (
	"net/http"

	"shanta-sira/backend/pkg/app"
)

// Handler is the Vercel Go Serverless Function entrypoint.
func Handler(w http.ResponseWriter, r *http.Request) {
	app.ServeHTTP(w, r)
}
