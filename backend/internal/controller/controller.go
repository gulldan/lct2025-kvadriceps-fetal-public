package controller

import (
	"errors"
	"fmt"
	"sync/atomic"
	"time"

	parquetwriter "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"
)

var ErrNoDeviceID = errors.New("device id is not set")

type Controller struct {
	deviceID          string
	samplesPerSec     float32
	samplesCounter    int64
	connectionQuality float64

	bpmWriter    *parquetwriter.ParquetWriter[parquetwriter.BPM]
	uterusWriter *parquetwriter.ParquetWriter[parquetwriter.Uterus]
}

func New() (*Controller, error) {
	u, err := parquetwriter.NewUterus("uterus.parquet")
	if err != nil {
		return nil, fmt.Errorf("uterus writer: %w", err)
	}

	b, err := parquetwriter.NewBPM("bpm.parquet")
	if err != nil {
		return nil, fmt.Errorf("bpm writer: %w", err)
	}

	c := &Controller{
		bpmWriter:    b,
		uterusWriter: u,
	}

	go c.startConnectionQualityCalc()

	return c, nil
}

func (c *Controller) startConnectionQualityCalc() {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()

	for range ticker.C {
		received := atomic.SwapInt64(&c.samplesCounter, 0)

		quality := float64(received) / float64(c.samplesPerSec) * 100
		c.connectionQuality = quality
	}
}

func (c *Controller) SetDeviceID(deviceID string) {
	c.deviceID = deviceID
}

func (c *Controller) SetSamplesPerSec(samplesPerSec float32) {
	c.samplesPerSec = samplesPerSec
}

func (c *Controller) IngestBPM(data parquetwriter.BPM) error {
	if c.deviceID == "" {
		return ErrNoDeviceID
	}

	c.bpmWriter.IngestData(data)

	return nil
}

func (c *Controller) IngestUterus(data parquetwriter.Uterus) error {
	if c.deviceID == "" {
		return ErrNoDeviceID
	}

	c.uterusWriter.IngestData(data)

	return nil
}

func (c *Controller) GetRangeBPM(start, end int64) ([]parquetwriter.BPM, error) {
	// QueryParquet теперь сам делает snapshot+flush+дедупликацию атомарно
	results, err := c.bpmWriter.QueryParquet(start, end)
	if err != nil {
		return nil, fmt.Errorf("query parquet: %w", err)
	}

	return results, nil
}

func (c *Controller) GetRangeUterus(start, end int64) ([]parquetwriter.Uterus, error) {
	// QueryParquet теперь сам делает snapshot+flush+дедупликацию атомарно
	results, err := c.uterusWriter.QueryParquet(start, end)
	if err != nil {
		return nil, fmt.Errorf("query parquet: %w", err)
	}

	return results, nil
}

func (c *Controller) GetLatestUterus() parquetwriter.Uterus {
	latest := c.uterusWriter.LatestData()
	if len(latest) == 0 {
		return parquetwriter.Uterus{}
	}

	return latest[len(latest)-1]
}

func (c *Controller) GetLatestBPM() parquetwriter.BPM {
	latest := c.bpmWriter.LatestData()
	if len(latest) == 0 {
		return parquetwriter.BPM{}
	}

	return latest[len(latest)-1]
}
