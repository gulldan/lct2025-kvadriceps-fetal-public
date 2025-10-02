# embed

## Описание
Каталог `embed` предоставляет изолированный стенд для запуска всего
встроенного комплекса сервиса: эмулятора медицинского прибора (Module2),
клиента сбора данных (Module1) и gRPC-шлюза (Module3). README содержит
детальное руководство по подготовке окружения, загрузке датасетов и
управлению сценариями, чтобы быстро понять, как работает сервис и какие
компоненты в нём задействованы.

Module5 (ML‑инференс) поднимается вместе со стендом, принимает поток от Module1,
и каждые `--interval-sec` секунд публикует результаты в Module3, используя сервис
`InferenceCollector` (по умолчанию `module3:50052`).

## Требования к хосту
- `docker` и `docker compose`.
- `socat` (виртуальный последовательный порт для связи модулей).
- Для сборки/запуска arm64-образов на x86_64 хосте: `qemu-user-static` + зарегистрированные binfmt.

Пример для Arch Linux (`pacman`):
```
sudo pacman -S docker socat qemu-user-static
sudo systemctl enable --now docker
sudo systemctl restart systemd-binfmt
sudo docker run --rm --privileged tonistiigi/binfmt --install arm64
sudo systemctl restart docker
docker run --rm --platform linux/arm64 arm64v8/debian uname -m  # ожидаем aarch64
```

Пример для Debian/Ubuntu (`apt`):
```
sudo apt-get update
sudo apt-get install docker.io docker-compose-plugin socat qemu-user-static
sudo systemctl enable --now docker
sudo systemctl restart systemd-binfmt
sudo docker run --rm --privileged tonistiigi/binfmt --install arm64
sudo systemctl restart docker
docker run --rm --platform linux/arm64 arm64v8/debian uname -m  # ожидаем aarch64
```

## Подготовка данных
1. Перейдите в директорию `embed`.
2. Если нужен режим `wfdb`, скачайте датасет PhysioNet:
   ```
   wget -r -N -c -np https://physionet.org/files/ctu-uhb-ctgdb/1.0.0/
   ```
   Структура появится в `./physionet.org/...`.
3. Создайте каталог `./data` и распакуйте туда CSV-датасет хакатона. Пути без русских символов.

## Подготовка виртуального tty
`prepare_com.sh` создаёт линк `dev/virtual-tty` через `socat`. Запускайте его **до** `docker compose`, иначе вместо линка появится папка.
```
./prepare_com.sh
```
После остановки контейнеров можно завершить процесс `socat`, чтобы освободить PTY.

## Выбор сценария Module2
Module2 получает скрипт старта из `docker-compose.yml` (монтируется как `/app/start.sh`). По умолчанию используется `start_csv.sh`. Чтобы сменить сценарий, замените файл в `volumes`.
- `start_csv.sh` — чтение CSV из `./data`.
- `start_wfdb.sh` — чтение WFDB из `./physionet.org/...`.

Примеры команд внутри скриптов:
```
./module2 \
  --type csv \
  --file ./data \
  --folder 1 \
  --condition regular \
  --pty /dev/ttyS0 \
  --baud 1200 \
  --freq 0 \
  --repeat 1
```
```
./module2 \
  --type wfdb \
  --file ./physionet.org/files/ctu-uhb-ctgdb/1.0.0 \
  --folder 1001 \
  --pty /dev/ttyS0 \
  --baud 1200 \
  --freq 0 \
  --repeat 1
```
Поддерживаемые аргументы:
```
--type <csv|wfdb> --file <path> --folder <num> --pty <pty> --baud <baud> [--freq <Hz>] [--repeat 0|1] [--condition <hypoxia|regular>]
```
После изменения параметров обновите соответствующий скрипт.

## Запуск docker compose
1. `./prepare_com.sh`
2. `docker compose up --build` (можно добавить `-d` для фонового режима).
3. Module1 зависит от Module2 и Module5, а Module5 дополнительно шлёт результаты в Module3.
   Все три контейнера стартуют автоматически, адрес получателя можно изменить параметром
   `--collector` у `module5_server`.

### Мультиархитектурная сборка образов (amd64 + arm64)

Из каталога `embed/` можно собрать и запушить:
```
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t <registry>/<repo>/module2:latest \
  -f module2/Dockerfile \
  --push .

docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t <registry>/<repo>/module1:latest \
  -f module1/Dockerfile \
  --push .
```
Базовые образы Debian мультиархитектурные, поэтому Buildx соберёт слои отдельно для каждой платформы. Перед использованием убедитесь, что `qemu-user-static` и binfmt активны (см. раздел «Требования к хосту»).

## Дополнительно
- Backend для Module1 задаётся в `module1/config.json`.
- Для проверки эмуляции ARM: `docker run --rm --platform linux/arm64 arm64v8/debian uname -m`.
- После остановки контейнеров убедитесь, что процессы `socat` завершены, если они больше не нужны.
