# ADR-0032: The core is Rust, the UI is Vue

Status: accepted (2026-12-02)

## Context
LakeBI has logic that must give the same answer wherever it runs:

- validating Ossie models and reports, with line and column for every problem;
- compiling a question (metrics × dimensions × filters) into DuckDB SQL;
- expanding SQL views and applying JSON Patch edits.

This logic runs in more than one place. Today it runs in the browser (the builder
and viewer). Later it runs in the MCP server for agents (phase 4), the desktop
app (phase 6) and in CI, where a model can be checked before it is merged.
If the browser and an agent compiled the same question to different SQL,
they would show different numbers.

## Decision
The logic lives in one Rust crate, `lakebi-core`, built for native targets and
for WebAssembly (`lakebi-wasm` → `@lakebi/core`). Everything a user sees is
Vue (`@lakebi/ui`) and calls the core.

Why Rust:

- **One implementation for every target.** The browser loads it as WebAssembly;
  the MCP server, desktop app and command-line tool link it natively. A TypeScript
  core would need Node on every native target, or a second implementation.
- **It is a compiler.** Parsing, type checks and rewriting expression trees
  ([ADR-0009](0009-expression-parsing.md)) suit Rust's types and pattern matching.
  Golden tests pin the generated SQL ([ADR-0008](0008-own-compiler.md)).
- **Same language as Lakekeeper.** The catalog server can reuse the crate, for
  example to validate a model when it is saved.
- **Fast with no JavaScript dependencies.** The builder recompiles on every edit;
  that stays quick as models grow.

## Consequences
- An extra build step: the WebAssembly package is built from the crate
  (`just build`), and `@lakebi/core` is released before the packages that use it
  ([ADR-0030](0030-core-distribution.md)).
- Changing validation or compilation needs Rust; most UI work does not.
- The core has no file system, network or threads, so the same code runs in the
  browser. Callers pass data in and get results back.
