package httphandler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/gorilla/mux"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/controller"
	parquetwriter "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"
	store "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/repository/sqlite"
)

type ctgRecordPayload struct {
	PatientID string `json:"patient_id"`
	CaseID    string `json:"case_id"`
	Doctor    string `json:"doctor"`
	Location  string `json:"location"`
}

type bpmPoint struct {
	Timestamp int64   `json:"Timestamp"`
	BPM       float64 `json:"BPM"`
}

type uterusPoint struct {
	Timestamp int64   `json:"Timestamp"`
	Uterus    float64 `json:"Uterus"`
}

type ctgChartPayload struct {
	PatientID   string        `json:"patient_id"`
	CaseID      string        `json:"case_id"`
	BPMGraph    []bpmPoint    `json:"bpm_graph"`
	UterusGraph []uterusPoint `json:"uterus_graph"`
}

func TestHandleCTGRecordResolvesLatestAdmission(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	router := mux.NewRouter()
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGRecord).Methods(http.MethodGet)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/patient/%s/ctg/latest", env.patientID), nil)
	rr := httptest.NewRecorder()

	router.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}

	var payload ctgRecordPayload
	if err := json.Unmarshal(rr.Body.Bytes(), &payload); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if payload.PatientID != env.patientID {
		t.Fatalf("unexpected patient id: %s", payload.PatientID)
	}
	if payload.CaseID != env.latestCaseID {
		t.Fatalf("expected latest case id %s, got %s", env.latestCaseID, payload.CaseID)
	}
	if payload.Doctor != env.latestDoctor {
		t.Fatalf("expected doctor %q, got %q", env.latestDoctor, payload.Doctor)
	}
}

func TestHandleCTGRecordReturnsRequestedAdmission(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	router := mux.NewRouter()
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGRecord).Methods(http.MethodGet)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/patient/%s/ctg/%s", env.patientID, env.olderCaseID), nil)
	rr := httptest.NewRecorder()

	router.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}

	var payload ctgRecordPayload
	if err := json.Unmarshal(rr.Body.Bytes(), &payload); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if payload.CaseID != env.olderCaseID {
		t.Fatalf("expected case id %s, got %s", env.olderCaseID, payload.CaseID)
	}
	if payload.Location != env.olderLocation {
		t.Fatalf("expected location %q, got %q", env.olderLocation, payload.Location)
	}
}

func TestHandleLatestCTGRecordEndpoint(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	router := mux.NewRouter()
	router.HandleFunc("/api/patient/{id}/ctg", env.handler.HandleLatestCTGRecord).Methods(http.MethodGet)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/patient/%s/ctg", env.patientID), nil)
	rr := httptest.NewRecorder()

	router.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}

	var payload ctgRecordPayload
	if err := json.Unmarshal(rr.Body.Bytes(), &payload); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if payload.CaseID != env.latestCaseID {
		t.Fatalf("expected case id %s, got %s", env.latestCaseID, payload.CaseID)
	}
}

func TestHandleCTGChartMatchesQueryRoute(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	router := mux.NewRouter()
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGChart).Methods(http.MethodGet).
		Queries("start", "{start}", "end", "{end}")
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGRecord).Methods(http.MethodGet)

	start := (env.baseTimestamp - 1) * 1000
	end := (env.baseTimestamp + int64(len(env.dataset)-1)) * 1000

	url := fmt.Sprintf(
		"/api/patient/%s/ctg/latest?start=%s&end=%s",
		env.patientID,
		strconv.FormatInt(start, 10),
		strconv.FormatInt(end, 10),
	)

	req := httptest.NewRequest(http.MethodGet, url, nil)
	rr := httptest.NewRecorder()

	router.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}

	var payload ctgChartPayload
	if err := json.Unmarshal(rr.Body.Bytes(), &payload); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if payload.CaseID != env.latestCaseID {
		t.Fatalf("expected case id %s, got %s", env.latestCaseID, payload.CaseID)
	}
	if len(payload.BPMGraph) == 0 {
		t.Fatalf("expected bpm graph points in response")
	}
	if len(payload.UterusGraph) == 0 {
		t.Fatalf("expected uterus graph points in response")
	}
}

func TestCTGIntegrationLatestRecord(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	server := httptest.NewServer(env.router())
	t.Cleanup(server.Close)

	url := fmt.Sprintf("%s/api/patient/%s/ctg", server.URL, env.patientID)
	resp, err := server.Client().Get(url)
	if err != nil {
		t.Fatalf("request latest ctg: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected status 200, got %d", resp.StatusCode)
	}

	var payload ctgRecordPayload
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode response: %v", err)
	}

	if payload.CaseID != env.latestCaseID {
		t.Fatalf("expected latest case id %s, got %s", env.latestCaseID, payload.CaseID)
	}
}

func TestCTGIntegrationChartViaQueryRoute(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	server := httptest.NewServer(env.router())
	t.Cleanup(server.Close)

	start := (env.baseTimestamp - 1) * 1000
	end := (env.baseTimestamp + int64(len(env.dataset)-1)) * 1000

	url := fmt.Sprintf(
		"%s/api/patient/%s/ctg/latest?start=%s&end=%s",
		server.URL,
		env.patientID,
		strconv.FormatInt(start, 10),
		strconv.FormatInt(end, 10),
	)

	resp, err := server.Client().Get(url)
	if err != nil {
		t.Fatalf("request chart: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected status 200, got %d", resp.StatusCode)
	}

	var payload ctgChartPayload
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode chart payload: %v", err)
	}

	if len(payload.BPMGraph) == 0 {
		t.Fatalf("expected bpm data in chart response")
	}
	if len(payload.UterusGraph) == 0 {
		t.Fatalf("expected uterus data in chart response")
	}
}

func TestCTGIntegrationChartDedicatedRoute(t *testing.T) {
	env := newHTTPTestEnv(t)
	defer env.cleanup()

	server := httptest.NewServer(env.router())
	t.Cleanup(server.Close)

	url := fmt.Sprintf(
		"%s/api/patient/%s/ctg/%s/chart",
		server.URL,
		env.patientID,
		env.latestCaseID,
	)

	resp, err := server.Client().Get(url)
	if err != nil {
		t.Fatalf("request dedicated chart route: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected status 200, got %d", resp.StatusCode)
	}

	var payload ctgChartPayload
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode chart payload: %v", err)
	}

	if payload.CaseID != env.latestCaseID {
		t.Fatalf("expected case id %s, got %s", env.latestCaseID, payload.CaseID)
	}
}

type httpTestEnv struct {
	handler       *HTTPHandler
	cleanup       func()
	patientID     string
	latestCaseID  string
	latestDoctor  string
	olderCaseID   string
	olderLocation string
	baseTimestamp int64
	dataset       []int64
}

func newHTTPTestEnv(t *testing.T) *httpTestEnv {
	t.Helper()

	tmpDir := t.TempDir()
	t.Chdir(tmpDir)

	dbPath := filepath.Join(tmpDir, "test.db")
	st, initErr := store.Init(dbPath)
	if initErr != nil {
		t.Fatalf("init store: %v", initErr)
	}

	patientID := "pat-test"
	if addPatientErr := st.AddPatient(store.Patient{ID: patientID, Name: "Test"}); addPatientErr != nil {
		t.Fatalf("add patient: %v", addPatientErr)
	}

	olderStart := time.Now().Add(-2 * time.Hour).UTC().Truncate(time.Second)
	latestStart := time.Now().Add(-1 * time.Hour).UTC().Truncate(time.Second)

	olderID, addOlderErr := st.AddAdmission(store.Admission{
		PatientID: patientID,
		Location:  "Ward A",
		Doctor:    "Dr. Brown",
		StartedAt: olderStart,
	})
	if addOlderErr != nil {
		t.Fatalf("add older admission: %v", addOlderErr)
	}

	latestDoctor := "Dr. Adams"
	latestID, addLatestErr := st.AddAdmission(store.Admission{
		PatientID: patientID,
		Location:  "Ward B",
		Doctor:    latestDoctor,
		StartedAt: latestStart,
	})
	if addLatestErr != nil {
		t.Fatalf("add latest admission: %v", addLatestErr)
	}

	ctl, controllerErr := controller.New()
	if controllerErr != nil {
		t.Fatalf("controller: %v", controllerErr)
	}
	ctl.SetDeviceID("dev-1")
	ctl.SetSamplesPerSec(4)

	base := time.Now().Add(-time.Minute).Unix()
	dataset := make([]int64, 0, 5)
	for i := 0; i < 5; i++ {
		ts := base + int64(i)
		dataset = append(dataset, ts)
		if err := ctl.IngestBPM(parquetwriter.BPM{Timestamp: ts, BPM: 120 + float64(i)}); err != nil {
			t.Fatalf("ingest bpm: %v", err)
		}
		if err := ctl.IngestUterus(parquetwriter.Uterus{Timestamp: ts, Uterus: 20 + float64(i)}); err != nil {
			t.Fatalf("ingest uterus: %v", err)
		}
	}

	handler := New(st, ctl)

	cleanup := func() {
		_ = st.DB.Close()
	}

	return &httpTestEnv{
		handler:       handler,
		cleanup:       cleanup,
		patientID:     patientID,
		latestCaseID:  strconv.FormatInt(latestID, 10),
		latestDoctor:  latestDoctor,
		olderCaseID:   strconv.FormatInt(olderID, 10),
		olderLocation: "Ward A",
		baseTimestamp: base,
		dataset:       dataset,
	}
}

func (env *httpTestEnv) router() *mux.Router {
	router := mux.NewRouter()
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGChart).Methods(http.MethodGet).
		Queries("start", "{start}", "end", "{end}")
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}", env.handler.HandleCTGRecord).Methods(http.MethodGet)
	router.HandleFunc("/api/patient/{id}/ctg", env.handler.HandleLatestCTGRecord).Methods(http.MethodGet)
	router.HandleFunc("/api/patient/{id}/ctg/{caseId}/chart", env.handler.HandleCTGChart).Methods(http.MethodGet)
	return router
}
