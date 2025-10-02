package service

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/repository"
)

// Service performs resource validation and persistence orchestration.
type Service struct {
	repo       *repository.Repository
	defaultTTL time.Duration
}

// New instantiates the FHIR service.
func New(repo *repository.Repository) *Service {
	return &Service{repo: repo, defaultTTL: 5 * time.Second}
}

// WithTimeout configures a custom timeout for service operations.
func (s *Service) WithTimeout(d time.Duration) {
	s.defaultTTL = d
}

// Create persists a new resource and returns the canonical representation.
func (s *Service) Create(ctx context.Context, resourceType fhir.ResourceType, payload []byte) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, s.defaultTTL)
	defer cancel()

	if err := fhir.Validate(resourceType, payload); err != nil {
		return nil, err
	}

	id := strings.ToLower(resourceType.String()) + "-" + uuid.NewString()
	meta, err := s.repo.Save(ctx, resourceType, id, payload)
	if err != nil {
		return nil, err
	}
	return s.enrichPayload(payload, resourceType, id, meta)
}

// Update overwrites an existing resource by id.
func (s *Service) Update(ctx context.Context, resourceType fhir.ResourceType, id string, payload []byte) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, s.defaultTTL)
	defer cancel()

	if err := fhir.Validate(resourceType, payload); err != nil {
		return nil, err
	}

	if _, err := s.repo.Read(ctx, resourceType, id); err != nil {
		return nil, err
	}

	meta, err := s.repo.Save(ctx, resourceType, id, payload)
	if err != nil {
		return nil, err
	}
	return s.enrichPayload(payload, resourceType, id, meta)
}

// Read returns the current representation of the resource.
func (s *Service) Read(ctx context.Context, resourceType fhir.ResourceType, id string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, s.defaultTTL)
	defer cancel()

	return s.repo.Read(ctx, resourceType, id)
}

// Delete removes the resource.
func (s *Service) Delete(ctx context.Context, resourceType fhir.ResourceType, id string) error {
	ctx, cancel := context.WithTimeout(ctx, s.defaultTTL)
	defer cancel()

	return s.repo.Delete(ctx, resourceType, id)
}

// Search returns matching resources for the provided query parameters.
func (s *Service) Search(ctx context.Context, resourceType fhir.ResourceType, filters map[string]string, page, count int) ([][]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, s.defaultTTL)
	defer cancel()

	if count <= 0 {
		count = 20
	}
	if page < 0 {
		page = 0
	}
	offset := page * count

	return s.repo.Search(ctx, resourceType, filters, offset, count)
}

func (s *Service) enrichPayload(payload []byte, resourceType fhir.ResourceType, id string, meta fhir.Meta) ([]byte, error) {
	var doc map[string]any
	if err := json.Unmarshal(payload, &doc); err != nil {
		return nil, err
	}
	doc["resourceType"] = resourceType
	doc["id"] = id
	doc["meta"] = map[string]string{
		"versionId":   meta.VersionID,
		"lastUpdated": meta.LastUpdated.Format(time.RFC3339Nano),
	}
	doc["text"] = map[string]any{
		"status": "generated",
		"div":    fmt.Sprintf("<div>%s</div>", hashPayload(payload)),
	}
	return json.Marshal(doc)
}

func hashPayload(payload []byte) string {
	sum := sha1.Sum(payload)
	return hex.EncodeToString(sum[:])
}
