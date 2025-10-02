package controller

import (
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	parquetwriter "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/pkg/parquet"
)

// TestProductionSimulation симулирует реальную работу production сервера
// с постоянной записью данных и параллельными запросами на чтение
func TestProductionSimulation(t *testing.T) {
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

	// Счетчик записанных данных
	var writtenCount atomic.Int64
	startTime := int64(1000000)

	// Канал для остановки writer goroutine
	stopWriter := make(chan struct{})
	writerDone := make(chan struct{})

	// Goroutine который постоянно пишет данные (симуляция производства)
	go func() {
		defer close(writerDone)
		ticker := time.NewTicker(1 * time.Millisecond) // Пишем каждую миллисекунду
		defer ticker.Stop()

		for {
			select {
			case <-stopWriter:
				return
			case <-ticker.C:
				count := writtenCount.Add(1)
				data := parquetwriter.Uterus{
					Timestamp: startTime + count,
					Uterus:    10.0 + float64(count%20),
				}
				if err := controller.IngestUterus(data); err != nil {
					t.Logf("Failed to ingest at %d: %v", count, err)
				}
			}
		}
	}()

	// Даем время накопить некоторое количество данных
	time.Sleep(100 * time.Millisecond)
	t.Logf("Accumulated ~100 points")

	// Ждем еще немного для накопления большего количества
	time.Sleep(1 * time.Second)
	currentCount := writtenCount.Load()
	t.Logf("Accumulated ~%d points", currentCount)

	// Теперь делаем 20 параллельных запросов пока данные продолжают писаться
	var wg sync.WaitGroup
	results := make([]int, 20)
	errors := make([]error, 20)
	
	queryStart := startTime
	queryEnd := startTime + 10000 // Большой диапазон

	t.Log("Starting parallel queries while data is being written...")
	
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			
			// Небольшая задержка между запусками
			time.Sleep(time.Duration(idx*10) * time.Millisecond)
			
			res, err := controller.GetRangeUterus(queryStart, queryEnd)
			results[idx] = len(res)
			errors[idx] = err
		}(i)
	}

	wg.Wait()

	// Останавливаем writer
	close(stopWriter)
	<-writerDone

	finalWrittenCount := writtenCount.Load()
	t.Logf("Total written: %d points", finalWrittenCount)

	// Анализируем результаты
	t.Log("\nQuery results:")
	minResult := results[0]
	maxResult := results[0]
	for i, count := range results {
		if errors[i] != nil {
			t.Errorf("Query %d failed: %v", i, errors[i])
			continue
		}
		t.Logf("Query %d: %d points", i, count)
		
		if count < minResult {
			minResult = count
		}
		if count > maxResult {
			maxResult = count
		}
	}

	// Проверяем стабильность - результаты должны быть монотонно возрастающими
	// (т.к. данные продолжают поступать)
	variance := maxResult - minResult
	t.Logf("\nVariance: %d points (min=%d, max=%d)", variance, minResult, maxResult)

	// Проверяем монотонность - каждый следующий запрос должен видеть >= предыдущего
	for i := 1; i < len(results); i++ {
		if results[i] < results[i-1] {
			t.Errorf("Results not monotonic: query %d returned %d, but query %d returned %d",
				i-1, results[i-1], i, results[i])
			t.Logf("This indicates race condition - data loss during query")
		}
	}

	// Финальная проверка - делаем запрос когда запись остановлена
	time.Sleep(100 * time.Millisecond) // Даем время на flush
	
	finalResults := make([]int, 5)
	t.Log("\nFinal queries after write stopped:")
	for i := 0; i < 5; i++ {
		res, err := controller.GetRangeUterus(queryStart, queryEnd)
		if err != nil {
			t.Fatalf("Final query %d failed: %v", i, err)
		}
		finalResults[i] = len(res)
		t.Logf("Final query %d: %d points", i, finalResults[i])
	}

	// После остановки записи результаты ДОЛЖНЫ быть идентичными
	for i := 1; i < 5; i++ {
		if finalResults[i] != finalResults[0] {
			t.Errorf("Final queries unstable: query 0 returned %d, query %d returned %d",
				finalResults[0], i, finalResults[i])
		}
	}
}

// TestProductionSimulation100k симулирует работу с большим объемом данных (100k записей)
func TestProductionSimulation100k(t *testing.T) {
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
	totalPoints := 100000

	// Записываем 100k точек максимально быстро
	t.Logf("Writing %d records...", totalPoints)
	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.Uterus{
			Timestamp: startTime + int64(i),
			Uterus:    10.0 + float64(i%20),
		}
		if err := controller.IngestUterus(data); err != nil {
			t.Fatalf("Failed to ingest at %d: %v", i, err)
		}
		
		// Периодически флашим для имитации реальной работы
		if i > 0 && i%10000 == 0 {
			t.Logf("Progress: %d records", i)
			if err := controller.uterusWriter.Flush(); err != nil {
				t.Fatalf("Failed to flush: %v", err)
			}
		}
	}

	// Финальный flush
	t.Log("Final flush...")
	if err := controller.uterusWriter.Flush(); err != nil {
		t.Fatalf("Failed to final flush: %v", err)
	}

	// Даем время на завершение записи
	time.Sleep(100 * time.Millisecond)

	// Делаем несколько запросов для проверки стабильности
	queryStart := startTime
	queryEnd := startTime + int64(totalPoints)

	t.Log("\nTesting query stability on 100k+ dataset...")
	results := make([]int, 10)
	
	for i := 0; i < 10; i++ {
		start := time.Now()
		res, err := controller.GetRangeUterus(queryStart, queryEnd)
		duration := time.Since(start)
		
		if err != nil {
			t.Fatalf("Query %d failed: %v", i, err)
		}
		
		results[i] = len(res)
		t.Logf("Query %d: %d points in %v", i, results[i], duration)
	}

	// Проверяем стабильность - все запросы должны возвращать одинаковое количество
	for i := 1; i < len(results); i++ {
		if results[i] != results[0] {
			t.Errorf("Unstable results: query 0 returned %d, query %d returned %d",
				results[0], i, results[i])
		}
	}

	// Проверяем что получили примерно столько же сколько записали
	if results[0] < totalPoints-100 || results[0] > totalPoints+100 {
		t.Errorf("Expected ~%d points, got %d (diff: %d)",
			totalPoints, results[0], totalPoints-results[0])
	}

	t.Logf("\n✓ Successfully queried %d records with stable results", results[0])
}

// TestProductionSimulation10M тестирует работу с очень большим объемом данных (10 миллионов записей)
func TestProductionSimulation10M(t *testing.T) {
	if testing.Short() {
		t.Skip("Skipping 10M test in short mode")
	}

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

	controller.SetDeviceID("test-device-10m")

	startTime := int64(1000000)
	totalPoints := 10_000_000

	t.Logf("Writing %d records...", totalPoints)
	writeStart := time.Now()
	
	batchSize := 10000 // Пишем батчами чтобы дать writerLoop время обработать
	
	for i := 0; i < totalPoints; i++ {
		data := parquetwriter.Uterus{
			Timestamp: startTime + int64(i),
			Uterus:    10.0 + float64(i%20),
		}
		if err := controller.IngestUterus(data); err != nil {
			t.Fatalf("Failed to ingest at %d: %v", i, err)
		}
		
		// Небольшая пауза каждый batch чтобы не переполнить канал
		if i > 0 && i%batchSize == 0 {
			time.Sleep(1 * time.Millisecond)
		}
		
		// Периодически флашим и логируем прогресс
		if i > 0 && i%500000 == 0 {
			elapsed := time.Since(writeStart)
			rate := float64(i) / elapsed.Seconds()
			remaining := time.Duration(float64(totalPoints-i)/rate) * time.Second
			
			t.Logf("Progress: %d/%d (%.1f%%) - %.0f records/sec - ETA: %v",
				i, totalPoints, float64(i)/float64(totalPoints)*100, rate, remaining.Round(time.Second))
			
			if err := controller.uterusWriter.Flush(); err != nil {
				t.Fatalf("Failed to flush: %v", err)
			}
		}
	}

	writeDuration := time.Since(writeStart)
	t.Logf("Write completed in %v (%.0f records/sec)", writeDuration, float64(totalPoints)/writeDuration.Seconds())

	// Финальный flush
	t.Log("Final flush...")
	flushStart := time.Now()
	if err := controller.uterusWriter.Flush(); err != nil {
		t.Fatalf("Failed to final flush: %v", err)
	}
	t.Logf("Flush took %v", time.Since(flushStart))

	// Даем время на завершение записи
	time.Sleep(200 * time.Millisecond)

	// Делаем несколько запросов для проверки стабильности
	queryStart := startTime
	queryEnd := startTime + int64(totalPoints)

	t.Log("\nTesting query stability on 10M dataset...")
	results := make([]int, 5) // Меньше запросов для экономии времени
	
	for i := 0; i < 5; i++ {
		start := time.Now()
		res, err := controller.GetRangeUterus(queryStart, queryEnd)
		duration := time.Since(start)
		
		if err != nil {
			t.Fatalf("Query %d failed: %v", i, err)
		}
		
		results[i] = len(res)
		mbps := float64(results[i]*16) / duration.Seconds() / 1024 / 1024 // ~16 bytes per record
		t.Logf("Query %d: %d points in %v (%.2f MB/s)", i, results[i], duration, mbps)
	}

	// Проверяем стабильность
	for i := 1; i < len(results); i++ {
		if results[i] != results[0] {
			t.Errorf("Unstable results: query 0 returned %d, query %d returned %d",
				results[0], i, results[i])
		}
	}

	// Проверяем что получили все данные
	if results[0] < totalPoints-1000 || results[0] > totalPoints+1000 {
		t.Errorf("Expected ~%d points, got %d (diff: %d)",
			totalPoints, results[0], totalPoints-results[0])
	} else {
		t.Logf("\n✓ Successfully queried %d records with stable results", results[0])
	}

	// Тест частичных диапазонов на больших данных
	t.Log("\nTesting partial range queries...")
	partialTests := []struct {
		name  string
		start int64
		end   int64
	}{
		{"First 1M", startTime, startTime + 1_000_000},
		{"Middle 1M", startTime + 4_500_000, startTime + 5_500_000},
		{"Last 1M", startTime + 9_000_000, startTime + 10_000_000},
		{"First 100k", startTime, startTime + 100_000},
	}

	for _, tc := range partialTests {
		start := time.Now()
		res, err := controller.GetRangeUterus(tc.start, tc.end)
		duration := time.Since(start)
		
		if err != nil {
			t.Errorf("%s query failed: %v", tc.name, err)
			continue
		}
		
		expected := int(tc.end - tc.start)
		if len(res) < expected-100 || len(res) > expected+100 {
			t.Errorf("%s: expected ~%d points, got %d", tc.name, expected, len(res))
		} else {
			t.Logf("%s: %d points in %v ✓", tc.name, len(res), duration)
		}
	}
}

// TestConcurrentWriteAndRead проверяет race conditions при одновременной записи и чтении
func TestConcurrentWriteAndRead(t *testing.T) {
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

	// Записываем начальный набор данных
	startTime := int64(1000000)
	initialPoints := 1000
	
	for i := 0; i < initialPoints; i++ {
		data := parquetwriter.Uterus{
			Timestamp: startTime + int64(i),
			Uterus:    10.0 + float64(i%20),
		}
		if err := controller.IngestUterus(data); err != nil {
			t.Fatalf("Failed to ingest: %v", err)
		}
	}

	// Flush начальных данных
	if err := controller.uterusWriter.Flush(); err != nil {
		t.Fatalf("Failed to flush: %v", err)
	}

	time.Sleep(50 * time.Millisecond)

	// Теперь запускаем параллельно:
	// 1. Writer который добавляет новые данные
	// 2. Multiple readers которые читают данные
	
	var wg sync.WaitGroup
	stopChan := make(chan struct{})
	
	// Writer goroutine
	wg.Add(1)
	go func() {
		defer wg.Done()
		count := initialPoints
		ticker := time.NewTicker(5 * time.Millisecond)
		defer ticker.Stop()
		
		for {
			select {
			case <-stopChan:
				return
			case <-ticker.C:
				data := parquetwriter.Uterus{
					Timestamp: startTime + int64(count),
					Uterus:    10.0 + float64(count%20),
				}
				controller.IngestUterus(data)
				count++
			}
		}
	}()

	// Reader goroutines
	queryStart := startTime
	queryEnd := startTime + int64(initialPoints)
	
	readResults := make([][]int, 3)
	for readerID := 0; readerID < 3; readerID++ {
		readResults[readerID] = make([]int, 0)
		
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			
			for i := 0; i < 10; i++ {
				res, err := controller.GetRangeUterus(queryStart, queryEnd)
				if err != nil {
					t.Logf("Reader %d query %d failed: %v", id, i, err)
					continue
				}
				readResults[id] = append(readResults[id], len(res))
				time.Sleep(50 * time.Millisecond)
			}
		}(readerID)
	}

	// Даем поработать
	time.Sleep(1 * time.Second)
	close(stopChan)
	wg.Wait()

	// Анализируем результаты каждого reader
	t.Log("\nReader results:")
	for id, results := range readResults {
		if len(results) == 0 {
			continue
		}
		
		minR := results[0]
		maxR := results[0]
		for _, r := range results {
			if r < minR {
				minR = r
			}
			if r > maxR {
				maxR = r
			}
		}
		
		t.Logf("Reader %d: min=%d, max=%d, variance=%d, results=%v",
			id, minR, maxR, maxR-minR, results)
		
		// Проверяем что результаты стабильны (variance не должен быть большим)
		// Мы запрашиваем только initialPoints, новые данные не должны влиять
		if maxR-minR > 5 {
			t.Errorf("Reader %d has unstable results: variance %d (expected <= 5)",
				id, maxR-minR)
		}
		
		// Проверяем что получаем примерно initialPoints
		if minR < initialPoints-10 || maxR > initialPoints+10 {
			t.Errorf("Reader %d returns wrong count: expected ~%d, got min=%d max=%d",
				id, initialPoints, minR, maxR)
		}
	}
}
