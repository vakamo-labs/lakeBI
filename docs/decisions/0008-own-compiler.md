# ADR-0008: Own Rust semantic compiler, DuckDB SQL output

Status: accepted (2026-11-30)

## Context
The DuckDB ossie extension (0.3.0, MIT) refuses multi-grain and window metrics, so covers only patterns 1–3, and emits INNER joins only.

## Decision
Own compiler in lakebi-core, DuckDB SQL only, native and WASM. The extension is a test oracle for patterns 1–3. No dialect abstraction until phase 5.

## Consequences
We own all compiler correctness and golden tests.
