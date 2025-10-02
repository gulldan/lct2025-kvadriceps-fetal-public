FROM debian:trixie-slim AS builder

ARG DEBIAN_FRONTEND=noninteractive
ARG ORT_VERSION=1.18.1
ARG TARGETARCH

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake wget ca-certificates tar pkg-config \
    libprotobuf-dev protobuf-compiler-grpc \
    libgrpc-dev libgrpc++-dev \
    libssl-dev zlib1g-dev \
    nlohmann-json3-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt

RUN case "${TARGETARCH}" in \
        amd64) ORT_ARCHIVE="onnxruntime-linux-x64-${ORT_VERSION}.tgz" ;; \
        arm64) ORT_ARCHIVE="onnxruntime-linux-aarch64-${ORT_VERSION}.tgz" ;; \
        *) echo "Unsupported architecture: ${TARGETARCH}" && exit 1 ;; \
    esac \
    && wget https://github.com/microsoft/onnxruntime/releases/download/v${ORT_VERSION}/${ORT_ARCHIVE} \
    && tar -xzf ${ORT_ARCHIVE} \
    && ORT_DIR="${ORT_ARCHIVE%.tgz}" \
    && mv "${ORT_DIR}" /opt/onnxruntime \
    && rm ${ORT_ARCHIVE}

WORKDIR /app
COPY ml-service/module5/ module5/
COPY embed/proto/ proto/

WORKDIR /app/module5

RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
    -DONNXRUNTIME_ROOT=/opt/onnxruntime \
    -DMODULE5_PROTO_DIR=/app/proto \
    && cmake --build build --config Release -j$(nproc)


FROM debian:trixie-slim AS runner

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    libstdc++6 libgomp1 \
    libprotobuf32 libgrpc-dev libgrpc++-dev libssl3 zlib1g \
    && rm -rf /var/lib/apt/lists/*

ENV LD_LIBRARY_PATH=/opt/onnxruntime/lib:${LD_LIBRARY_PATH}

WORKDIR /app/module5

COPY --from=builder /opt/onnxruntime /opt/onnxruntime
COPY --from=builder /app/module5/build/infer ./infer
COPY --from=builder /app/module5/build/module5_server ./module5_server
# Copy packaged models from the ml_files directory
COPY --from=builder /app/module5/ml_files ./ml_files

ENTRYPOINT ["./module5_server"]
CMD ["--manifest", "/app/module5/ml_files/patternnet_pack.json", "--minutes", "15", "--collector", "module3:50052"]
