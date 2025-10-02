FROM debian:trixie-slim AS builder

ARG DEBIAN_FRONTEND=noninteractive
ARG TARGETPLATFORM
ARG TARGETOS
ARG TARGETARCH
ARG TARGETVARIANT

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake pkg-config \
    protobuf-compiler protobuf-compiler-grpc \
    libprotobuf-dev libgrpc-dev libgrpc++-dev \
    libssl-dev zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/module1

COPY module1/CMakeLists.txt /app/module1/
COPY module1/src /app/module1/src
COPY module1/include /app/module1/include
COPY module1/config.json /app/module1/config.json
COPY proto /app/module1/proto

ENV LCT_EMBED_PROTO_ROOT=/app/module1/proto

RUN cmake -S . -B build && cmake --build build --target proto_gen_module1

RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build build --config Release -j$(nproc) \
    && strip build/module1

FROM --platform=$TARGETPLATFORM debian:trixie-slim AS runner

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    nano libstdc++6 libprotobuf32 libgrpc-dev libgrpc++-dev libssl3 zlib1g \
    && rm -rf /var/lib/apt/lists/*

#nano для конфига пока оставил 

WORKDIR /app/module1
COPY --from=builder /app/module1/build/module1 /app/module1/module1
COPY --from=builder /app/module1/config.json /app/module1/config.json

CMD ["./module1", "config.json"]