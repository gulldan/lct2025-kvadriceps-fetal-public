package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gorilla/mux"
	"github.com/rs/zerolog"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/auth"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/config"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/controller"
	fhirhttp "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/http"
	fhirrepo "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/repository"
	fhirservice "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/service"
	store "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/repository/sqlite"
	httphandler "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/transport/http"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	st, err := store.Init(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}

	// Заполним тестовыми данными
	_ = st.AddPatient(store.Patient{
		ID:             "pat-neo-001",
		Name:           "Светлана Иванова",
		Age:            28,
		GestationalAge: 38,
		Pregnancies:    2,
		Births:         1,
	})
	_, _ = st.AddAdmission(store.Admission{
		PatientID: "pat-neo-001",
		Location:  "LDR 3",
		Doctor:    "Др. Петров",
		StartedAt: time.Now(),
	})

	ctl, err := controller.New()
	if err != nil {
		log.Fatal(err)
	}

	fhirRepository, err := fhirrepo.New(st.DBConn())
	if err != nil {
		log.Fatal(err)
	}
	fhirService := fhirservice.New(fhirRepository)
	fhirService.WithTimeout(cfg.ServiceTimeout)

	logger := zerolog.New(os.Stdout).With().Timestamp().Logger()

	fhirHandler := fhirhttp.NewHandler(fhirService)
	authMiddleware := auth.Middleware([]byte(cfg.JWTSecret), cfg.JWTScope, &logger)

	h := httphandler.New(st, ctl)

	r := mux.NewRouter()

	// архивы
	r.HandleFunc("/api/archives", h.HandleSearchArchives).Methods("GET")

	// пациентка
	r.HandleFunc("/api/patient/{id}", h.HandlePatientProfile).Methods("GET")
	r.HandleFunc("/api/patient/{id}/admission", h.HandleAdmission).Methods("GET")
	r.HandleFunc("/api/patient/{id}/monitor", h.HandleFetalMonitor).Methods("GET")
	r.HandleFunc("/api/patient/{id}/ctg/{caseId}", h.HandleCTGChart).Methods("GET").
		Queries("start", "{start}", "end", "{end}")
	r.HandleFunc("/api/patient/{id}/ctg/{caseId}", h.HandleCTGRecord).Methods("GET")
	r.HandleFunc("/api/patient/{id}/ctg", h.HandleLatestCTGRecord).Methods("GET")
	r.HandleFunc("/api/patient/{id}/ctg/{caseId}/chart", h.HandleCTGChart).Methods("GET")

	fhirHandler.Register(r, authMiddleware)

	srv := &http.Server{
		Addr:         cfg.HTTPAddr,
		Handler:      r,
		ReadTimeout:  cfg.HTTPReadTO,
		WriteTimeout: cfg.HTTPWriteTO,
		IdleTimeout:  cfg.IdleTimeout,
	}

	log.Printf("HTTP server running at %s", cfg.HTTPAddr)
	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()

	grpcserver, err := startGRPCServer(&logger, cfg.GRPCAddr, ctl)
	if err != nil {
		panic(err)
	}

	sigs := make(chan os.Signal, 1)

	signal.Notify(sigs, syscall.SIGINT, syscall.SIGTERM)

	<-sigs

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	_ = srv.Shutdown(ctx)
	grpcserver.GracefulStop()
}
