package parquet

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// TestRaceConditions проверяет на race conditions при одновременной записи и чтении
func TestRaceConditions(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_race.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Запускаем параллельную запись и чтение
	var wg sync.WaitGroup
	errCh := make(chan error, 100)

	// 5 писателей
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				writer.IngestData(BPM{
					Timestamp: int64(id*1000 + j),
					BPM:       120.0 + float64(id),
				})
				time.Sleep(10 * time.Millisecond)
			}
		}(i)
	}

	// 3 читателя
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			time.Sleep(100 * time.Millisecond) // Даем время на запись данных
			for j := 0; j < 10; j++ {
				if err := writer.Flush(); err != nil {
					errCh <- fmt.Errorf("reader %d flush error: %w", id, err)
					return
				}
				results, err := writer.QueryParquet(0, 100000)
				if err != nil {
					errCh <- fmt.Errorf("reader %d query error: %w", id, err)
					return
				}
				if len(results) == 0 {
					errCh <- fmt.Errorf("reader %d got 0 results", id)
				}
				time.Sleep(50 * time.Millisecond)
			}
		}(i)
	}

	wg.Wait()
	close(errCh)

	// Проверяем ошибки
	for err := range errCh {
		t.Errorf("Race condition error: %v", err)
	}
}

// TestRepeatedReads проверяет что повторные чтения возвращают одинаковые данные
func TestRepeatedReads(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_repeated.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем тестовые данные
	testData := []BPM{
		{Timestamp: 1000, BPM: 120.5},
		{Timestamp: 2000, BPM: 125.3},
		{Timestamp: 3000, BPM: 118.7},
		{Timestamp: 4000, BPM: 122.1},
		{Timestamp: 5000, BPM: 119.9},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Проверяем размер файла перед чтением
	stat1, _ := os.Stat(filename)
	initialSize := stat1.Size()
	fmt.Printf("Initial file size: %d bytes\n", initialSize)

	// Читаем 5 раз и проверяем что результаты одинаковые
	var previousResults []BPM
	for i := 0; i < 5; i++ {
		results, err := writer.QueryParquet(0, 10000)
		if err != nil {
			t.Fatalf("Read %d failed: %v", i+1, err)
		}

		fmt.Printf("Read %d: got %d results\n", i+1, len(results))

		if len(results) != len(testData) {
			t.Errorf("Read %d: expected %d results, got %d", i+1, len(testData), len(results))
		}

		// Сравниваем с предыдущим результатом
		if i > 0 {
			if len(results) != len(previousResults) {
				t.Errorf("Read %d: result count changed from %d to %d", i+1, len(previousResults), len(results))
			}
			for j := range results {
				if j < len(previousResults) {
					if results[j].Timestamp != previousResults[j].Timestamp ||
						results[j].BPM != previousResults[j].BPM {
						t.Errorf("Read %d: data mismatch at index %d", i+1, j)
					}
				}
			}
		}

		previousResults = results

		// Проверяем размер файла после чтения
		stat, _ := os.Stat(filename)
		fmt.Printf("File size after read %d: %d bytes\n", i+1, stat.Size())
	}

	// Проверяем финальный размер файла
	stat2, _ := os.Stat(filename)
	finalSize := stat2.Size()
	fmt.Printf("Final file size: %d bytes\n", finalSize)

	if finalSize == 0 {
		t.Error("File was wiped!")
	}
}

// TestWriteAfterQuery проверяет что можно писать после query
func TestWriteAfterQuery(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_write_after_query.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Первая партия
	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	writer.IngestData(BPM{Timestamp: 2000, BPM: 125.3})

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	results1, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Query 1 failed: %v", err)
	}
	fmt.Printf("After first write: %d results\n", len(results1))

	// Вторая партия после query
	writer.IngestData(BPM{Timestamp: 3000, BPM: 118.7})
	writer.IngestData(BPM{Timestamp: 4000, BPM: 122.1})

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush after query: %v", err)
	}

	results2, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Query 2 failed: %v", err)
	}
	fmt.Printf("After second write: %d results\n", len(results2))

	if len(results2) != 4 {
		t.Errorf("Expected 4 results after second write, got %d", len(results2))
	}

	// Третья партия
	writer.IngestData(BPM{Timestamp: 5000, BPM: 119.9})

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush after second query: %v", err)
	}

	results3, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Query 3 failed: %v", err)
	}
	fmt.Printf("After third write: %d results\n", len(results3))

	if len(results3) != 5 {
		t.Errorf("Expected 5 results after third write, got %d", len(results3))
	}
}
