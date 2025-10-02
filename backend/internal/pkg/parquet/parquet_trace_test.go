package parquet

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestTraceWrite(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_trace.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем 3 точки
	fmt.Println("=== Writing data ===")
	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	writer.IngestData(BPM{Timestamp: 2000, BPM: 125.3})
	writer.IngestData(BPM{Timestamp: 3000, BPM: 118.7})
	
	stat1, _ := os.Stat(filename)
	fmt.Printf("File size after ingestion: %d bytes\n", stat1.Size())
	
	fmt.Println("=== Calling Flush ===")
	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}
	
	stat2, _ := os.Stat(filename)
	fmt.Printf("File size after flush: %d bytes\n", stat2.Size())
	
	fmt.Println("=== Calling QueryParquet ===")
	results, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query: %v", err)
	}
	
	fmt.Printf("Got %d results:\n", len(results))
	for i, r := range results {
		fmt.Printf("  %d: timestamp=%d, bpm=%f\n", i, r.Timestamp, r.BPM)
	}
	
	stat3, _ := os.Stat(filename)
	fmt.Printf("File size after query: %d bytes\n", stat3.Size())
	
	if len(results) != 3 {
		t.Errorf("Expected 3 results, got %d", len(results))
	}
}
