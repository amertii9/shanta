package app

import (
	"context"
	"log"
	"net/http"
	"sync"
	"time"

	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/server"

	"github.com/gin-gonic/gin"
)

var (
	initMu    sync.Mutex
	cachedApp *gin.Engine
)

func getEngine() (*gin.Engine, error) {
	initMu.Lock()
	defer initMu.Unlock()
	if cachedApp != nil {
		return cachedApp, nil
	}
	gin.SetMode(gin.ReleaseMode)
	cfg := config.Load()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	_, database, err := db.Connect(ctx, cfg)
	if err != nil {
		log.Printf("shanta-api init failed: %v", err)
		return nil, err
	}
	cachedApp = server.NewRouter(cfg, database)
	return cachedApp, nil
}

// ServeHTTP initializes the Gin + Neon Postgres engine once and handles the request.
func ServeHTTP(w http.ResponseWriter, r *http.Request) {
	engine, err := getEngine()
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"database initialization failed"}`))
		return
	}
	engine.ServeHTTP(w, r)
}
