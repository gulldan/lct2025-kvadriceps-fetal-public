package parquet

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBPMWriterBasic(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_bpm.parquet")

	// Создаем writer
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

	// Принудительно записываем данные на диск
	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush data: %v", err)
	}

	// Читаем все данные
	results, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query data: %v", err)
	}

	if len(results) != len(testData) {
		t.Errorf("Expected %d results, got %d", len(testData), len(results))
	}

	// Проверяем что данные совпадают
	for i, result := range results {
		if result.Timestamp != testData[i].Timestamp {
			t.Errorf("Result %d: expected timestamp %d, got %d", i, testData[i].Timestamp, result.Timestamp)
		}
		if result.BPM != testData[i].BPM {
			t.Errorf("Result %d: expected BPM %f, got %f", i, testData[i].BPM, result.BPM)
		}
	}
}

func TestBPMQueryRange(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_bpm_range.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем данные с разными timestamp
	testData := []BPM{
		{Timestamp: 1000, BPM: 120.5},
		{Timestamp: 2000, BPM: 125.3},
		{Timestamp: 3000, BPM: 118.7},
		{Timestamp: 4000, BPM: 122.1},
		{Timestamp: 5000, BPM: 119.9},
		{Timestamp: 6000, BPM: 123.4},
		{Timestamp: 7000, BPM: 121.2},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush data: %v", err)
	}

	// Запрашиваем диапазон 2500-5500
	results, err := writer.QueryParquet(2500, 5500)
	if err != nil {
		t.Fatalf("Failed to query data: %v", err)
	}

	// Должны получить записи с timestamp 3000, 4000, 5000
	expectedCount := 3
	if len(results) != expectedCount {
		t.Errorf("Expected %d results in range, got %d", expectedCount, len(results))
	}

	// Проверяем что все результаты в заданном диапазоне
	for _, result := range results {
		if result.Timestamp < 2500 || result.Timestamp > 5500 {
			t.Errorf("Result timestamp %d is outside requested range [2500, 5500]", result.Timestamp)
		}
	}
}

func TestUterusWriter(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_uterus.parquet")

	writer, err := NewUterus(filename)
	if err != nil {
		t.Fatalf("Failed to create Uterus writer: %v", err)
	}
	defer writer.Close()

	testData := []Uterus{
		{Timestamp: 1000, Uterus: 45.2},
		{Timestamp: 2000, Uterus: 48.7},
		{Timestamp: 3000, Uterus: 42.3},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush data: %v", err)
	}

	results, err := writer.QueryParquet(0, 5000)
	if err != nil {
		t.Fatalf("Failed to query data: %v", err)
	}

	if len(results) != len(testData) {
		t.Errorf("Expected %d results, got %d", len(testData), len(results))
	}
}

func TestLatestData(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_latest.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	testData := []BPM{
		{Timestamp: 1000, BPM: 120.5},
		{Timestamp: 2000, BPM: 125.3},
		{Timestamp: 3000, BPM: 118.7},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	// Небольшая пауза для обработки
	time.Sleep(100 * time.Millisecond)

	latest := writer.LatestData()
	if len(latest) != len(testData) {
		t.Errorf("Expected %d latest items, got %d", len(testData), len(latest))
	}
}

func TestEmptyQuery(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_empty.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Запрашиваем данные без записи
	results, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query empty file: %v", err)
	}

	if len(results) != 0 {
		t.Errorf("Expected 0 results from empty file, got %d", len(results))
	}
}

func TestMultipleWrites(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_multiple.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Первая партия данных
	firstBatch := []BPM{
		{Timestamp: 1000, BPM: 120.5},
		{Timestamp: 2000, BPM: 125.3},
	}

	for _, data := range firstBatch {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush first batch: %v", err)
	}

	// Проверяем первую партию
	results1, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query after first batch: %v", err)
	}

	if len(results1) != 2 {
		t.Errorf("Expected 2 results after first batch, got %d", len(results1))
	}

	// Вторая партия данных
	secondBatch := []BPM{
		{Timestamp: 3000, BPM: 118.7},
		{Timestamp: 4000, BPM: 122.1},
	}

	for _, data := range secondBatch {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush second batch: %v", err)
	}

	// Проверяем обе партии
	results2, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query after second batch: %v", err)
	}

	if len(results2) != 4 {
		t.Errorf("Expected 4 results after second batch, got %d", len(results2))
	}
}

func TestConcurrentReads(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_concurrent.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем данные
	for i := int64(0); i < 100; i++ {
		writer.IngestData(BPM{Timestamp: i * 1000, BPM: 120.0 + float64(i)})
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush data: %v", err)
	}

	// Запускаем несколько параллельных чтений
	done := make(chan bool)
	for i := 0; i < 5; i++ {
		go func() {
			_, err := writer.QueryParquet(0, 100000)
			if err != nil {
				t.Errorf("Concurrent read failed: %v", err)
			}
			done <- true
		}()
	}

	// Ждем завершения всех чтений
	for i := 0; i < 5; i++ {
		<-done
	}
}

func TestFileExists(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_file_exists.parquet")

	// Создаем файл заранее
	file, err := os.Create(filename)
	if err != nil {
		t.Fatalf("Failed to create test file: %v", err)
	}
	file.Close()

	// Пытаемся создать writer с существующим файлом
	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create writer with existing file: %v", err)
	}
	defer writer.Close()

	writer.IngestData(BPM{Timestamp: 1000, BPM: 120.5})
	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush data: %v", err)
	}

	results, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Failed to query: %v", err)
	}

	if len(results) != 1 {
		t.Errorf("Expected 1 result, got %d", len(results))
	}
}
