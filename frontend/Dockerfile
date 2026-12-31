FROM scratch AS wasm-pack-amd64
ADD --checksum=sha256:2de6f571dc0dcaa5e141930310b2ac63be16d93712f74897c110399a16203adf \
    https://github.com/wasm-bindgen/wasm-pack/releases/download/v0.15.2/wasm-pack-v0.15.2-x86_64-unknown-linux-musl.tar.gz /tool.tar.gz

FROM scratch AS wasm-pack-arm64
ADD --checksum=sha256:67add01f837e0f1596606dd03aa7ff923dbc66abc2504ae2b480c31d6702307a \
    https://github.com/wasm-bindgen/wasm-pack/releases/download/v0.15.2/wasm-pack-v0.15.2-aarch64-unknown-linux-musl.tar.gz /tool.tar.gz

FROM wasm-pack-${BUILDARCH} AS wasm-pack

# Static assets are identical for both runtime architectures.
FROM --platform=$BUILDPLATFORM rust:1.100.1-slim-trixie AS routing-builder
WORKDIR /frontend/wasm/fast_paths_wasm
RUN rustup target add wasm32-unknown-unknown
RUN --mount=type=bind,from=wasm-pack,target=/tools \
    tar -xzf /tools/tool.tar.gz -C /usr/local/bin --strip-components=1 --wildcards '*/wasm-pack'
COPY wasm/fast_paths_wasm/Cargo.* ./
COPY wasm/fast_paths_wasm/src/ src/
RUN wasm-pack build --target web --out-dir /routing-output --out-name fast_paths_wasm --locked

FROM --platform=$BUILDPLATFORM rust:1.100.1-slim-trixie AS graph-builder
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /frontend/wasm/fast_paths_wasm
COPY wasm/fast_paths_wasm/Cargo.* ./
COPY wasm/fast_paths_wasm/src/ src/
COPY wasm/fast_paths_wasm/examples/ examples/
COPY scripts/prepare-routing.py /frontend/scripts/prepare-routing.py
RUN python3 /frontend/scripts/prepare-routing.py

FROM --platform=$BUILDPLATFORM oven/bun:1.4.2-alpine AS builder
WORKDIR /app
COPY package.json bun.lock ./
COPY patches/ ./patches/
RUN bun install --frozen-lockfile
COPY index.html tsconfig.json vite.config.js ./
COPY src/ src/
COPY public/ public/
RUN bun run build

FROM caddy:2.11.6-alpine
COPY --from=builder /app/dist /usr/share/caddy
COPY --from=routing-builder /routing-output /usr/share/caddy/wasm
COPY --from=graph-builder /frontend/public/graphs /usr/share/caddy/graphs
COPY Caddyfile /etc/caddy/Caddyfile
