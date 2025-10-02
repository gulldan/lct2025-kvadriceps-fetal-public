package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
)

// Repository provides persistence for FHIR resources using SQLite JSON1 features.
type Repository struct {
	db *sql.DB
}

// New returns a repository configured with the provided database handle.
func New(db *sql.DB) (*Repository, error) {
	r := &Repository{db: db}
	if err := r.migrate(); err != nil {
		return nil, err
	}
	return r, nil
}

func (r *Repository) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS fhir_resources (
                        id TEXT PRIMARY KEY,
                        resource_type TEXT NOT NULL,
                        version INTEGER NOT NULL,
                        last_updated DATETIME NOT NULL,
                        data TEXT NOT NULL
                );`,
		`CREATE INDEX IF NOT EXISTS idx_fhir_resources_type ON fhir_resources(resource_type);`,
		`CREATE INDEX IF NOT EXISTS idx_fhir_resources_last_updated ON fhir_resources(last_updated DESC);`,
	}
	for _, stmt := range stmts {
		if _, err := r.db.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}

// Save persists or updates a resource. It automatically increments the meta version.
func (r *Repository) Save(ctx context.Context, resourceType fhir.ResourceType, id string, payload []byte) (fhir.Meta, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fhir.Meta{}, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()

	now := time.Now().UTC()
	version := 1

	row := tx.QueryRowContext(ctx, `SELECT version FROM fhir_resources WHERE id = ?`, id)
	var current int
	if errScan := row.Scan(&current); errScan != nil {
		if !errors.Is(errScan, sql.ErrNoRows) {
			err = errScan
			return fhir.Meta{}, err
		}
	} else {
		version = current + 1
	}

	var patched map[string]any
	if err = json.Unmarshal(payload, &patched); err != nil {
		return fhir.Meta{}, fmt.Errorf("decode resource: %w", err)
	}
	meta := fhir.Meta{VersionID: fmt.Sprintf("%d", version), LastUpdated: now}
	patched["meta"] = map[string]any{
		"versionId":   meta.VersionID,
		"lastUpdated": meta.LastUpdated.Format(time.RFC3339Nano),
	}
	patched["id"] = id

	normalized, errMarshal := json.Marshal(patched)
	if errMarshal != nil {
		err = errMarshal
		return fhir.Meta{}, err
	}

	if _, err = tx.ExecContext(ctx, `
                INSERT INTO fhir_resources(id, resource_type, version, last_updated, data)
                VALUES(?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                        data = excluded.data,
                        version = excluded.version,
                        last_updated = excluded.last_updated
        `, id, resourceType, version, now.Format(time.RFC3339Nano), string(normalized)); err != nil {
		return fhir.Meta{}, err
	}

	if err = tx.Commit(); err != nil {
		return fhir.Meta{}, err
	}

	return meta, nil
}

// Read retrieves a resource by id.
func (r *Repository) Read(ctx context.Context, resourceType fhir.ResourceType, id string) ([]byte, error) {
	row := r.db.QueryRowContext(ctx, `SELECT data FROM fhir_resources WHERE id = ? AND resource_type = ?`, id, resourceType)
	var payload string
	if err := row.Scan(&payload); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, sql.ErrNoRows
		}
		return nil, err
	}
	return []byte(payload), nil
}

// Delete removes a resource by id.
func (r *Repository) Delete(ctx context.Context, resourceType fhir.ResourceType, id string) error {
	res, err := r.db.ExecContext(ctx, `DELETE FROM fhir_resources WHERE id = ? AND resource_type = ?`, id, resourceType)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// Search executes a JSON-based search for a resource type given search params.
func (r *Repository) Search(ctx context.Context, resourceType fhir.ResourceType, filters map[string]string, offset, limit int) ([][]byte, error) {
	args := []any{resourceType}
	where := []string{"resource_type = ?"}

	for key, value := range filters {
		switch resourceType {
		case fhir.ResourceTypePatient:
			buildPatientFilter(key, value, &where, &args)
		case fhir.ResourceTypeObservation:
			buildObservationFilter(key, value, &where, &args)
		case fhir.ResourceTypeEncounter:
			buildEncounterFilter(key, value, &where, &args)
		}
	}

	query := fmt.Sprintf(`SELECT data FROM fhir_resources WHERE %s ORDER BY last_updated DESC LIMIT ? OFFSET ?`, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result [][]byte
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		result = append(result, []byte(payload))
	}
	return result, nil
}

func buildPatientFilter(key, value string, where *[]string, args *[]any) {
	switch key {
	case "name":
		*where = append(*where, "json_extract(data, '$.name[0].family') LIKE ?")
		*args = append(*args, "%"+value+"%")
	case "birthdate":
		*where = append(*where, "json_extract(data, '$.birthDate') = ?")
		*args = append(*args, value)
	case "identifier":
		*where = append(*where, "EXISTS (SELECT 1 FROM json_each(json_extract(data, '$.identifier')) WHERE json_extract(value, '$.value') = ?)")
		*args = append(*args, value)
	}
}

func buildObservationFilter(key, value string, where *[]string, args *[]any) {
	switch key {
	case "subject":
		*where = append(*where, "json_extract(data, '$.subject.reference') = ?")
		*args = append(*args, value)
	case "code":
		*where = append(*where, "json_extract(data, '$.code.coding[0].code') = ?")
		*args = append(*args, value)
	}
}

func buildEncounterFilter(key, value string, where *[]string, args *[]any) {
	switch key {
	case "subject":
		*where = append(*where, "json_extract(data, '$.subject.reference') = ?")
		*args = append(*args, value)
	case "status":
		*where = append(*where, "LOWER(json_extract(data, '$.status')) = LOWER(?)")
		*args = append(*args, value)
	}
}
