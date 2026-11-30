# LakeBI tasks (same names as console-components where they overlap)

# wasm-bindgen CLI must match the crate version in Cargo.lock
wasm_bindgen_version := `awk '/^name = "wasm-bindgen"$/{getline; gsub(/"/,"",$3); print $3}' Cargo.lock`

reviewable: format check-lint test build

install-tools:
    cargo install wasm-bindgen-cli --version {{wasm_bindgen_version}} --locked

format:
    cargo fmt --all

check-format:
    cargo fmt --all -- --check

check-lint:
    cargo clippy --workspace --all-targets -- -D warnings
    cargo clippy -p lakebi-wasm --target wasm32-unknown-unknown -- -D warnings

test-rust:
    cargo test --workspace

# builds @lakebi/core (wasm + JS glue) into packages/core/dist
build:
    ./scripts/build-core.sh

test-js: build
    cd packages/core && npm test

test: test-rust test-js

# npm tarball for the GitHub release (ADR-0030)
pack: build
    mkdir -p dist-release && cd packages/core && npm pack --pack-destination ../../dist-release
