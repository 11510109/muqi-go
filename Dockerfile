FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /app

# Build dependencies for the C++ web server and KataGo's CPU (Eigen) backend.
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake git curl ca-certificates \
    libeigen3-dev libzip-dev zlib1g-dev libssl-dev \
    && rm -rf /var/lib/apt/lists/*

# Build KataGo with a portable CPU backend. Free hosts generally do not expose GPUs.
RUN git clone --depth 1 --branch v1.19.0 https://github.com/lightvector/KataGo.git /tmp/KataGo \
    && cmake -S /tmp/KataGo/cpp -B /tmp/KataGo/cpp/build \
       -DUSE_BACKEND=EIGEN -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /tmp/KataGo/cpp/build --config Release -j2 \
    && install -m 0755 /tmp/KataGo/cpp/build/katago /usr/local/bin/katago \
    && rm -rf /tmp/KataGo

COPY . /app
RUN cmake -S /app -B /app/build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /app/build -j2 \
    && chmod +x /app/docker-entrypoint.sh

ENV KATAGO_BIN=/usr/local/bin/katago \
    KATAGO_CONFIG=/app/config/gtp.cfg \
    KATAGO_MODEL=/tmp/katago-model.bin.gz \
    PORT=10000

EXPOSE 10000
CMD ["/app/docker-entrypoint.sh"]
