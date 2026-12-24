package config

import (
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

// Config holds application runtime configuration loaded from environment variables.
type Config struct {
	Port           string
	DatabaseURL    string
	MongoURI       string
	MongoDB        string
	JWTSecret      string
	JWTExpiryHours int
	AdminUsername  string
	AdminEmail     string
	AdminPassword  string
	AdminFullName  string
	UploadDir      string
	BackupDir      string
	AllowedOrigins []string
}

// Load reads .env if present and returns populated Config with safe defaults.
func Load() *Config {
	_ = godotenv.Load()

	expiryHours := 72
	if raw := os.Getenv("JWT_EXPIRY_HOURS"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 {
			expiryHours = v
		}
	}

	origins := []string{
		"http://localhost:5173",
		"http://127.0.0.1:5173",
		"http://localhost:5174",
		"http://127.0.0.1:5174",
		"https://shantaa.vercel.app",
		"https://shanta-admin.vercel.app",
		"https://shanta-sira.vercel.app",
		"https://shanta-sira-admin.vercel.app",
	}
	if raw := os.Getenv("ALLOWED_ORIGINS"); raw != "" {
		parts := strings.Split(raw, ",")
		var cleaned []string
		for _, p := range parts {
			if trimmed := strings.TrimSpace(p); trimmed != "" {
				cleaned = append(cleaned, trimmed)
			}
		}
		if len(cleaned) > 0 {
			origins = cleaned
		}
	}

	uploadDir := getEnv("UPLOAD_DIR", "./uploads")
	backupDir := getEnv("BACKUP_DIR", "./backups")
	if os.Getenv("VERCEL") != "" {
		uploadDir = getEnv("UPLOAD_DIR", "/tmp/shanta_uploads")
		backupDir = getEnv("BACKUP_DIR", "/tmp/shanta_backups")
	}

	dbURL := getEnv("DATABASE_URL", "")
	if dbURL == "" {
		dbURL = getEnv("POSTGRES_URL", "")
	}
	if dbURL == "" {
		dbURL = getEnv("DATABASE_URL_UNPOOLED", "")
	}

	return &Config{
		Port:           getEnv("PORT", "8080"),
		DatabaseURL:    dbURL,
		MongoURI:       getEnv("MONGO_URI", "mongodb://127.0.0.1:27017"),
		MongoDB:        getEnv("MONGO_DB", "shanta_sira"),
		JWTSecret:      getEnv("JWT_SECRET", "shanta-sira-dev-jwt-secret-key"),
		JWTExpiryHours: expiryHours,
		AdminUsername:  getEnv("ADMIN_USERNAME", "admin"),
		AdminEmail:     getEnv("ADMIN_EMAIL", "admin@shantasira.com"),
		AdminPassword:  getEnv("ADMIN_PASSWORD", "ChangeMe123!"),
		AdminFullName:  getEnv("ADMIN_FULL_NAME", "Shanta Admin"),
		UploadDir:      uploadDir,
		BackupDir:      backupDir,
		AllowedOrigins: origins,
	}
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
