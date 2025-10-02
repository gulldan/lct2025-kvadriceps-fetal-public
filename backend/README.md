# Fetal Care Backend

Бэкенд-сервис для системы мониторинга состояния плода. Сервис предоставляет REST API для доступа к данным пациенток и результатам КТГ, а также gRPC-интерфейс для приёма данных с фетальных мониторов в реальном времени.

## Архитектура

Сервис написан на Go и следует стандартной структуре проекта.

-   `main.go`: Точка входа в приложение. Инициализирует и запускает HTTP и gRPC серверы, а также базу данных.
-   `internal/`: Основная логика приложения.
    -   `controller/`: Бизнес-логика. Обрабатывает данные, полученные от gRPC, и сохраняет их в Parquet-файлы. Предоставляет методы для получения данных.
    -   `transport/`: Обработчики HTTP и gRPC запросов.
        -   `http/`: REST API хендлеры.
        -   `grpc/`: gRPC хендлеры для приёма данных с устройств.
    -   `repository/`: Работа с базой данных (SQLite).
    -   `pkg/`: Вспомогательные пакеты, например, для работы с Parquet.
-   `proto/`: Protobuf-схемы для gRPC.
-   `tools/`: Скрипты и утилиты для кодогенерации.
-   `Makefile`: Автоматизация сборки, генерации кода и установки зависимостей.
-   `go.mod`, `go.sum`: Управление зависимостями проекта.

## Настройка и запуск

### 1. Установка зависимостей

Для работы проекта необходимы Go (версии 1.25.1 или новее), protoc и другие утилиты. `Makefile` автоматизирует их установку.
Если на рабочей машине установлен более старый Go, установите современный тулчейн командой `go env -w GOTOOLCHAIN=go1.25.1` перед запуском make-целей.

```bash
# Установка всех необходимых инструментов (protoc, go-plugins)
make install-tools
```

### 2. Генерация кода

Проект использует gRPC. Перед первым запуском необходимо сгенерировать Go-код из `.proto` файлов.

```bash
# Генерация gRPC кода
make generate
```

### 3. Конфигурация

Производственная конфигурация управляется через переменные окружения. Пример
файла настроек: [`config.example.env`](./config.example.env).

Ключевые параметры:

-   `FHIR_DB_PATH` — путь к SQLite базе данных (по умолчанию `./fetalcare.db`).
-   `FHIR_HTTP_ADDR` — адрес HTTP сервера (по умолчанию `:8080`).
-   `FHIR_GRPC_ADDR` — адрес gRPC сервера.
-   `FHIR_JWT_SECRET` — секрет подписи JWT токенов (обязательный параметр).
-   Таймауты HTTP и сервиса (`FHIR_HTTP_*_TIMEOUT`, `FHIR_SERVICE_TIMEOUT`).

### 4. Запуск сервиса

После установки зависимостей и подготовки конфигурации запустите приложение.

```bash
FHIR_JWT_SECRET=change-me go run ./...
```

-   HTTP-сервер (REST + FHIR) будет доступен по адресу `http://localhost:8080`.
-   gRPC-сервер будет слушать порт `3000`.

### 4. Билд сервиса в Docker

docker build . -t fetal-backend 

## API Хендлеры

### HTTP API (REST)

-   `GET /api/archives`: Поиск архивных записей. Принимает query-параметры `patient_id`, `from`, `to`.
-   `GET /api/patient/{id}`: Получение профиля пациентки по её ID.
-   `GET /api/patient/{id}/admission`: Получение информации о последнем приёме пациентки.
-   `GET /api/patient/{id}/monitor`: Получение последних данных с фетального монитора (ЧСС и сокращения матки).
-   `GET /api/patient/{id}/ctg/{caseId}`: Получение записи КТГ по ID пациентки и ID случая.
-   `GET /api/patient/{id}/ctg`: Получение последней записи КТГ для пациентки.

### gRPC API

Сервис реализует `FetalStream` для приёма данных с устройств.

-   `Handshake(HandshakeRequest) returns (HandshakeResponse)`: Устанавливает соединение с устройством, передавая его ID и частоту дискретизации.
-   `SendSamples(stream Sample) returns (Ack)`: Клиент-стриминг RPC для отправки данных (ЧСС или сокращения матки) на сервер. Сервер собирает данные и сохраняет их в Parquet-файлы.

### FHIR API

Сервис реализует подмножество стандарта [HL7 FHIR R4](https://www.hl7.org/fhir/)
для интеграции с МИС:

-   Поддерживаемые ресурсы: `Patient`, `Encounter`, `Observation`.
-   CRUD-операции по спецификации REST FHIR: `POST /fhir/{resourceType}`,
    `GET /fhir/{resourceType}/{id}`, `PUT /fhir/{resourceType}/{id}`,
    `DELETE /fhir/{resourceType}/{id}`.
-   Поиск и фильтрация: `GET /fhir/{resourceType}?name=...&_count=...&_page=...`
    и ресурс-специфичные параметры (`identifier`, `subject`, `status`).
-   Ответы сериализуются в `application/fhir+json`; ошибки — в формате
    `OperationOutcome`.
-   Для доступа необходим JWT токен с областью `fhir` (см. `internal/auth`).

Документация OpenAPI: [`docs/fhir-openapi.yaml`](./docs/fhir-openapi.yaml).

### FHIR HTTP клиент

Для интеграции с внешними медицинскими системами реализован пакет `internal/fhir/client`,
использующий стандартную библиотеку Go. Клиент умеет выполнять CRUD и поисковые операции,
обрабатывает ошибки в формате `OperationOutcome` и поддерживает установку JWT/Bearer токена.

Пример использования:

```go
import (
    "context"

    "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir"
    fhirclient "github.com/gulldan/lct2025-kvadriceps-fetal/backend/internal/fhir/client"
)

func syncPatient(ctx context.Context) error {
    client := fhirclient.New("https://mis.example.com", fhirclient.WithStaticBearer("token"))

    patient := map[string]any{
        "resourceType": "Patient",
        "name": []map[string]any{{"family": "Doe", "given": []string{"Jane"}}},
        "birthDate": "1992-12-10",
    }

    _, err := client.Create(ctx, fhir.ResourceTypePatient, patient)
    return err
}
```

Интеграционные тесты пакета (`internal/fhir/client/client_test.go`) поднимают полноценный REST
сервер и проверяют полный цикл `Create/Read/Update/Delete`, а также обработку ошибок и установку
авторизационных заголовков.

### Тестирование и эксплуатация

-   Модульные и интеграционные тесты: `go test ./...`.
-   Логирование: `zerolog` с выводом в stdout.
-   Оптимизация под production: таймауты HTTP, ускоренная сериализация JSON,
    ограничение размера тела запроса, безопасное завершение сервера.
