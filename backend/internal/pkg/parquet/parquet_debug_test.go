package parquet

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDebugWrite(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_debug.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем одну точку
	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	
	fmt.Println("Data ingested, waiting for flush...")
	
	// Ждем flush
	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}
	
	// Проверяем размер файла
	stat, err := os.Stat(filename)
	if err != nil {
		t.Fatalf("Failed to stat file: %v", err)
	}
	fmt.Printf("File size after flush: %d bytes\n", stat.Size())
	
	// Пытаемся прочитать
	fmt.Println("Attempting to query...")
	results, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query: %v", err)
	}
	
	fmt.Printf("Got %d results\n", len(results))
	for i, r := range results {
		fmt.Printf("Result %d: timestamp=%d, bpm=%f\n", i, r.Timestamp, r.BPM)
	}
	
	if len(results) != 1 {
		t.Errorf("Expected 1 result, got %d", len(results))
	}
}

func TestDebugFileContent(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_file_content.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}

	// Записываем точку
	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	
	// Ждем
	time.Sleep(200 * time.Millisecond)
	
	// Проверяем размер до flush
	stat1, _ := os.Stat(filename)
	fmt.Printf("File size before flush: %d bytes\n", stat1.Size())
	
	// Flush
	writer.Flush()
	
	// Проверяем размер после flush
	stat2, _ := os.Stat(filename)
	fmt.Printf("File size after flush: %d bytes\n", stat2.Size())
	
	// Проверяем содержимое буфера записи
	fmt.Printf("Write channel length: %d\n", len(writer.writeCh))
	
	writer.Close()
}
