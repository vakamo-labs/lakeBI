# LakeBI

**BI that lives in your catalog.**

LakeBI is open-source business intelligence native to [Lakekeeper](https://github.com/lakekeeper/lakekeeper).
Semantic models and reports are governed Lakekeeper objects stored next to the
Iceberg tables they use. Queries run in the browser with DuckDB-WASM — there is
no BI server to deploy, scale or patch.

LakeBI runs in two places:

- **In the browser**, inside the Lakekeeper console (open source and Lakekeeper Plus).
- **As a native desktop app for macOS and Windows**, with a built-in AI agent and
  native DuckDB — same models, same reports, same Lakekeeper permissions.

> **Status: early development.** The foundation (validation core, schemas,
> architecture decisions) is in place; the viewer and builder are not yet usable.
> See the [roadmap](#roadmap).

## Why LakeBI

- **No BI server.** Reports run in the browser, inside the Lakekeeper console.
- **Governance is already right.** Lakekeeper permissions apply to every model,
  report and table. Opening a report never grants data access by itself — no
  second user or role system.
- **Open end to end.** Business logic in [Apache Ossie](https://github.com/apache/ossie)
  (incubating), data in [Apache Iceberg](https://iceberg.apache.org/), code under
  Apache 2.0. Nothing is locked into LakeBI.
- **Agent-ready without handing over keys.** AI agents connect through MCP (bring
  your own agent), or use the agent built into the desktop app, which keeps its key
  in the OS keychain or uses a local model. LakeBI never puts LLM keys in the browser.

## How it works

```
@lakebi/core (Rust → WASM)    validation, semantic compiler, view expansion
        ↑
@lakebi/ui (Vue 3)            portal, viewer, report builder, model editor
        ↑
Lakekeeper console            mounts LakeBI under /reports
Desktop app (macOS, Windows)  Tauri shell around @lakebi/ui + native DuckDB + agent
```

| Object | Stored as | Content |
|---|---|---|
| Semantic model | Lakekeeper generic table, `format: ossie` | Ossie YAML |
| Report | Lakekeeper generic table, `format: lakebi-report` | JSON, validated by [`schema/report.schema.json`](schema/report.schema.json) |
| Custom SQL source | Iceberg view | SELECT-only SQL, expanded by LakeBI |

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the
[architecture decisions](docs/decisions/).

## Repository layout

| Path | What |
|---|---|
| [`crates/lakebi-core`](crates/lakebi-core) | Rust core: YAML with source positions, Ossie and report validation |
| [`crates/lakebi-wasm`](crates/lakebi-wasm) | `wasm-bindgen` wrapper |
| [`packages/core`](packages/core) | `@lakebi/core` npm package (built from `lakebi-wasm`) |
| [`schema/`](schema) | Report JSON Schema; vendored Ossie spec and schema |
| [`testdata/`](testdata) | Upstream Ossie examples and compliance models |
| [`spikes/`](spikes) | Phase 0 feasibility spikes with results |
| [`docs/`](docs) | Vision, architecture, MVP scope, decisions |

## Using `@lakebi/core`

Each [GitHub release](https://github.com/vakamo-labs/lakeBI/releases) attaches an
npm tarball:

```sh
npm install https://github.com/vakamo-labs/lakeBI/releases/download/v<version>/lakebi-core-<version>.tgz
```

```js
import { initCore, validateOssie, validateReport } from '@lakebi/core';

await initCore();
const { model, diagnostics } = await validateOssie(yamlText);
// diagnostics: [{ severity: 'error' | 'warning', code, message, path, line?, col? }]
const ok = !diagnostics.some((d) => d.severity === 'error');
```

## Development

Requirements: Rust (version pinned in `rust-toolchain.toml`), Node 24,
[`just`](https://github.com/casey/just).

```sh
just install-tools   # wasm-bindgen CLI matching Cargo.lock
just test            # Rust tests, wasm build, JS tests
just reviewable      # format, lint, test, build — run before opening a PR
```

For local work against the Lakekeeper console, link the package:
`cd packages/core && npm link`, then `npm link @lakebi/core` in the consumer.

## Roadmap

| Phase | Content |
|---|---|
| 0 ✓ | Decisions, report JSON Schema, spikes |
| 1 | Lakekeeper support (storage, permissions, console integration) |
| 2 | Viewer and portal |
| 3 | Builder: reports and Ossie models |
| 4 | Local MCP server |
| 5 | Governance at scale, server-side execution |
| 6 | Native desktop app for macOS and Windows, with built-in agent |

See [docs/MVP.md](docs/MVP.md) for scope.

## Contributing

Contributions are welcome. Please sign the CLA when the bot asks on your first
pull request. Commits follow [Conventional Commits](https://www.conventionalcommits.org/);
releases are cut by release-please.

## License

[Apache License 2.0](LICENSE). Files under `schema/ossie/` and `testdata/ossie/`
are from Apache Ossie and keep their original license headers and NOTICE.
