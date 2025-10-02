// Package grpchandler for implementation of all grpc handlers
package grpchandler

import (
	"context"
	"fmt"
	"io"
	"time"

	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/controller"
	"github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"
	"google.golang.org/grpc"

	backv1 "github.com/gulldan/lct2025-kvadriceps-fetal/backend/proto/back/v1"
)

type Handler struct {
	backv1.UnimplementedFetalStreamServer

	ctl *controller.Controller
}

func New(ctl *controller.Controller) (*Handler, error) {
	return &Handler{
		ctl: ctl,
	}, nil
}

func (h *Handler) Handshake(ctx context.Context, req *backv1.HandshakeRequest) (*backv1.HandshakeResponse, error) {
	h.ctl.SetDeviceID(req.GetDeviceId())
	h.ctl.SetSamplesPerSec(req.GetSampPerSec())

	return &backv1.HandshakeResponse{
		Ok:      true,
		Message: "all good all fine",
	}, nil
}

func (h *Handler) SendSamples(stream grpc.ClientStreamingServer[backv1.Sample, backv1.Ack]) error {
	for {
		sample, err := stream.Recv()
		if err == io.EOF {
			return stream.SendAndClose(&backv1.Ack{})
		}
		if err != nil {
			return fmt.Errorf("recv: %w", err)
		}

		switch sample.Channel {
		case backv1.Sample_BPM:
			if err := h.ctl.IngestBPM(parquet.BPM{
				Timestamp: time.Now().Unix(),
				BPM:       sample.Value,
			}); err != nil {
				panic(err)
			}
		case backv1.Sample_UTERUS:
			if err := h.ctl.IngestUterus(parquet.Uterus{
				Timestamp: time.Now().Unix(),
				Uterus:    sample.Value,
			}); err != nil {
				panic(err)
			}
		}
	}
}
