#!/usr/bin/env bash
# Builds @lakebi/core: lakebi-core → wasm32 → wasm-bindgen (web target) → packages/core/dist
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --release -p lakebi-wasm --target wasm32-unknown-unknown
wasm-bindgen target/wasm32-unknown-unknown/release/lakebi_wasm.wasm --target web --out-dir packages/core/dist --out-name lakebi_core
f=packages/core/dist/lakebi_core_bg.wasm
echo "@lakebi/core wasm: $(wc -c < "$f") bytes, $(gzip -c "$f" | wc -c) gzipped"
