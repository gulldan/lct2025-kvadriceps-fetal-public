package httptransport

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	nethttp "net/http"
	"strconv"
	"strings"

	"github.com/gorilla/mux"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/service"
)

// Handler exposes a REST compliant FHIR endpoint.
type Handler struct {
	service *service.Service
}

// NewHandler constructs the FHIR handler.
func NewHandler(svc *service.Service) *Handler {
	return &Handler{service: svc}
}

// Register wires the FHIR routes into an existing router.
func (h *Handler) Register(r *mux.Router, middleware func(nethttp.Handler) nethttp.Handler) {
	sub := r.PathPrefix("/fhir").Subrouter()
	sub.HandleFunc("/{type}", h.search).Methods(nethttp.MethodGet)
	sub.HandleFunc("/{type}", h.create).Methods(nethttp.MethodPost)
	sub.HandleFunc("/{type}/{id}", h.read).Methods(nethttp.MethodGet)
	sub.HandleFunc("/{type}/{id}", h.update).Methods(nethttp.MethodPut)
	sub.HandleFunc("/{type}/{id}", h.delete).Methods(nethttp.MethodDelete)

	if middleware != nil {
		sub.Use(middleware)
	}
}

func (h *Handler) create(w nethttp.ResponseWriter, r *nethttp.Request) {
	resourceType, ok := parseResourceType(w, r)
	if !ok {
		return
	}

	payload, err := readBody(r)
	if err != nil {
		renderError(w, nethttp.StatusBadRequest, "invalid", err.Error())
		return
	}

	result, err := h.service.Create(r.Context(), resourceType, payload)
	if err != nil {
		renderDomainError(w, err)
		return
	}
	writeJSON(w, nethttp.StatusCreated, result)
}

func (h *Handler) update(w nethttp.ResponseWriter, r *nethttp.Request) {
	resourceType, ok := parseResourceType(w, r)
	if !ok {
		return
	}
	id := mux.Vars(r)["id"]

	payload, err := readBody(r)
	if err != nil {
		renderError(w, nethttp.StatusBadRequest, "invalid", err.Error())
		return
	}

	result, err := h.service.Update(r.Context(), resourceType, id, payload)
	if err != nil {
		renderDomainError(w, err)
		return
	}
	writeJSON(w, nethttp.StatusOK, result)
}

func (h *Handler) read(w nethttp.ResponseWriter, r *nethttp.Request) {
	resourceType, ok := parseResourceType(w, r)
	if !ok {
		return
	}
	id := mux.Vars(r)["id"]

	result, err := h.service.Read(r.Context(), resourceType, id)
	if err != nil {
		renderDomainError(w, err)
		return
	}
	writeJSON(w, nethttp.StatusOK, result)
}

func (h *Handler) delete(w nethttp.ResponseWriter, r *nethttp.Request) {
	resourceType, ok := parseResourceType(w, r)
	if !ok {
		return
	}
	id := mux.Vars(r)["id"]

	if err := h.service.Delete(r.Context(), resourceType, id); err != nil {
		renderDomainError(w, err)
		return
	}
	w.WriteHeader(nethttp.StatusNoContent)
}

func (h *Handler) search(w nethttp.ResponseWriter, r *nethttp.Request) {
	resourceType, ok := parseResourceType(w, r)
	if !ok {
		return
	}
	filters := map[string]string{}
	page, _ := strconv.Atoi(r.URL.Query().Get("_page"))
	count, _ := strconv.Atoi(r.URL.Query().Get("_count"))
	for key, values := range r.URL.Query() {
		if key == "_page" || key == "_count" {
			continue
		}
		if len(values) > 0 {
			filters[key] = values[0]
		}
	}

	result, err := h.service.Search(r.Context(), resourceType, filters, page, count)
	if err != nil {
		renderDomainError(w, err)
		return
	}

	bundle := map[string]any{
		"resourceType": "Bundle",
		"type":         "searchset",
		"total":        len(result),
		"entry":        make([]map[string]any, 0, len(result)),
	}

	for _, res := range result {
		var resource map[string]any
		_ = json.Unmarshal(res, &resource)
		bundle["entry"] = append(bundle["entry"].([]map[string]any), map[string]any{
			"resource": resource,
		})
	}

	writeJSON(w, nethttp.StatusOK, bundle)
}

func parseResourceType(w nethttp.ResponseWriter, r *nethttp.Request) (fhir.ResourceType, bool) {
	value := mux.Vars(r)["type"]
	switch strings.ToLower(value) {
	case "patient":
		return fhir.ResourceTypePatient, true
	case "observation":
		return fhir.ResourceTypeObservation, true
	case "encounter":
		return fhir.ResourceTypeEncounter, true
	default:
		renderError(w, nethttp.StatusBadRequest, "not-supported", "resource type not supported")
		return "", false
	}
}

func renderDomainError(w nethttp.ResponseWriter, err error) {
	var status int
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		status = nethttp.StatusGatewayTimeout
	case errors.Is(err, context.Canceled):
		status = nethttp.StatusRequestTimeout
	case errors.Is(err, sql.ErrNoRows):
		status = nethttp.StatusNotFound
	default:
		status = nethttp.StatusBadRequest
	}
	renderError(w, status, "processing", err.Error())
}

func renderError(w nethttp.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/fhir+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(fhir.ErrorResponse("error", code, message))
}

func writeJSON(w nethttp.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/fhir+json")
	w.WriteHeader(status)

	switch data := payload.(type) {
	case json.RawMessage:
		_, _ = w.Write(data)
	case []byte:
		_, _ = w.Write(data)
	default:
		_ = json.NewEncoder(w).Encode(payload)
	}
}

func readBody(r *nethttp.Request) ([]byte, error) {
	defer r.Body.Close()
	return io.ReadAll(io.LimitReader(r.Body, 1<<20))
}
