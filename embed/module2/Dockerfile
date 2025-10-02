ARG TARGETPLATFORM
FROM --platform=$TARGETPLATFORM debian:trixie-slim AS builder

ARG DEBIAN_FRONTEND=noninteractive
ARG TARGETOS
ARG TARGETARCH
ARG TARGETVARIANT

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake git curl pkg-config ca-certificates \
    libncurses5-dev libcurl4-openssl-dev socat \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN git clone https://github.com/bemoody/wfdb.git wfdb_src
WORKDIR /app/wfdb_src
RUN ./configure --prefix=/usr/local && make -j$(nproc) && make install

ENV WFDB_INCLUDE_DIR=/usr/local/include
ENV WFDB_LIB_DIR=/usr/local/lib

WORKDIR /app/module2
COPY module2/CMakeLists.txt .
COPY module2/include ./include
COPY module2/src ./src

RUN mkdir build && cd build && cmake .. -DCMAKE_BUILD_TYPE=Release \
    -DWFDB_INCLUDE_DIR=$WFDB_INCLUDE_DIR \
    -DWFDB_LIB_DIR=$WFDB_LIB_DIR && \
    cmake --build . -j$(nproc)

FROM --platform=$TARGETPLATFORM debian:trixie-slim AS runner

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    libstdc++6 socat libcurl4 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/module2

COPY --from=builder /app/module2/build/module2 ./module2
COPY --from=builder /usr/local/lib /usr/local/lib
COPY --from=builder /usr/local/include /usr/local/include

VOLUME ["/dev/ttyS0", "/app/data", "/app/physionet.org"]

CMD ["sh"]
