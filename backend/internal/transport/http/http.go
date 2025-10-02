package httphandler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/mux"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/controller"
	parquetwriter "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"

	store "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/repository/sqlite"
)

var (
	errNoAdmissions       = errors.New("no admissions")
	errAdmissionNotFound  = errors.New("admission not found")
	errInvalidAdmissionID = errors.New("invalid admission id")
)

type ctgAlert struct {
	Type      string    `json:"type"`
	Message   string    `json:"message"`
	Level     string    `json:"level"`
	Timestamp time.Time `json:"timestamp"`
}

type ctgRecordResponse struct {
	PatientID string     `json:"patient_id"`
	CaseID    string     `json:"case_id"`
	Device    string     `json:"device"`
	Location  string     `json:"location"`
	Doctor    string     `json:"doctor"`
	StartedAt time.Time  `json:"started_at"`
	Alerts    []ctgAlert `json:"alerts"`
}

type ctgChartResponse struct {
	PatientID   string                 `json:"patient_id"`
	CaseID      string                 `json:"case_id"`
	BPMGraph    []parquetwriter.BPM    `json:"bpm_graph"`
	UterusGraph []parquetwriter.Uterus `json:"uterus_graph"`
}

type HTTPHandler struct {
	st  *store.Store
	ctl *controller.Controller
}

func New(st *store.Store, ctl *controller.Controller) *HTTPHandler {
	return &HTTPHandler{
		st:  st,
		ctl: ctl,
	}
}

func (h *HTTPHandler) HandleSearchArchives(w http.ResponseWriter, r *http.Request) {
	patientID := r.URL.Query().Get("patient_id")
	from := r.URL.Query().Get("from")
	to := r.URL.Query().Get("to")

	admissions, err := h.st.GetAdmissionsByPatient(patientID)
	if err != nil {
		http.Error(w, "Ошибка при поиске архивов", http.StatusInternalServerError)
		return
	}

	resp := map[string]any{
		"patient_id": patientID,
		"from":       from,
		"to":         to,
		"records":    admissions,
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandlePatientProfile(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	id := vars["id"]

	p, err := h.st.GetPatient(id)
	if err != nil {
		http.Error(w, "Пациент не найден", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(p); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandleAdmission(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	id := vars["id"]

	admissions, err := h.st.GetAdmissionsByPatient(id)
	if err != nil {
		http.Error(w, "Ошибка при получении приёмов", http.StatusInternalServerError)
		return
	}

	if len(admissions) == 0 {
		http.Error(w, "Приёмов нет", http.StatusNotFound)
		return
	}

	latest := admissions[0]

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(latest); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandleFetalMonitor(w http.ResponseWriter, r *http.Request) {
	bpm := h.ctl.GetLatestBPM()
	uterus := h.ctl.GetLatestUterus()

	resp := map[string]any{
		"heart_rate": bpm,
		"uterus":     uterus,
		"is_active":  true,
		"status":     "Малыш активен",
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandleCTGRecord(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	patientID := vars["id"]
	caseID := vars["caseId"]

	admission, err := h.resolveAdmission(patientID, caseID)
	if err != nil {
		h.writeAdmissionError(w, err)
		return
	}

	resp := buildCTGRecordResponse(patientID, admission)

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandleLatestCTGRecord(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	patientID := vars["id"]

	admission, err := h.resolveAdmission(patientID, "latest")
	if err != nil {
		h.writeAdmissionError(w, err)
		return
	}

	resp := buildCTGRecordResponse(patientID, admission)

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) HandleCTGChart(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	patientID := vars["id"]
	caseID := vars["caseId"]

	admission, err := h.resolveAdmission(patientID, caseID)
	if err != nil {
		h.writeAdmissionError(w, err)
		return
	}

	startParam := r.URL.Query().Get("start")
	endParam := r.URL.Query().Get("end")

	start := time.Now().Add(-5 * time.Minute)
	end := time.Now()

	if startParam != "" {
		if parsedStart, parseErr := parseTimeParam(startParam); parseErr == nil {
			start = parsedStart
		}
	}
	if endParam != "" {
		if parsedEnd, parseErr := parseTimeParam(endParam); parseErr == nil {
			end = parsedEnd
		}
	}

	bpm, err := h.ctl.GetRangeBPM(start.Unix(), end.Unix())
	if err != nil {
		http.Error(w, "Ошибка при получении графика bpm", http.StatusInternalServerError)
		return
	}

	uterus, err := h.ctl.GetRangeUterus(start.Unix(), end.Unix())
	if err != nil {
		http.Error(w, "Ошибка при получении графика сокращений матки", http.StatusInternalServerError)
		return
	}

	resp := ctgChartResponse{
		PatientID:   patientID,
		CaseID:      strconv.FormatInt(admission.ID, 10),
		BPMGraph:    bpm,
		UterusGraph: uterus,
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, "Ошибка сериализации ответа", http.StatusInternalServerError)
	}
}

func (h *HTTPHandler) resolveAdmission(patientID, caseID string) (*store.Admission, error) {
	admissions, err := h.st.GetAdmissionsByPatient(patientID)
	if err != nil {
		return nil, fmt.Errorf("fetch admissions: %w", err)
	}

	if len(admissions) == 0 {
		return nil, errNoAdmissions
	}

	normalized := strings.TrimSpace(caseID)
	if normalized == "" || strings.EqualFold(normalized, "latest") {
		return &admissions[0], nil
	}

	admissionID, err := strconv.ParseInt(normalized, 10, 64)
	if err != nil {
		return nil, fmt.Errorf("parse case id: %w", errInvalidAdmissionID)
	}

	for i := range admissions {
		if admissions[i].ID == admissionID {
			return &admissions[i], nil
		}
	}

	return nil, errAdmissionNotFound
}

func (h *HTTPHandler) writeAdmissionError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errNoAdmissions):
		http.Error(w, "Приёмов нет", http.StatusNotFound)
	case errors.Is(err, errAdmissionNotFound):
		http.Error(w, "Случай КТГ не найден", http.StatusNotFound)
	case errors.Is(err, errInvalidAdmissionID):
		http.Error(w, "Некорректный идентификатор КТГ", http.StatusBadRequest)
	default:
		http.Error(w, "Ошибка при получении приёмов", http.StatusInternalServerError)
	}
}

func buildCTGRecordResponse(patientID string, admission *store.Admission) ctgRecordResponse {
	caseID := strconv.FormatInt(admission.ID, 10)
	now := time.Now()
	startedAt := admission.StartedAt
	if startedAt.IsZero() {
		startedAt = now
	}

	return ctgRecordResponse{
		PatientID: patientID,
		CaseID:    caseID,
		Device:    "NeoTrace X2 - 2.4.1",
		Location:  admission.Location,
		Doctor:    admission.Doctor,
		StartedAt: startedAt,
		Alerts: []ctgAlert{
			{
				Type:      "FHR",
				Message:   "Обнаружена брадикардия плода",
				Level:     "L1",
				Timestamp: now,
			},
			{
				Type:      "VAR",
				Message:   "Сниженная вариабельность",
				Level:     "M",
				Timestamp: now,
			},
		},
	}
}

func parseTimeParam(s string) (time.Time, error) {
	if ts, err := timeFromMillis(s); err == nil {
		return ts, nil
	}
	parsed, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return time.Time{}, fmt.Errorf("parse RFC3339 %q: %w", s, err)
	}
	return parsed, nil
}

func timeFromMillis(s string) (time.Time, error) {
	ms, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return time.Time{}, fmt.Errorf("parse millis %q: %w", s, err)
	}
	return time.UnixMilli(ms), nil
}
