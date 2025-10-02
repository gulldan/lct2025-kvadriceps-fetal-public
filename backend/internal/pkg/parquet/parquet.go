package parquet

import (
	"context"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/apache/arrow/go/v17/arrow"
	"github.com/apache/arrow/go/v17/arrow/array"
	"github.com/apache/arrow/go/v17/arrow/memory"
	"github.com/apache/arrow/go/v17/parquet"
	"github.com/apache/arrow/go/v17/parquet/compress"
	"github.com/apache/arrow/go/v17/parquet/file"
	"github.com/apache/arrow/go/v17/parquet/pqarrow"
)

const bufferSize = 420

type BPM struct {
	Timestamp int64
	BPM       float64
}

type Uterus struct {
	Timestamp int64
	Uterus    float64
}

type ParquetWriter[T interface{ BPM | Uterus }] struct {
	filename string
	file     *os.File
	writer   *pqarrow.FileWriter
	schema   *arrow.Schema

	latest struct {
		sync.RWMutex
		data []T
	}

	writeCh    chan T
	stopCh     chan struct{}
	flushCh    chan chan error
	wg         sync.WaitGroup

	writeLock sync.Mutex
	queryLock sync.RWMutex // Для блокировки новых записей во время query
}

func NewBPM(filename string) (*ParquetWriter[BPM], error) {
	return newParquetWriter[BPM](filename)
}

func NewUterus(filename string) (*ParquetWriter[Uterus], error) {
	return newParquetWriter[Uterus](filename)
}

func newParquetWriter[T interface{ BPM | Uterus }](filename string) (*ParquetWriter[T], error) {
	// Создаем схему в зависимости от типа
	var schema *arrow.Schema
	var sample T
	switch any(sample).(type) {
	case BPM:
		schema = arrow.NewSchema(
			[]arrow.Field{
				{Name: "timestamp", Type: arrow.PrimitiveTypes.Int64},
				{Name: "bpm", Type: arrow.PrimitiveTypes.Float64},
			},
			nil,
		)
	case Uterus:
		schema = arrow.NewSchema(
			[]arrow.Field{
				{Name: "timestamp", Type: arrow.PrimitiveTypes.Int64},
				{Name: "uterus", Type: arrow.PrimitiveTypes.Float64},
			},
			nil,
		)
	}

	// Создаем или перезаписываем файл
	file, err := os.OpenFile(filename, os.O_CREATE|os.O_TRUNC|os.O_RDWR, 0644)
	if err != nil {
		return nil, fmt.Errorf("open file: %w", err)
	}

	// Создаем writer
	props := parquet.NewWriterProperties(
		parquet.WithCompression(compress.Codecs.Snappy),
		parquet.WithDataPageSize(8*1024),
	)
	pqWriter, err := pqarrow.NewFileWriter(schema, file, props, pqarrow.DefaultWriterProps())
	if err != nil {
		file.Close()
		return nil, fmt.Errorf("new parquet writer: %w", err)
	}

	p := &ParquetWriter[T]{
		filename: filename,
		file:     file,
		writer:   pqWriter,
		schema:   schema,
		latest: struct {
			sync.RWMutex
			data []T
		}{data: make([]T, 0)},
		writeCh:  make(chan T, 50000), // Увеличен для поддержки высоких нагрузок
		stopCh:   make(chan struct{}),
		flushCh:  make(chan chan error),
	}

	p.wg.Add(1)
	go p.writerLoop()

	return p, nil
}

func (p *ParquetWriter[T]) IngestData(data T) {
	// Берем RLock чтобы блокироваться когда выполняется Query
	p.queryLock.RLock()
	defer p.queryLock.RUnlock()
	
	// Сначала отправляем в канал записи
	select {
	case p.writeCh <- data:
	default:
		fmt.Println("write queue overflow, dropping point")
	}

	// Затем добавляем в latest буфер
	p.latest.Lock()
	p.latest.data = append(p.latest.data, data)
	// Увеличен размер буфера до 5000 для поддержки больших объемов данных
	if len(p.latest.data) > 5000 {
		p.latest.data = p.latest.data[len(p.latest.data)-5000:]
	}
	p.latest.Unlock()
}

func (p *ParquetWriter[T]) LatestData() []T {
	p.latest.RLock()
	defer p.latest.RUnlock()

	if len(p.latest.data) == 0 {
		return nil
	}
	cp := make([]T, len(p.latest.data))
	copy(cp, p.latest.data)
	return cp
}

// Flush принудительно записывает все буферизованные данные на диск
func (p *ParquetWriter[T]) Flush() error {
	// Создаем канал подтверждения
	errCh := make(chan error, 1)
	
	// Отправляем запрос на flush
	select {
	case p.flushCh <- errCh:
		// Ждем подтверждения
		return <-errCh
	case <-time.After(5 * time.Second):
		return fmt.Errorf("flush timeout")
	}
}

func (p *ParquetWriter[T]) writerLoop() {
	defer p.wg.Done()

	buf := make([]T, 0, bufferSize)
	flush := func() {
		if len(buf) == 0 {
			return
		}
		p.writeLock.Lock()
		defer p.writeLock.Unlock()

		if err := p.writeRecords(buf); err != nil {
			fmt.Printf("error writing records: %v\n", err)
			return
		}
		
		// Принудительно сбрасываем на диск
		if p.file != nil {
			p.file.Sync()
		}
		
		buf = buf[:0]
	}

	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-p.stopCh:
			flush()
			return
		case d := <-p.writeCh:
			buf = append(buf, d)
			if len(buf) >= bufferSize {
				flush()
			}
		case errCh := <-p.flushCh:
			// Опустошаем writeCh перед flush используя non-blocking read
			for {
				select {
				case d := <-p.writeCh:
					buf = append(buf, d)
				default:
					// Канал пуст, выходим из цикла
					goto flushData
				}
			}
		flushData:
			flush()
			errCh <- nil
		case <-ticker.C:
			flush()
		}
	}
}

func (p *ParquetWriter[T]) writeRecords(records []T) error {
	return p.writeRecordsInternal(records)
}

func (p *ParquetWriter[T]) writeRecordsInternal(records []T) error {
	if p.writer == nil {
		return fmt.Errorf("writer is closed")
	}
	
	pool := memory.NewGoAllocator()
	builder := array.NewRecordBuilder(pool, p.schema)
	defer builder.Release()

	for _, record := range records {
		switch v := any(record).(type) {
		case BPM:
			builder.Field(0).(*array.Int64Builder).Append(v.Timestamp)
			builder.Field(1).(*array.Float64Builder).Append(v.BPM)
		case Uterus:
			builder.Field(0).(*array.Int64Builder).Append(v.Timestamp)
			builder.Field(1).(*array.Float64Builder).Append(v.Uterus)
		}
	}

	rec := builder.NewRecord()
	defer rec.Release()

	return p.writer.Write(rec)
}

func (p *ParquetWriter[T]) Close() error {
	close(p.stopCh)
	p.wg.Wait()

	p.writeLock.Lock()
	defer p.writeLock.Unlock()

	if p.writer != nil {
		if err := p.writer.Close(); err != nil {
			if p.file != nil {
				p.file.Close()
			}
			return fmt.Errorf("close writer: %w", err)
		}
	}
	
	if p.file != nil {
		return p.file.Close()
	}
	
	return nil
}


func (p *ParquetWriter[T]) QueryParquet(start, end int64) ([]T, error) {
	// КРИТИЧЕСКИ ВАЖНО: блокируем новые записи для согласованного snapshot
	p.queryLock.Lock()
	defer p.queryLock.Unlock()
	
	// Берем snapshot latest ДО flush, пока новые записи заблокированы
	latestSnapshot := p.LatestData()
	
	// Теперь делаем Flush - новые записи заблокированы
	if err := p.Flush(); err != nil {
		return nil, fmt.Errorf("flush before query: %w", err)
	}
	
	// Берем writeLock для закрытия writer
	p.writeLock.Lock()
	
	// Закрываем writer для финализации метаданных
	if p.writer != nil {
		if err := p.writer.Close(); err != nil {
			p.writeLock.Unlock()
			return nil, fmt.Errorf("close writer for reading: %w", err)
		}
		p.writer = nil
	}
	if p.file != nil {
		p.file.Close()
		p.file = nil
	}

	// Читаем все данные из файла
	allData, err := p.readAllFromFile()
	if err != nil {
		p.writeLock.Unlock()
		return nil, fmt.Errorf("read all data: %w", err)
	}

	// Переоткрываем writer с теми же данными
	file, err := os.OpenFile(p.filename, os.O_CREATE|os.O_TRUNC|os.O_RDWR, 0644)
	if err != nil {
		p.writeLock.Unlock()
		return nil, fmt.Errorf("reopen file: %w", err)
	}

	props := parquet.NewWriterProperties(
		parquet.WithCompression(compress.Codecs.Snappy),
		parquet.WithDataPageSize(8*1024),
	)
	pqWriter, err := pqarrow.NewFileWriter(p.schema, file, props, pqarrow.DefaultWriterProps())
	if err != nil {
		file.Close()
		p.writeLock.Unlock()
		return nil, fmt.Errorf("new writer: %w", err)
	}

	p.file = file
	p.writer = pqWriter

	// Записываем все данные обратно
	if len(allData) > 0 {
		if err := p.writeRecordsInternal(allData); err != nil {
			p.writeLock.Unlock()
			return nil, fmt.Errorf("write data back: %w", err)
		}
		p.file.Sync()
	}
	
	p.writeLock.Unlock()

	// Фильтруем результаты из archived и создаем map для дедупликации
	seen := make(map[int64]bool)
	results := make([]T, 0)
	for _, record := range allData {
		var ts int64
		var inRange bool
		
		switch v := any(record).(type) {
		case BPM:
			ts = v.Timestamp
			inRange = v.Timestamp >= start && v.Timestamp <= end
		case Uterus:
			ts = v.Timestamp
			inRange = v.Timestamp >= start && v.Timestamp <= end
		}
		
		if inRange {
			results = append(results, record)
			seen[ts] = true
		}
	}
	
	// Добавляем данные из snapshot, которых нет в archived
	for _, record := range latestSnapshot {
		var ts int64
		var inRange bool
		
		switch v := any(record).(type) {
		case BPM:
			ts = v.Timestamp
			inRange = v.Timestamp >= start && v.Timestamp <= end
		case Uterus:
			ts = v.Timestamp
			inRange = v.Timestamp >= start && v.Timestamp <= end
		}
		
		if inRange && !seen[ts] {
			results = append(results, record)
		}
	}

	return results, nil
}

func (p *ParquetWriter[T]) readAllFromFile() ([]T, error) {
	readerFile, err := os.Open(p.filename)
	if err != nil {
		return nil, fmt.Errorf("open file for reading: %w", err)
	}
	defer readerFile.Close()

	stat, err := readerFile.Stat()
	if err != nil {
		return nil, fmt.Errorf("stat file: %w", err)
	}
	if stat.Size() == 0 || stat.Size() < 12 {
		return []T{}, nil
	}

	pqReader, err := file.NewParquetReader(readerFile)
	if err != nil {
		return nil, fmt.Errorf("new parquet reader: %w", err)
	}
	defer pqReader.Close()

	arrowReader, err := pqarrow.NewFileReader(pqReader, pqarrow.ArrowReadProperties{}, memory.DefaultAllocator)
	if err != nil {
		return nil, fmt.Errorf("new arrow reader: %w", err)
	}

	ctx := context.Background()
	tbl, err := arrowReader.ReadTable(ctx)
	if err != nil {
		return nil, fmt.Errorf("read table: %w", err)
	}
	defer tbl.Release()

	if tbl.NumCols() < 2 {
		return []T{}, nil
	}

	results := make([]T, 0)
	timestampCol := tbl.Column(0)
	valueCol := tbl.Column(1)

	timestampChunks := timestampCol.Data().Chunks()
	valueChunks := valueCol.Data().Chunks()

	// Итерируемся по всем chunks в column
	for chunkIdx := 0; chunkIdx < len(timestampChunks); chunkIdx++ {
		timestampChunk := timestampChunks[chunkIdx].(*array.Int64)
		valueChunk := valueChunks[chunkIdx].(*array.Float64)

		for i := 0; i < timestampChunk.Len(); i++ {
			ts := timestampChunk.Value(i)
			val := valueChunk.Value(i)
			var record T
			switch any(record).(type) {
			case BPM:
				record = any(BPM{Timestamp: ts, BPM: val}).(T)
			case Uterus:
				record = any(Uterus{Timestamp: ts, Uterus: val}).(T)
			}
			results = append(results, record)
		}
	}

	return results, nil
}
