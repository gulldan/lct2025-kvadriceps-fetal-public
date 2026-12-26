[English](README.md) · **Русский**

# FetalCare · прототип для работы с КТГ

На хакатоне «Лидеры цифровой трансформации» 2025 наша команда показала, как передать данные кардиотокографии (КТГ) от эмулятора прибора до панели в браузере. Платформа обрабатывает два сигнала — частоту сердечных сокращений плода и маточную активность. В проект входят шлюз на C++, сервис на Go, интерфейс на React и отдельный модуль анализа сигналов.

**Прототип предназначен только для инженерной демонстрации.** Используйте синтетические данные в изолированной среде. Не подключайте медицинское оборудование и не загружайте записи пациентов. Графики, уведомления и результаты анализа нельзя использовать для принятия клинических решений.

[Презентация](https://disk.yandex.ru/d/Ji9GDGFhGr_Wrw) · [Код панели мониторинга](frontend/src/features/monitoring/components/ClinicalDashboard.tsx) · [Архитектура](docs/tech-doc.md)

## Как увидеть два синтетических сигнала

Понадобятся Git и Bun. [Генератор сигналов](frontend/src/features/monitoring/data/mockDataset.ts) можно запустить отдельно. Для просмотра в терминале не нужны записи пациентов, последовательный порт, база данных или запущенные сервисы.

```bash
git clone https://github.com/gulldan/lct2025-kvadriceps-fetal-public.git
cd lct2025-kvadriceps-fetal-public
bun -e '
import { mockMonitoringDataset } from "./frontend/src/features/monitoring/data/mockDataset.ts"
for (const [channel, values] of Object.entries(mockMonitoringDataset)) {
  const peaks = Array.from({ length: 60 }, (_, i) =>
    Math.max(...values.slice(i * 240, (i + 1) * 240)))
  const low = Math.min(...peaks)
  const span = Math.max(1, Math.max(...peaks) - low)
  const plot = peaks.map(v => "▁▂▃▄▅▆▇█"[Math.round(7 * (v - low) / span)])
  console.log(channel, values.length, plot.join(""))
}
'
```

Ожидаются две строки, `fetalHeartRate` и `uterineContraction`, по **14 400 отсчётов** в каждой (60 минут с частотой 4 Гц). Каждый символ показывает максимум за минуту. У каждой строки своя шкала. Из-за случайного шума значения меняются при каждом запуске. Этот пример проверяет только генератор.

## Как сигнал попадает на экран

| Этап | Что посмотреть |
| --- | --- |
| Воспроизведение | [Эмулятор на C++](embed/module2/src/emulator.cpp) читает пару CSV-файлов или запись WFDB и передаёт отсчёты в последовательный порт. |
| Передача | [Шлюз](embed/module1/src/main.cpp) разбирает входящие данные и отправляет их на сервер потоком по gRPC. |
| Хранение | [Сервис на Go](backend/main.go) предоставляет HTTP API и хранит метаданные в SQLite. За историю сигналов отвечает [модуль работы с Parquet](backend/internal/pkg/parquet/parquet.go). |
| Отображение | [Клиент API](frontend/src/shared/api/bff.ts) связывает приложение с сервером. На панели видны оба сигнала и шкала событий. |
| Анализ | [Утилита на C++](ml-service/module4/ctg/src/runner.cpp) обрабатывает сохранённые записи. [Пример на Python](ml-service/module4/example.py) показывает, как изучить результаты. |

<details>
<summary>Как воспроизвести синтетические данные в Docker Compose</summary>

Используйте чистую копию репозитория на изолированной машине с Linux, Docker Compose, Bun и `socat`. Сначала проверьте [настройки развёртывания](devops/README.md) и [проброс портов](devops/docker-compose.yml). К опубликованным портам могут получить доступ с других машин. Держите стенд вне публичных сетей.

Для [воспроизведения CSV](embed/start_csv.sh) нужны две папки, которых нет в чистой копии. Из корня репозитория создайте пару синтетических записей. Команда не перезапишет существующие файлы. Сигналы создаются заново тем же генератором, что и в примере для терминала.

```bash
bun -e '
import { mkdirSync, writeFileSync } from "node:fs"
import { mockMonitoringDataset as d } from "./frontend/src/features/monitoring/data/mockDataset.ts"
for (const [name, values] of Object.entries({ bpm: d.fetalHeartRate, uterus: d.uterineContraction })) {
  const dir = "embed/data/regular/1/" + name
  mkdirSync(dir, { recursive: true })
  const rows = Array.from(values, (v, i) => [i / 4, v].join(","))
  writeFileSync(dir + "/synthetic.csv", rows.join("\n") + "\n", { flag: "wx" })
}
'
```

Следующие команды запускайте **из корня репозитория**. [Скрипт настройки порта](embed/prepare_com.sh) заменяет локальную ссылку `dev/virtual-tty` и запускает фоновый процесс `socat`. Используйте чистый каталог, где этот путь свободен.

```bash
sh embed/prepare_com.sh
docker compose -f devops/docker-compose.yml up --build
```

Проверьте панель по адресу `http://localhost:4173`. HTTP API доступен под префиксом `http://localhost:8080/api`, gRPC — на `localhost:3000`. Если графики пусты, проверьте обе папки с CSV и виртуальный порт, затем журналы эмулятора и шлюза. Пример в терминале не проверяет связь между сервисами.

Остановить сервисы можно командой `docker compose -f devops/docker-compose.yml down`. Процесс `socat` на хосте работает отдельно. Завершите только процесс, запущенный для этой демонстрации.

</details>

<details>
<summary>Как запускать отдельные компоненты при разработке</summary>

Остановите Compose и запускайте каждый блок в отдельном терминале из корня репозитория.

**Сервер.** В [описании модуля Go](backend/go.mod) указана версия Go 1.25.1. [Конфигурация](backend/internal/config/config.go) требует секрет для подписи JWT. Команда создаёт временное значение через OpenSSL для локального запуска.

```bash
cd backend
FHIR_JWT_SECRET="$(openssl rand -hex 32)" FHIR_HTTP_ADDR=127.0.0.1:8080 FHIR_GRPC_ADDR=127.0.0.1:3000 go run .
```

**Интерфейс.** [Сервер разработки](frontend/tools/dev.ts) по умолчанию использует порт 3000, который также нужен gRPC. Задайте другой порт и откройте `http://localhost:5173`. Для работы панели нужны данные с сервера. Пример в терминале работает независимо.

```bash
cd frontend
bun install --frozen-lockfile
PORT=5173 BFF_DEV_PROXY_ORIGIN=http://localhost:8080 bun run dev
```

Чтобы собрать интерфейс в отдельный исполняемый файл, выполните `bun run build:single` в папке `frontend/`, затем запустите `./dist/frontend-single`. Настройки API описаны в [инструкции к интерфейсу](frontend/README.md).

**Анализ сигналов.** В [Docker-образ](ml-service/module4/Dockerfile) попадает только сервер потоковой обработки. Для отдельной сборки `ctg_runner` проверьте [зависимости CMake](ml-service/module4/CMakeLists.txt) и [описание модуля](ml-service/README.md). Обратите внимание на C++20, Eigen, matio и пути к DSPFilters.

```bash
cd ml-service/module4
cmake -S . -B build -DMODULE4_BUILD_SERVER=OFF -DMODULE4_BUILD_RUNNER=ON
cmake --build build --target ctg_runner
```

Утилита ожидает совместимую запись в формате MAT. Созданные выше CSV предназначены для эмулятора. См. [настройку шлюза и эмулятора](embed/README.md) и [скрипт для формата WFDB](embed/start_wfdb.sh).

</details>

## Материалы проекта

[Руководство пользователя](docs/user-guide.md) · [Алгоритмы](docs/algo.md) · [Исследовательские ноутбуки](research/README.md)

Документы описывают прототип и эксперименты команды на хакатоне. Они не подтверждают клиническую пригодность системы.
