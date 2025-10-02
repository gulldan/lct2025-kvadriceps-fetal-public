# syntax=docker/dockerfile:1.7-labs

FROM oven/bun:1 AS builder
WORKDIR /app

# Install dependencies first (better cache reuse)
COPY bun.lock package.json bunfig.toml biome.json tsconfig.json ./
COPY tools ./tools
COPY src ./src
COPY public ./public
COPY tailwind.config.js ./

RUN bun install --frozen-lockfile

# Produce standalone binary with embedded assets
RUN bun run build:single

FROM gcr.io/distroless/cc-debian12
ENV PORT=4173

COPY --from=builder /app/dist/frontend-single /frontend

EXPOSE 4173
ENTRYPOINT ["/frontend"]
