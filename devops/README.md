# devops

Сервисная обвязка для локального стенда:
- `docker-compose.yml` поднимает четыре контейнера: `backend`, `frontend`, `ml-service` (C++ анализатор CTG) и `embed-module2` (эмулятор прибора). Архитектура задаётся переменной `LCT_PLATFORM`.
- Окружение разбито по сервисам в `env/*.env`; для embed есть общий файл и overrides.
- `backend` собирается из Go-бинарника, хранит данные в volume `backend_data`.
- `frontend` — Bun build, отдаёт статический single-binary сервер.
- `ml-service` строится через CMake и требует мат-файлы; по умолчанию запускает `ctg_runner` (нужен аргумент файла).
- `embed-module2` тянет WFDB, общается через псевдо-tty из `embed/dev/virtual-tty` и монтирует датасеты из `embed/data` и `embed/physionet.org`.

Запуск: `docker compose up --build` из этой директории. Среда предполагает, что перед стартом подготовлены виртуальный tty (`embed/prepare_com.sh`), данные и свободен порт `8080` на хосте.
