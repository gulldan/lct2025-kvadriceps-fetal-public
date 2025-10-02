# Frontend

## Build / Run
- `bun run build` — создаёт статический релиз (`dist/index.html`, `dist/main.js`, `dist/staticAssets.ts`).
- `bun run build:server` — компилирует standalone бинарник `dist/frontend-server` (читает файлы из `dist`).
- `bun run build:single` — собирает статические файлы и встраивает их в бинарник `dist/frontend-single` (никаких внешних файлов).
- `bun run build:all` — `build` + `build:server`.
- `bun run dev` — локальная разработка. Сервер автоматически проксирует все запросы к REST API (`/api/**`) на backend (по умолчанию `http://localhost:8080/api`). При необходимости укажите базовый URL backend через `BFF_API_BASE_URL`.
- `bun test` — тесты.

### Конфигурация окружения
- `BFF_API_BASE_URL` — базовый URL BFF (например, `http://backend:8080/api`). Можно указывать без схемы (`backend:8080/api`), в этом случае автоматически будет использован `http://`. Используется как при сборке, так и в `bun run dev` (URL также определяет целевой backend для проксирования `/api/**`).

Переменные подхватываются как при локальной разработке (`bun run dev`), так и при сборке (`bun run build`).

## Docker
- `docker build -t frontend-single .`
- `docker run --rm -p 4173:4173 frontend-single`

### Мультиархитектурный билд (Orange Pi 5)
Bun/Dockerfile уже мультиархитектурные. Для push сразу на amd64+arm64 (вкл. Orange Pi 5) используйте buildx:
```
docker buildx create --use --name frontend-builder
# первый раз: docker run --rm --privileged tonistiigi/binfmt --install arm64

docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t <registry>/frontend-single:latest \
  --push .
```
На самом Orange Pi 5 можно собрать локально: `docker build -t frontend-single .`.

### Что внутри Dockerfile
1. `builder`-этап (`oven/bun:1`): ставим зависимости, выполняем `bun run build:single`, получаем бинарь `frontend-single`.
2. `distroless`-этап (`gcr.io/distroless/cc-debian12`): кладём только бинарь и выставляем `PORT`.

**Зачем distroless:**
- Минимальный размер и поверхность атаки (нет shell, package manager).
- Быстрый старт и низкое потребление памяти — важно для Orange Pi 5.
- Подходит для read-only систем.

## Архитектура сервиса
- UI — SPA, собранная Bun’ом в `dist/main.js`.
- `build:single` упаковывает HTML/CSS/JS в `staticAssets.ts` и генерирует бинарник (`frontend-single` = Bun runtime + assets).
- Бинарь поднимает HTTP-сервер на `PORT` (4173 по умолчанию) и отдаёт файлы из памяти, fallback на `index.html` для SPA-маршрутов.
- JS-клиент внутри бинаря подключается к BFF и получает realtime-данные так же, как в обычном режиме.

Такой подход минимизирует зависимость от файловой системы и ускоряет запуск на слабом железе (Orange Pi 5 и т.д.).

## Ссылки
- Исходный хакатон: https://i.moscow/lct/hackatons/d57e77310ea84841a9a9bced9c89abcf/ru/