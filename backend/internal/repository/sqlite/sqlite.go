package store

import (
	"database/sql"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

// Patient модель пациентки
type Patient struct {
	ID             string
	Name           string
	Age            int
	GestationalAge int
	Pregnancies    int
	Births         int
}

// Admission модель приёма
type Admission struct {
	ID        int64
	PatientID string
	Location  string
	Doctor    string
	StartedAt time.Time
}

type Store struct {
	DB *sql.DB
}

// DBConn exposes the underlying database handle for shared repositories.
func (s *Store) DBConn() *sql.DB {
	return s.DB
}

// Init открывает соединение и создаёт таблицы
func Init(dbPath string) (*Store, error) {
	db, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		return nil, err
	}

	s := &Store{DB: db}
	if err := s.migrate(); err != nil {
		return nil, err
	}

	return s, nil
}

// migrate создаёт таблицы при первом запуске
func (s *Store) migrate() error {
	queries := []string{
		`CREATE TABLE IF NOT EXISTS patients (
			id TEXT PRIMARY KEY,
			name TEXT,
			age INTEGER,
			gestational_age INTEGER,
			pregnancies INTEGER,
			births INTEGER
		);`,
		`CREATE TABLE IF NOT EXISTS admissions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			patient_id TEXT,
			location TEXT,
			doctor TEXT,
			started_at DATETIME,
			FOREIGN KEY(patient_id) REFERENCES patients(id)
		);`,
	}

	for _, q := range queries {
		if _, err := s.DB.Exec(q); err != nil {
			return err
		}
	}
	return nil
}

// ===== Patients =====

func (s *Store) AddPatient(p Patient) error {
	_, err := s.DB.Exec(`
		INSERT OR REPLACE INTO patients (id, name, age, gestational_age, pregnancies, births)
		VALUES (?, ?, ?, ?, ?, ?)`,
		p.ID, p.Name, p.Age, p.GestationalAge, p.Pregnancies, p.Births,
	)
	return err
}

func (s *Store) GetPatient(id string) (*Patient, error) {
	row := s.DB.QueryRow(`
		SELECT id, name, age, gestational_age, pregnancies, births
		FROM patients WHERE id = ?`, id)

	var p Patient
	err := row.Scan(&p.ID, &p.Name, &p.Age, &p.GestationalAge, &p.Pregnancies, &p.Births)
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// ===== Admissions =====

func (s *Store) AddAdmission(a Admission) (int64, error) {
	res, err := s.DB.Exec(`
		INSERT INTO admissions (patient_id, location, doctor, started_at)
		VALUES (?, ?, ?, ?)`,
		a.PatientID, a.Location, a.Doctor, a.StartedAt,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *Store) GetAdmissionsByPatient(patientID string) ([]Admission, error) {
	rows, err := s.DB.Query(`
		SELECT id, patient_id, location, doctor, started_at
		FROM admissions WHERE patient_id = ? ORDER BY started_at DESC`, patientID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var admissions []Admission
	for rows.Next() {
		var a Admission
		var startedAt string
		if err := rows.Scan(&a.ID, &a.PatientID, &a.Location, &a.Doctor, &startedAt); err != nil {
			return nil, err
		}
		a.StartedAt, _ = time.Parse(time.RFC3339, startedAt)
		admissions = append(admissions, a)
	}
	return admissions, nil
}
