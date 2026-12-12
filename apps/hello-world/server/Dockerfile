# syntax=docker/dockerfile:1
# Multi-stage build: compile the release binary, then ship it on a small non-root runtime image.
FROM rust:1-bookworm AS build
WORKDIR /src
# Fail and retry slow crate downloads instead of hanging.
ENV CARGO_HTTP_TIMEOUT=60 CARGO_NET_RETRY=10 CARGO_HTTP_MULTIPLEXING=false
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY src ./src
# Cache the crate registry and build output between builds (BuildKit cache mounts).
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked && cp target/release/hello-world-server /hello-world-server

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /hello-world-server /usr/local/bin/hello-world-server
ENV BIND_ADDR=0.0.0.0:8080
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/usr/local/bin/hello-world-server"]
