package httptransport

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/gorilla/mux"
	_ "github.com/mattn/go-sqlite3"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/repository"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/service"
)

func TestHandler_CreateAndReadPatient(t *testing.T) {
	db, err := sql.Open("sqlite3", "file::memory:?cache=shared")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	repo, err := repository.New(db)
	if err != nil {
		t.Fatalf("repo: %v", err)
	}
	svc := service.New(repo)

	handler := NewHandler(svc)
	router := mux.NewRouter()
	handler.Register(router, nil)

	payload := []byte(`{"resourceType":"Patient","name":[{"family":"Doe"}],"birthDate":"1990-01-01"}`)
	req := httptest.NewRequest("POST", "/fhir/Patient", bytes.NewReader(payload))
	res := httptest.NewRecorder()
	router.ServeHTTP(res, req)
	if res.Code != 201 {
		t.Fatalf("expected 201, got %d", res.Code)
	}

	var created map[string]any
	if err := json.Unmarshal(res.Body.Bytes(), &created); err != nil {
		t.Fatalf("parse create response: %v", err)
	}
	if created["resourceType"] != "Patient" {
		t.Fatalf("unexpected resource type: %v", created["resourceType"])
	}
	if created["id"] == "" {
		t.Fatalf("expected id in response")
	}

	reqGet := httptest.NewRequest("GET", "/fhir/Patient?name=Doe", nil)
	resGet := httptest.NewRecorder()
	router.ServeHTTP(resGet, reqGet)
	if resGet.Code != 200 {
		t.Fatalf("expected 200, got %d", resGet.Code)
	}

	var bundle map[string]any
	if err := json.Unmarshal(resGet.Body.Bytes(), &bundle); err != nil {
		t.Fatalf("parse search response: %v", err)
	}
	if bundle["resourceType"] != "Bundle" {
		t.Fatalf("unexpected bundle resourceType: %v", bundle["resourceType"])
	}
	entries, ok := bundle["entry"].([]any)
	if !ok || len(entries) == 0 {
		t.Fatalf("expected bundle entries, got %v", bundle["entry"])
	}
	entry, ok := entries[0].(map[string]any)
	if !ok {
		t.Fatalf("entry shape unexpected: %T", entries[0])
	}
	resource, ok := entry["resource"].(map[string]any)
	if !ok {
		t.Fatalf("resource entry missing: %v", entry)
	}
	if resource["resourceType"] != "Patient" {
		t.Fatalf("expected Patient resource in bundle, got %v", resource["resourceType"])
	}
}
