package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

// Config contains runtime configuration options.
type Config struct {
	HTTPAddr       string
	GRPCAddr       string
	DBPath         string
	JWTSecret      string
	JWTScope       string
	HTTPReadTO     time.Duration
	HTTPWriteTO    time.Duration
	IdleTimeout    time.Duration
	ServiceTimeout time.Duration
}

// Load reads configuration from environment variables, applying defaults where necessary.
func Load() (Config, error) {
	cfg := Config{
		HTTPAddr:       getenv("FHIR_HTTP_ADDR", ":8080"),
		GRPCAddr:       getenv("FHIR_GRPC_ADDR", "0.0.0.0:3000"),
		DBPath:         getenv("FHIR_DB_PATH", "./fetalcare.db"),
		JWTScope:       getenv("FHIR_JWT_SCOPE", "fhir"),
		HTTPReadTO:     time.Duration(getenvInt("FHIR_HTTP_READ_TIMEOUT", 5)) * time.Second,
		HTTPWriteTO:    time.Duration(getenvInt("FHIR_HTTP_WRITE_TIMEOUT", 5)) * time.Second,
		IdleTimeout:    time.Duration(getenvInt("FHIR_HTTP_IDLE_TIMEOUT", 60)) * time.Second,
		ServiceTimeout: time.Duration(getenvInt("FHIR_SERVICE_TIMEOUT", 5)) * time.Second,
	}
	cfg.JWTSecret = os.Getenv("FHIR_JWT_SECRET")
	if cfg.JWTSecret == "" {
		return Config{}, fmt.Errorf("FHIR_JWT_SECRET must be set")
	}
	return cfg, nil
}

func getenv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func getenvInt(key string, fallback int) int {
	if value := os.Getenv(key); value != "" {
		if parsed, err := strconv.Atoi(value); err == nil {
			return parsed
		}
	}
	return fallback
}
