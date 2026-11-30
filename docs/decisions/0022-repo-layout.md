# ADR-0022: One repo, one core crate

Status: accepted (2026-11-30)

## Context
Keep it simple: split only when needed.

## Decision
vakamo-labs/lakeBI with crates/lakebi-core, crates/lakebi-wasm, packages/ui, schema, testdata, e2e, docs. No agent crate until phase 4.

## Consequences
Core crate may be split later if it grows.
