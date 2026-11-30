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

# @lakebi/ui: typecheck, unit tests, library build
test-ui: build
    cd packages/ui && npm run typecheck && npm test && npm run build

# viewer end-to-end tests (dev harness on DuckDB-WASM, Chromium)
e2e-ui: build
    cd packages/ui && npx playwright test

# dev harness: the viewer on DuckDB-WASM with the golden shop data (http://localhost:5199)
dev-ui: build
    cd packages/ui && npm run dev

test: test-rust test-js test-ui

# npm tarball for the GitHub release (ADR-0030)
pack: build
    mkdir -p dist-release && cd packages/core && npm pack --pack-destination ../../dist-release
    cd packages/ui && npm run build && npm pack --pack-destination ../../dist-release
