package parquet

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	
	"github.com/apache/arrow/go/v17/arrow/memory"
	"github.com/apache/arrow/go/v17/parquet/file"
	"github.com/apache/arrow/go/v17/parquet/pqarrow"
)

func TestDirectRead(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_direct.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	
	// Записываем 3 точки
	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	writer.IngestData(BPM{Timestamp: 2000, BPM: 125.3})
	writer.IngestData(BPM{Timestamp: 3000, BPM: 118.7})
	
	// Flush
	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}
	
	writer.Close()
	
	// Теперь читаем напрямую
	fmt.Println("=== Direct read ===")
	readerFile, err := os.Open(filename)
	if err != nil {
		t.Fatalf("Failed to open: %v", err)
	}
	defer readerFile.Close()
	
	pqReader, err := file.NewParquetReader(readerFile)
	if err != nil {
		t.Fatalf("Failed to create reader: %v", err)
	}
	defer pqReader.Close()
	
	arrowReader, err := pqarrow.NewFileReader(pqReader, pqarrow.ArrowReadProperties{}, memory.DefaultAllocator)
	if err != nil {
		t.Fatalf("Failed to create arrow reader: %v", err)
	}
	
	ctx := context.Background()
	tbl, err := arrowReader.ReadTable(ctx)
	if err != nil {
		t.Fatalf("Failed to read table: %v", err)
	}
	defer tbl.Release()
	
	fmt.Printf("Table has %d rows, %d cols\n", tbl.NumRows(), tbl.NumCols())
	
	timestampCol := tbl.Column(0)
	valueCol := tbl.Column(1)
	
	timestampChunks := timestampCol.Data().Chunks()
	valueChunks := valueCol.Data().Chunks()
	
	fmt.Printf("Timestamp column has %d chunks\n", len(timestampChunks))
	fmt.Printf("Value column has %d chunks\n", len(valueChunks))
	
	count := 0
	for chunkIdx := 0; chunkIdx < len(timestampChunks); chunkIdx++ {
		fmt.Printf("Chunk %d:\n", chunkIdx)
		timestampChunk := timestampChunks[chunkIdx]
		fmt.Printf("  Timestamp chunk type: %T\n", timestampChunk)
		fmt.Printf("  Timestamp chunk len: %d\n", timestampChunk.Len())
		count += timestampChunk.Len()
	}
	
	fmt.Printf("Total records: %d\n", count)
	
	if count != 3 {
		t.Errorf("Expected 3 records, got %d", count)
	}
}
