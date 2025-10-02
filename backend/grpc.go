package main

import (
	"fmt"
	"net"

	"github.com/rs/zerolog"
	"google.golang.org/grpc"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/controller"
	grpchandler "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/transport/grpc"
	backv1 "github.com/gulldan/lct2025-kvadriceps-fetal/backend/proto/back/v1"
)

// startGRPCServer starts the gRPC server with the provided logger, endpoint, and controller.
func startGRPCServer(logger *zerolog.Logger, grpcEndpoint string, ctl *controller.Controller) (*grpc.Server, error) {
	lis, err := net.Listen("tcp", grpcEndpoint)
	if err != nil {
		return nil, fmt.Errorf("can't start listener for grpc server: %w", err)
	}

	grpcServer := grpc.NewServer()

	hdl, err := grpchandler.New(ctl)
	if err != nil {
		return nil, fmt.Errorf("grpchandler: %w", err)
	}

	backv1.RegisterFetalStreamServer(grpcServer, hdl)

	go func() {
		logger.Info().Str("endpoint", grpcEndpoint).Msg("starting grpc server")

		if err := grpcServer.Serve(lis); err != nil {
			logger.Error().Err(err).Msg("start grpc server")
		}
	}()

	return grpcServer, nil
}
