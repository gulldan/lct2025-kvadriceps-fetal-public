package parquet

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// TestMultipleRangeReads проверяет многократное чтение одного файла по различным диапазонам
func TestMultipleRangeReads(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_range.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем тестовые данные от 0 до 9000 с шагом 1000
	testData := []BPM{
		{Timestamp: 0, BPM: 100.0},
		{Timestamp: 1000, BPM: 110.0},
		{Timestamp: 2000, BPM: 120.0},
		{Timestamp: 3000, BPM: 130.0},
		{Timestamp: 4000, BPM: 140.0},
		{Timestamp: 5000, BPM: 150.0},
		{Timestamp: 6000, BPM: 160.0},
		{Timestamp: 7000, BPM: 170.0},
		{Timestamp: 8000, BPM: 180.0},
		{Timestamp: 9000, BPM: 190.0},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Проверяем размер файла
	stat1, _ := os.Stat(filename)
	initialSize := stat1.Size()
	fmt.Printf("Initial file size: %d bytes\n", initialSize)

	// Тестовые кейсы с различными диапазонами
	testCases := []struct {
		name          string
		start         int64
		end           int64
		expectedCount int
		expectedFirst int64
		expectedLast  int64
	}{
		{"Full range", 0, 10000, 10, 0, 9000},
		{"First half", 0, 4500, 5, 0, 4000},
		{"Second half", 5000, 10000, 5, 5000, 9000},
		{"Middle range", 2000, 7000, 6, 2000, 7000},
		{"Single point", 5000, 5000, 1, 5000, 5000},
		{"Narrow range", 3500, 6500, 3, 4000, 6000},
		{"Empty range (before)", -1000, -100, 0, 0, 0},
		{"Empty range (after)", 10000, 20000, 0, 0, 0},
		{"Partial start", 500, 2500, 2, 1000, 2000},
		{"Partial end", 7500, 9500, 2, 8000, 9000},
	}

	// Повторяем каждый тест 3 раза чтобы проверить стабильность
	for iteration := 1; iteration <= 3; iteration++ {
		fmt.Printf("\n=== Iteration %d ===\n", iteration)

		for _, tc := range testCases {
			t.Run(fmt.Sprintf("%s_iter%d", tc.name, iteration), func(t *testing.T) {
				results, err := writer.QueryParquet(tc.start, tc.end)
				if err != nil {
					t.Fatalf("Query failed: %v", err)
				}

				// Проверяем количество результатов
				if len(results) != tc.expectedCount {
					t.Errorf("Range [%d, %d]: expected %d results, got %d",
						tc.start, tc.end, tc.expectedCount, len(results))
					for i, r := range results {
						t.Logf("  Result %d: timestamp=%d, bpm=%.1f", i, r.Timestamp, r.BPM)
					}
					return
				}

				// Если есть результаты, проверяем первый и последний
				if len(results) > 0 {
					if results[0].Timestamp != tc.expectedFirst {
						t.Errorf("Range [%d, %d]: expected first timestamp %d, got %d",
							tc.start, tc.end, tc.expectedFirst, results[0].Timestamp)
					}
					if results[len(results)-1].Timestamp != tc.expectedLast {
						t.Errorf("Range [%d, %d]: expected last timestamp %d, got %d",
							tc.start, tc.end, tc.expectedLast, results[len(results)-1].Timestamp)
					}

					// Проверяем что все результаты в диапазоне
					for _, r := range results {
						if r.Timestamp < tc.start || r.Timestamp > tc.end {
							t.Errorf("Range [%d, %d]: result timestamp %d is out of range",
								tc.start, tc.end, r.Timestamp)
						}
					}

					// Проверяем что результаты отсортированы
					for i := 1; i < len(results); i++ {
						if results[i].Timestamp < results[i-1].Timestamp {
							t.Errorf("Results are not sorted: %d comes after %d",
								results[i].Timestamp, results[i-1].Timestamp)
						}
					}
				}
			})
		}

		// Проверяем размер файла после всех запросов
		stat, _ := os.Stat(filename)
		currentSize := stat.Size()
		fmt.Printf("File size after iteration %d: %d bytes\n", iteration, currentSize)

		if currentSize != initialSize {
			t.Errorf("File size changed from %d to %d after iteration %d",
				initialSize, currentSize, iteration)
		}
	}

	// Финальная проверка полной целостности данных
	fmt.Println("\n=== Final integrity check ===")
	allResults, err := writer.QueryParquet(0, 10000)
	if err != nil {
		t.Fatalf("Final query failed: %v", err)
	}

	if len(allResults) != len(testData) {
		t.Errorf("Final check: expected %d results, got %d", len(testData), len(allResults))
	}

	// Проверяем что все данные на месте
	for i, expected := range testData {
		if i >= len(allResults) {
			t.Errorf("Missing data at index %d", i)
			continue
		}
		if allResults[i].Timestamp != expected.Timestamp {
			t.Errorf("Data mismatch at index %d: expected timestamp %d, got %d",
				i, expected.Timestamp, allResults[i].Timestamp)
		}
		if allResults[i].BPM != expected.BPM {
			t.Errorf("Data mismatch at index %d: expected BPM %.1f, got %.1f",
				i, expected.BPM, allResults[i].BPM)
		}
	}

	fmt.Printf("✓ All data intact after %d queries\n", len(testCases)*3)
}

// TestOverlappingRanges проверяет чтение перекрывающихся диапазонов
func TestOverlappingRanges(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_overlapping.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем данные
	for i := int64(0); i < 100; i++ {
		writer.IngestData(BPM{
			Timestamp: i * 100,
			BPM:       100.0 + float64(i),
		})
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	// Читаем несколько перекрывающихся диапазонов
	ranges := []struct {
		start int64
		end   int64
	}{
		{0, 3000},
		{2000, 5000},
		{4000, 7000},
		{6000, 9000},
		{1000, 8000},
		{0, 10000},
	}

	resultsMap := make(map[string][]BPM)

	// Читаем каждый диапазон дважды
	for iteration := 0; iteration < 2; iteration++ {
		for _, r := range ranges {
			key := fmt.Sprintf("%d-%d", r.start, r.end)
			results, err := writer.QueryParquet(r.start, r.end)
			if err != nil {
				t.Fatalf("Query [%d, %d] iter %d failed: %v", r.start, r.end, iteration, err)
			}

			// При первой итерации сохраняем результаты
			if iteration == 0 {
				resultsMap[key] = results
			} else {
				// При второй итерации сравниваем
				prev := resultsMap[key]
				if len(results) != len(prev) {
					t.Errorf("Range [%d, %d]: different result count on iteration %d: %d vs %d",
						r.start, r.end, iteration, len(results), len(prev))
				}

				for i := range results {
					if i >= len(prev) {
						break
					}
					if results[i].Timestamp != prev[i].Timestamp || results[i].BPM != prev[i].BPM {
						t.Errorf("Range [%d, %d]: data mismatch on iteration %d at index %d",
							r.start, r.end, iteration, i)
					}
				}
			}
		}
	}

	fmt.Printf("✓ All overlapping ranges consistent across iterations\n")
}

// TestRangeBoundaries проверяет граничные условия
func TestRangeBoundaries(t *testing.T) {
	tmpDir := t.TempDir()
	filename := filepath.Join(tmpDir, "test_boundaries.parquet")

	writer, err := NewBPM(filename)
	if err != nil {
		t.Fatalf("Failed to create BPM writer: %v", err)
	}
	defer writer.Close()

	// Записываем данные с точными значениями
	testData := []BPM{
		{Timestamp: 1000, BPM: 100.0},
		{Timestamp: 2000, BPM: 110.0},
		{Timestamp: 3000, BPM: 120.0},
	}

	for _, data := range testData {
		writer.IngestData(data)
	}

	if err := writer.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	testCases := []struct {
		name          string
		start         int64
		end           int64
		shouldInclude []int64
	}{
		{"Exact match start", 1000, 1000, []int64{1000}},
		{"Exact match end", 3000, 3000, []int64{3000}},
		{"Include start boundary", 1000, 2500, []int64{1000, 2000}},
		{"Include end boundary", 1500, 3000, []int64{2000, 3000}},
		{"Between points", 1500, 2500, []int64{2000}},
		{"Just before start", 999, 999, []int64{}},
		{"Just after end", 3001, 3001, []int64{}},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			results, err := writer.QueryParquet(tc.start, tc.end)
			if err != nil {
				t.Fatalf("Query failed: %v", err)
			}

			if len(results) != len(tc.shouldInclude) {
				t.Errorf("Expected %d results, got %d", len(tc.shouldInclude), len(results))
				for _, r := range results {
					t.Logf("  Got: %d -> %.1f", r.Timestamp, r.BPM)
				}
				return
			}

			for idx, expectedTS := range tc.shouldInclude {
				if results[idx].Timestamp != expectedTS {
					t.Errorf("Result %d: expected timestamp %d, got %d",
						idx, expectedTS, results[idx].Timestamp)
				}
			}
		})
	}
}
