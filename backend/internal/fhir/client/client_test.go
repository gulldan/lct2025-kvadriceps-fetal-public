package client

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gorilla/mux"

	_ "github.com/mattn/go-sqlite3"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/http"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/repository"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/service"
)

func TestClient_ResourceLifecycle(t *testing.T) {
	srv, cleanup := setupFHIRServer(t)
	defer cleanup()

	c := New(srv.URL, WithHTTPClient(srv.Client()))

	patient := map[string]any{
		"resourceType": "Patient",
		"name": []map[string]any{{
			"family": "Doe",
			"given":  []string{"Jane"},
		}},
		"birthDate": "1992-12-10",
	}

	ctx := context.Background()
	createdRaw, err := c.Create(ctx, fhir.ResourceTypePatient, patient)
	if err != nil {
		t.Fatalf("create patient: %v", err)
	}

	var created fhir.Patient
	if err := json.Unmarshal(createdRaw, &created); err != nil {
		t.Fatalf("decode created patient: %v", err)
	}
	if created.ID == "" {
		t.Fatalf("expected patient id assigned")
	}

	readRaw, err := c.Read(ctx, fhir.ResourceTypePatient, created.ID)
	if err != nil {
		t.Fatalf("read patient: %v", err)
	}
	var fetched fhir.Patient
	if err := json.Unmarshal(readRaw, &fetched); err != nil {
		t.Fatalf("decode read patient: %v", err)
	}
	if fetched.Name[0].Family != "Doe" {
		t.Fatalf("expected fetched name Doe, got %s", fetched.Name[0].Family)
	}

	patientUpdate := map[string]any{
		"resourceType": "Patient",
		"name": []map[string]any{{
			"family": "Smith",
			"given":  []string{"Jane"},
		}},
		"birthDate": "1992-12-10",
	}
	updatedRaw, err := c.Update(ctx, fhir.ResourceTypePatient, created.ID, patientUpdate)
	if err != nil {
		t.Fatalf("update patient: %v", err)
	}
	var updated fhir.Patient
	if err := json.Unmarshal(updatedRaw, &updated); err != nil {
		t.Fatalf("decode updated patient: %v", err)
	}
	if updated.Meta.VersionID == fetched.Meta.VersionID {
		t.Fatalf("expected version increment on update")
	}

	bundleRaw, err := c.Search(ctx, fhir.ResourceTypePatient, map[string]string{"name": "Smith"})
	if err != nil {
		t.Fatalf("search patients: %v", err)
	}
	var bundle map[string]any
	if err := json.Unmarshal(bundleRaw, &bundle); err != nil {
		t.Fatalf("decode bundle: %v", err)
	}
	entries, ok := bundle["entry"].([]any)
	if !ok || len(entries) != 1 {
		t.Fatalf("expected one search result, got %#v", bundle["entry"])
	}

	if err := c.Delete(ctx, fhir.ResourceTypePatient, created.ID); err != nil {
		t.Fatalf("delete patient: %v", err)
	}
	if _, err := c.Read(ctx, fhir.ResourceTypePatient, created.ID); err == nil {
		t.Fatalf("expected error when reading deleted resource")
	}
}

func TestClient_ErrorHandling(t *testing.T) {
	srv, cleanup := setupFHIRServer(t)
	defer cleanup()

	c := New(srv.URL, WithHTTPClient(srv.Client()))
	_, err := c.Read(context.Background(), fhir.ResourceTypeObservation, "missing")
	if err == nil {
		t.Fatalf("expected error for missing resource")
	}
	ferr, ok := err.(*Error)
	if !ok {
		t.Fatalf("expected *Error, got %T", err)
	}
	if ferr.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 status, got %d", ferr.StatusCode)
	}
}

func TestClient_StaticBearer(t *testing.T) {
	token := "abc123"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "Bearer "+token {
			t.Fatalf("expected bearer header, got %q", got)
		}
		w.Header().Set("Content-Type", "application/fhir+json")
		_, _ = w.Write([]byte(`{"resourceType":"Bundle","entry":[]}`))
	}))
	defer server.Close()

	c := New(server.URL, WithHTTPClient(server.Client()), WithStaticBearer(token))
	if _, err := c.Search(context.Background(), fhir.ResourceTypePatient, nil); err != nil {
		t.Fatalf("search request failed: %v", err)
	}
}

func setupFHIRServer(t *testing.T) (*httptest.Server, func()) {
	t.Helper()

	db, err := sql.Open("sqlite3", "file::memory:?cache=shared")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	repo, err := repository.New(db)
	if err != nil {
		t.Fatalf("create repo: %v", err)
	}
	svc := service.New(repo)
	svc.WithTimeout(2 * time.Second)

	router := mux.NewRouter()
	handler := httptransport.NewHandler(svc)
	handler.Register(router, nil)

	server := httptest.NewServer(router)
	cleanup := func() {
		server.Close()
		_ = db.Close()
	}
	return server, cleanup
}
