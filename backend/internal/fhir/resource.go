package fhir

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// ResourceType enumerates supported FHIR resource types.
type ResourceType string

const (
	ResourceTypePatient     ResourceType = "Patient"
	ResourceTypeObservation ResourceType = "Observation"
	ResourceTypeEncounter   ResourceType = "Encounter"
)

// Meta reflects a subset of the FHIR Meta element.
type Meta struct {
	VersionID   string    `json:"versionId,omitempty"`
	LastUpdated time.Time `json:"lastUpdated"`
}

// Identifier represents the FHIR Identifier data type.
type Identifier struct {
	System string `json:"system,omitempty"`
	Value  string `json:"value,omitempty"`
}

// HumanName represents a human-readable name.
type HumanName struct {
	Use    string   `json:"use,omitempty"`
	Family string   `json:"family,omitempty"`
	Given  []string `json:"given,omitempty"`
}

// Address represents the FHIR Address data type.
type Address struct {
	Line       []string `json:"line,omitempty"`
	City       string   `json:"city,omitempty"`
	PostalCode string   `json:"postalCode,omitempty"`
	Country    string   `json:"country,omitempty"`
}

// Reference is used for resource references.
type Reference struct {
	Reference string `json:"reference,omitempty"`
	Display   string `json:"display,omitempty"`
}

// Coding represents a coding element.
type Coding struct {
	System  string `json:"system,omitempty"`
	Code    string `json:"code,omitempty"`
	Display string `json:"display,omitempty"`
}

// CodeableConcept is a human readable code.
type CodeableConcept struct {
	Coding []Coding `json:"coding,omitempty"`
	Text   string   `json:"text,omitempty"`
}

// Quantity describes measurement values for observations.
type Quantity struct {
	Value  *float64 `json:"value,omitempty"`
	Unit   string   `json:"unit,omitempty"`
	System string   `json:"system,omitempty"`
	Code   string   `json:"code,omitempty"`
}

// Period represents a start/end period of time.
type Period struct {
	Start time.Time `json:"start"`
	End   time.Time `json:"end"`
}

// Patient is a subset of the FHIR Patient resource.
type Patient struct {
	ResourceType ResourceType `json:"resourceType"`
	ID           string       `json:"id,omitempty"`
	Meta         Meta         `json:"meta"`
	Identifier   []Identifier `json:"identifier,omitempty"`
	Active       bool         `json:"active,omitempty"`
	Name         []HumanName  `json:"name,omitempty"`
	Gender       string       `json:"gender,omitempty"`
	BirthDate    string       `json:"birthDate,omitempty"`
	Address      []Address    `json:"address,omitempty"`
}

// EncounterStatus enumerates allowed Encounter.status values.
var EncounterStatus = map[string]struct{}{
	"planned":     {},
	"in-progress": {},
	"finished":    {},
	"cancelled":   {},
}

// Encounter classifies the patient interaction.
type Encounter struct {
	ResourceType ResourceType      `json:"resourceType"`
	ID           string            `json:"id,omitempty"`
	Meta         Meta              `json:"meta"`
	Status       string            `json:"status"`
	Class        Coding            `json:"class"`
	Subject      Reference         `json:"subject"`
	Period       *Period           `json:"period,omitempty"`
	Reason       []CodeableConcept `json:"reasonCode,omitempty"`
}

// ObservationStatus enumerates allowed Observation.status values.
var ObservationStatus = map[string]struct{}{
	"registered":  {},
	"preliminary": {},
	"final":       {},
	"amended":     {},
}

// Observation describes a measurement or assertion about a patient.
type Observation struct {
	ResourceType   ResourceType      `json:"resourceType"`
	ID             string            `json:"id,omitempty"`
	Meta           Meta              `json:"meta"`
	Status         string            `json:"status"`
	Category       []CodeableConcept `json:"category,omitempty"`
	Code           CodeableConcept   `json:"code"`
	Subject        Reference         `json:"subject"`
	Encounter      *Reference        `json:"encounter,omitempty"`
	EffectiveDate  *time.Time        `json:"effectiveDateTime,omitempty"`
	Issued         *time.Time        `json:"issued,omitempty"`
	ValueQuantity  *Quantity         `json:"valueQuantity,omitempty"`
	Interpretation []CodeableConcept `json:"interpretation,omitempty"`
}

// OperationOutcome provides standardized error information.
type OperationOutcome struct {
	ResourceType ResourceType            `json:"resourceType"`
	Issue        []OperationOutcomeIssue `json:"issue"`
}

// OperationOutcomeIssue represents a single issue entry.
type OperationOutcomeIssue struct {
	Severity string `json:"severity"`
	Code     string `json:"code"`
	Details  string `json:"diagnostics,omitempty"`
}

// ErrorResponse constructs an OperationOutcome error.
func ErrorResponse(severity, code, message string) OperationOutcome {
	return OperationOutcome{
		ResourceType: "OperationOutcome",
		Issue: []OperationOutcomeIssue{{
			Severity: severity,
			Code:     code,
			Details:  message,
		}},
	}
}

// MarshalResource ensures Meta.LastUpdated uses RFC3339 format.
func MarshalResource(v any) ([]byte, error) {
	buf, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return buf, nil
}

// Validate enforces minimal FHIR compliance for supported resource types.
func Validate(resourceType ResourceType, body []byte) error {
	switch resourceType {
	case ResourceTypePatient:
		var p Patient
		if err := json.Unmarshal(body, &p); err != nil {
			return fmt.Errorf("decode patient: %w", err)
		}
		return validatePatient(&p)
	case ResourceTypeObservation:
		var o Observation
		if err := json.Unmarshal(body, &o); err != nil {
			return fmt.Errorf("decode observation: %w", err)
		}
		return validateObservation(&o)
	case ResourceTypeEncounter:
		var e Encounter
		if err := json.Unmarshal(body, &e); err != nil {
			return fmt.Errorf("decode encounter: %w", err)
		}
		return validateEncounter(&e)
	default:
		return fmt.Errorf("unsupported resource type: %s", resourceType)
	}
}

func validatePatient(p *Patient) error {
	if p.ResourceType != ResourceTypePatient {
		return errors.New("resourceType must be Patient")
	}
	if len(p.Name) == 0 {
		return errors.New("patient.name is required")
	}
	if strings.TrimSpace(p.BirthDate) == "" {
		return errors.New("patient.birthDate is required")
	}
	if _, err := time.Parse("2006-01-02", p.BirthDate); err != nil {
		return errors.New("patient.birthDate must follow YYYY-MM-DD")
	}
	if p.Gender != "" {
		switch strings.ToLower(p.Gender) {
		case "male", "female", "other", "unknown":
		default:
			return fmt.Errorf("invalid gender: %s", p.Gender)
		}
	}
	return nil
}

func validateObservation(o *Observation) error {
	if o.ResourceType != ResourceTypeObservation {
		return errors.New("resourceType must be Observation")
	}
	if _, ok := ObservationStatus[strings.ToLower(o.Status)]; !ok {
		return fmt.Errorf("invalid observation status: %s", o.Status)
	}
	if o.Code.Text == "" && len(o.Code.Coding) == 0 {
		return errors.New("observation.code is required")
	}
	if o.Subject.Reference == "" {
		return errors.New("observation.subject.reference is required")
	}
	return nil
}

func validateEncounter(e *Encounter) error {
	if e.ResourceType != ResourceTypeEncounter {
		return errors.New("resourceType must be Encounter")
	}
	if _, ok := EncounterStatus[strings.ToLower(e.Status)]; !ok {
		return fmt.Errorf("invalid encounter status: %s", e.Status)
	}
	if e.Subject.Reference == "" {
		return errors.New("encounter.subject.reference is required")
	}
	return nil
}

// String returns the textual representation of the resource type.
func (t ResourceType) String() string {
	return string(t)
}
