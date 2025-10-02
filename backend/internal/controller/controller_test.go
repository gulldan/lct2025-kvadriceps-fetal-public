package controller

import (
	"fmt"
	"os"
	"testing"

	parquetwriter "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"
)

// TestGetRangeBPM_Stability проверяет стабильность GetRangeBPM при многократных вызовах
func TestGetRangeBPM_Stability(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")
	controller.SetSamplesPerSec(1000)

	// Записываем 4000 точек данных (больше чем 3366)
	totalPoints := 4000
	startTime := int64(1000000)

	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40), // варьируем от 60 до 100
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}
	}

	// Принудительно флашим данные
	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Диапазон запроса - все данные
	queryStart := startTime
	queryEnd := startTime + int64(totalPoints)

	// Выполняем 5 запросов и проверяем стабильность
	var previousCount int
	for i := 0; i < 5; i++ {
		results, err := controller.GetRangeBPM(queryStart, queryEnd)
		if err != nil {
			t.Fatalf("Query %d failed: %v", i, err)
		}

		currentCount := len(results)
		t.Logf("Query %d: returned %d points", i, currentCount)

		// Проверяем что получили все данные
		if currentCount != totalPoints {
			t.Errorf("Query %d: expected %d points, got %d", i, totalPoints, currentCount)
		}

		// Проверяем что количество не меняется между запросами
		if i > 0 && currentCount != previousCount {
			t.Errorf("Query %d: unstable result count: previous=%d, current=%d",
				i, previousCount, currentCount)
		}

		previousCount = currentCount

		// Проверяем что все точки в диапазоне
		for j, point := range results {
			if point.Timestamp < queryStart || point.Timestamp > queryEnd {
				t.Errorf("Query %d, point %d: timestamp %d out of range [%d, %d]",
					i, j, point.Timestamp, queryStart, queryEnd)
			}
		}

		// Проверяем что данные отсортированы
		for j := 1; j < len(results); j++ {
			if results[j].Timestamp < results[j-1].Timestamp {
				t.Errorf("Query %d: data not sorted at index %d: %d comes after %d",
					i, j, results[j].Timestamp, results[j-1].Timestamp)
			}
		}
	}
}

// TestGetRangeUterus_Stability проверяет стабильность GetRangeUterus при многократных вызовах
func TestGetRangeUterus_Stability(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")
	controller.SetSamplesPerSec(1000)

	// Записываем 4000 точек данных (больше чем 3366)
	totalPoints := 4000
	startTime := int64(1000000)

	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.Uterus{
			Timestamp: startTime + int64(i),
			Uterus:    10.0 + float64(i%20), // варьируем от 10 до 30
		}
		if err := controller.IngestUterus(data); err != nil {
			t.Fatalf("Failed to ingest Uterus data: %v", err)
		}
	}

	// Принудительно флашим данные
	if err := controller.uterusWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Диапазон запроса - все данные
	queryStart := startTime
	queryEnd := startTime + int64(totalPoints)

	// Выполняем 5 запросов и проверяем стабильность
	var previousCount int
	for i := 0; i < 5; i++ {
		results, err := controller.GetRangeUterus(queryStart, queryEnd)
		if err != nil {
			t.Fatalf("Query %d failed: %v", i, err)
		}

		currentCount := len(results)
		t.Logf("Query %d: returned %d points", i, currentCount)

		// Проверяем что получили все данные
		if currentCount != totalPoints {
			t.Errorf("Query %d: expected %d points, got %d", i, totalPoints, currentCount)
		}

		// Проверяем что количество не меняется между запросами
		if i > 0 && currentCount != previousCount {
			t.Errorf("Query %d: unstable result count: previous=%d, current=%d",
				i, previousCount, currentCount)
		}

		previousCount = currentCount

		// Проверяем что все точки в диапазоне
		for j, point := range results {
			if point.Timestamp < queryStart || point.Timestamp > queryEnd {
				t.Errorf("Query %d, point %d: timestamp %d out of range [%d, %d]",
					i, j, point.Timestamp, queryStart, queryEnd)
			}
		}

		// Проверяем что данные отсортированы
		for j := 1; j < len(results); j++ {
			if results[j].Timestamp < results[j-1].Timestamp {
				t.Errorf("Query %d: data not sorted at index %d: %d comes after %d",
					i, j, results[j].Timestamp, results[j-1].Timestamp)
			}
		}
	}
}

// TestGetRangeBPM_LargeDataset тестирует работу с большим набором данных
func TestGetRangeBPM_LargeDataset(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")

	// Записываем 5000 точек данных
	totalPoints := 5000
	startTime := int64(1000000)

	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}

		// Периодически флашим для имитации реальной работы
		if i > 0 && i%1000 == 0 {
			if err := controller.bpmWriter.Flush(); err != nil {
				t.Fatalf("Failed to flush: %v", err)
			}
		}
	}

	// Финальный flush
	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to final flush: %v", err)
	}

	// Запрос всех данных
	results, err := controller.GetRangeBPM(startTime, startTime+int64(totalPoints))
	if err != nil {
		t.Fatalf("Query failed: %v", err)
	}

	t.Logf("Retrieved %d points out of %d written", len(results), totalPoints)

	if len(results) != totalPoints {
		t.Errorf("Expected %d points, got %d", totalPoints, len(results))
	}

	// Проверяем непрерывность данных
	for i := 0; i < len(results); i++ {
		expectedTimestamp := startTime + int64(i)
		if results[i].Timestamp != expectedTimestamp {
			t.Errorf("Gap or duplicate at index %d: expected timestamp %d, got %d",
				i, expectedTimestamp, results[i].Timestamp)
			if i > 0 {
				t.Logf("  Previous: %d", results[i-1].Timestamp)
			}
			if i < len(results)-1 {
				t.Logf("  Next: %d", results[i+1].Timestamp)
			}
			break
		}
	}
}

// TestGetRange_ArchiveAndLatest проверяет что возвращаются данные и из архива и из latest
func TestGetRange_ArchiveAndLatest(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")

	startTime := int64(1000000)

	// Записываем и флашим первую порцию (она попадет в parquet)
	for i := 0; i < 500; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}
	}

	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Записываем вторую порцию (она будет в latest буфере)
	for i := 500; i < 600; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}
	}

	// НЕ флашим, чтобы проверить что данные возвращаются из latest

	// Запрашиваем все данные
	results, err := controller.GetRangeBPM(startTime, startTime+1000)
	if err != nil {
		t.Fatalf("Query failed: %v", err)
	}

	t.Logf("Retrieved %d points (500 from archive + 100 from latest)", len(results))

	if len(results) != 600 {
		t.Errorf("Expected 600 points, got %d", len(results))
	}

	// Проверяем что данные непрерывны
	for i := 0; i < len(results); i++ {
		expectedTimestamp := startTime + int64(i)
		if results[i].Timestamp != expectedTimestamp {
			t.Errorf("Data discontinuity at index %d: expected %d, got %d",
				i, expectedTimestamp, results[i].Timestamp)
		}
	}
}

// TestGetRange_ConcurrentReads проверяет безопасность конкурентных чтений
func TestGetRange_ConcurrentReads(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")

	startTime := int64(1000000)
	totalPoints := 1000

	// Записываем данные
	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}
	}

	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Запускаем 3 конкурентных читателей
	done := make(chan bool)
	errors := make(chan error, 3)

	for g := 0; g < 3; g++ {
		go func(id int) {
			for i := 0; i < 5; i++ {
				results, err := controller.GetRangeBPM(startTime, startTime+int64(totalPoints))
				if err != nil {
					errors <- fmt.Errorf("goroutine %d, iteration %d: %w", id, i, err)
					done <- false
					return
				}

				if len(results) != totalPoints {
					errors <- fmt.Errorf("goroutine %d, iteration %d: expected %d points, got %d",
						id, i, totalPoints, len(results))
					done <- false
					return
				}
			}
			done <- true
		}(g)
	}

	// Ждем завершения всех горутин
	successCount := 0
	for i := 0; i < 3; i++ {
		if <-done {
			successCount++
		}
	}

	close(errors)
	for err := range errors {
		t.Error(err)
	}

	if successCount != 3 {
		t.Errorf("Only %d out of 3 goroutines succeeded", successCount)
	}
}

// TestGetRange_VeryLargeDataset тестирует работу с 20k+ записями
func TestGetRange_VeryLargeDataset(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")

	// Записываем 25000 точек данных для проверки больших объемов
	totalPoints := 25000
	startTime := int64(1000000)

	t.Logf("Writing %d points...", totalPoints)
	
	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i),
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data at index %d: %v", i, err)
		}

		// Периодически флашим
		if i > 0 && i%5000 == 0 {
			t.Logf("Flushing at %d points...", i)
			if err := controller.bpmWriter.Flush(); err != nil {
				t.Fatalf("Failed to flush: %v", err)
			}
		}
	}

	// Финальный flush
	t.Logf("Final flush...")
	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to final flush: %v", err)
	}

	// Запрашиваем все данные 3 раза и проверяем стабильность
	queryStart := startTime
	queryEnd := startTime + int64(totalPoints)
	
	var previousCount int
	for i := 0; i < 3; i++ {
		t.Logf("Query %d...", i)
		results, err := controller.GetRangeBPM(queryStart, queryEnd)
		if err != nil {
			t.Fatalf("Query %d failed: %v", i, err)
		}

		currentCount := len(results)
		t.Logf("Query %d: returned %d points", i, currentCount)

		// Проверяем что получили все данные
		if currentCount != totalPoints {
			t.Errorf("Query %d: expected %d points, got %d (diff: %d)",
				i, totalPoints, currentCount, totalPoints-currentCount)
		}

		// Проверяем стабильность между запросами
		if i > 0 && currentCount != previousCount {
			t.Errorf("Query %d: unstable result count: previous=%d, current=%d",
				i, previousCount, currentCount)
		}

		previousCount = currentCount

		// Проверяем непрерывность данных (выборочно, чтобы не замедлять тест)
		if currentCount > 0 {
			// Проверяем первые 100, средние 100 и последние 100
			checkRanges := []struct {
				start int
				end   int
			}{
				{0, min(100, currentCount)},
				{max(0, currentCount/2-50), min(currentCount, currentCount/2+50)},
				{max(0, currentCount-100), currentCount},
			}

			for _, r := range checkRanges {
				for j := r.start + 1; j < r.end; j++ {
					if results[j].Timestamp != results[j-1].Timestamp+1 {
						t.Errorf("Query %d: gap at index %d: timestamp %d -> %d",
							i, j, results[j-1].Timestamp, results[j].Timestamp)
						break
					}
				}
			}
		}
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// TestGetRange_PartialRanges тестирует различные частичные диапазоны
func TestGetRange_PartialRanges(t *testing.T) {
	tmpDir := t.TempDir()
	origDir, _ := os.Getwd()
	os.Chdir(tmpDir)
	defer os.Chdir(origDir)

	controller, err := New()
	if err != nil {
		t.Fatalf("Failed to create controller: %v", err)
	}
	defer controller.bpmWriter.Close()
	defer controller.uterusWriter.Close()

	controller.SetDeviceID("test-device")

	startTime := int64(1000000)
	totalPoints := 500

	// Записываем данные
	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.BPM{
			Timestamp: startTime + int64(i*10), // с шагом 10
			BPM:       60.0 + float64(i%40),
		}
		if err := controller.IngestBPM(data); err != nil {
			t.Fatalf("Failed to ingest BPM data: %v", err)
		}
	}

	if err := controller.bpmWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	testCases := []struct {
		name          string
		start         int64
		end           int64
		expectedCount int
	}{
		{"First quarter", startTime, startTime + 1240, 125},
		{"Middle half", startTime + 1260, startTime + 3740, 249},
		{"Last quarter", startTime + 3760, startTime + 4990, 124},
		{"Narrow range", startTime + 1010, startTime + 1500, 50},
		{"Single point", startTime + 2500, startTime + 2500, 1},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			results, err := controller.GetRangeBPM(tc.start, tc.end)
			if err != nil {
				t.Fatalf("Query failed: %v", err)
			}

			if len(results) != tc.expectedCount {
				t.Errorf("Expected %d points, got %d", tc.expectedCount, len(results))
			}

			// Проверяем что все точки в диапазоне
			for _, point := range results {
				if point.Timestamp < tc.start || point.Timestamp > tc.end {
					t.Errorf("Point timestamp %d is outside range [%d, %d]",
						point.Timestamp, tc.start, tc.end)
				}
			}
		})
	}
}
