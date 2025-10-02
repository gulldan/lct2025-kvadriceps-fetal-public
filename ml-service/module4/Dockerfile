FROM debian:trixie-slim AS builder

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        build-essential \
        cmake \
        git \
        wget \
        unzip \
        pkg-config \
        ca-certificates \
        libeigen3-dev \
        nlohmann-json3-dev \
        libmatio-dev \
        protobuf-compiler \
        protobuf-compiler-grpc \
        libprotobuf-dev \
        libprotobuf-c++-dev \
        libgrpc-dev \
        libgrpc++-dev \
        python3 \
        python3-pip \
    && rm -rf /var/lib/apt/lists/*

RUN git clone https://github.com/vinniefalco/DSPFilters.git /app/third_party/DSPFilters && \
    mkdir -p /app/third_party/DSPFilters/include && \
    cp -r /app/third_party/DSPFilters/shared/DSPFilters/include/DspFilters /app/third_party/DSPFilters/include/ || true && \
    if [ -d /app/third_party/DSPFilters/include/DspFilters ]; then ln -s /app/third_party/DSPFilters/include/DspFilters /app/third_party/DSPFilters/include/DSPFilters || true; fi

RUN git clone https://github.com/ami-iit/matio-cpp.git /tmp/matio-cpp && \
    mkdir -p /tmp/matio-cpp/build && \
    cd /tmp/matio-cpp/build && \
    cmake .. && make -j"$(nproc)" && make install && ldconfig && \
    rm -rf /tmp/matio-cpp

WORKDIR /app
COPY . .

WORKDIR /app/ml-service/module4
RUN mkdir -p build

WORKDIR /app/ml-service/module4/build
RUN cmake .. \
        -DMODULE4_BUILD_RUNNER=OFF \
        -DMODULE4_BUILD_SERVER=ON \
        -DMODULE4_PROTO_DIR=/app/embed/proto \
        -DgRPC_DIR=/usr/lib/x86_64-linux-gnu/cmake/grpc \
        -DProtobuf_DIR=/usr/lib/x86_64-linux-gnu/cmake/protobuf \
        -DCMAKE_PREFIX_PATH="/usr/lib/x86_64-linux-gnu/cmake" \
    && make -j"$(nproc)" module4_server

FROM debian:trixie-slim AS runner

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates \
        libstdc++6 \
        libgomp1 \
        libmatio-dev \
        libgrpc-dev \
        libgrpc++-dev \
        libprotobuf-dev \
        libprotobuf-c++-dev \
        python3 \
        python3-pip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/module4

COPY --from=builder /app/ml-service/module4/build/module4_server ./module4_server

ENTRYPOINT ["./module4_server"]
CMD ["--window-minutes", "2", "--interval-sec", "60", "--port", "50053"]
