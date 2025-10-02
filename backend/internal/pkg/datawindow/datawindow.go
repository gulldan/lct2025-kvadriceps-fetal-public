package datawindow

import (
	"time"
)

type DataWindow[T any] struct {
	data       []T
	maxSize    int           // Максимальное количество элементов
	windowSize time.Duration // Временное окно
}

func (dw *DataWindow[T]) Add(data T) {
	dw.data = append(dw.data, data)

	if len(dw.data) > dw.maxSize {
		dw.data = dw.data[len(dw.data)-dw.maxSize:]
	}
}

func (dw *DataWindow[T]) GetAllData() []T {
	result := make([]T, len(dw.data))
	copy(result, dw.data)
	return result
}

func (dw *DataWindow[T]) Flush() []T {
	data := dw.data
	dw.data = data[:0]
	return data
}
