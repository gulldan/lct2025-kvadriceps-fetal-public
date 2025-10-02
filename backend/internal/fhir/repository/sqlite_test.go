package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"

	_ "github.com/mattn/go-sqlite3"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
)

func TestRepository_SaveRead(t *testing.T) {
	db, err := sql.Open("sqlite3", "file::memory:?cache=shared")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	repo, err := New(db)
	if err != nil {
		t.Fatalf("create repo: %v", err)
	}

	payload, _ := json.Marshal(map[string]any{
		"resourceType": "Patient",
		"name":         []map[string]string{{"family": "Doe"}},
		"birthDate":    "1990-01-01",
	})

	meta, err := repo.Save(context.Background(), fhir.ResourceTypePatient, "patient-1", payload)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	if meta.VersionID != "1" {
		t.Fatalf("expected version 1, got %s", meta.VersionID)
	}

	data, err := repo.Read(context.Background(), fhir.ResourceTypePatient, "patient-1")
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var doc map[string]any
	if err := json.Unmarshal(data, &doc); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if doc["id"] != "patient-1" {
		t.Fatalf("expected id set, got %v", doc["id"])
	}
}
