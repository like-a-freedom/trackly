FROM --platform=$BUILDPLATFORM rust:1.100.1-slim-trixie AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends \
    musl-tools musl-dev clang llvm perl cmake libc6-dev pkg-config \
    gcc-x86-64-linux-gnu gcc-aarch64-linux-gnu g++-aarch64-linux-gnu libc++-dev \
    && rm -rf /var/lib/apt/lists/*
ENV MIMALLOC_DEFINES=MI_PROFILE=0
WORKDIR /app

FROM toolchain AS build-amd64
ENV CARGO_BUILD_TARGET=x86_64-unknown-linux-musl \
    CC_x86_64_unknown_linux_musl=clang \
    CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS="-Clink-self-contained=yes -Clinker=rust-lld"

FROM toolchain AS build-arm64
ENV CARGO_BUILD_TARGET=aarch64-unknown-linux-musl \
    CC_aarch64_unknown_linux_musl=clang AR_aarch64_unknown_linux_musl=llvm-ar \
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_RUSTFLAGS="-Clink-self-contained=yes -Clinker=rust-lld" \
    CXXFLAGS=-stdlib=libc++ CXX=clang++

FROM build-${TARGETARCH} AS builder
RUN rustup target add "$CARGO_BUILD_TARGET"
# Cross GCC only recommends its target headers, but clang needs them for ring.
ARG BUILDARCH TARGETARCH
RUN if [ "$BUILDARCH" != "$TARGETARCH" ]; then \
      apt-get update && apt-get install -y --no-install-recommends "libc6-dev-${TARGETARCH}-cross" \
      && rm -rf /var/lib/apt/lists/*; \
    fi
# Keep compiled dependencies in a layer exported by BuildKit's GHA cache.
# Discard the empty crate before copying real sources, regardless of mtimes.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && touch src/lib.rs \
    && cargo build --locked --release --lib \
    && cargo clean --release -p backend \
    && rm src/lib.rs
COPY build.rs ./
COPY migrations/ migrations/
COPY src/ src/
RUN cargo build --locked --release --bin backend \
    && mv "target/$CARGO_BUILD_TARGET/release/backend" /app/backend

FROM gcr.io/distroless/cc-debian13
COPY --from=builder /app/backend /app/backend
COPY migrations /app/migrations
EXPOSE 8080
USER 1000:1000
ENTRYPOINT ["/app/backend"]
