# LakeBI — Architecture

Status: agreed in the phase 0 interview (2026-11-30). Decisions are in
[`decisions/`](decisions/).

## Components

```
@lakebi/core (Rust → WASM)       no JS dependencies
        ↑
console-components (LoQE, theme, shared UI)      Apache 2.0
        ↑
@lakebi/ui (Vue 3 + Vuetify) ──uses── @lakebi/core
        ↑
console / console-plus           mount @lakebi/ui under /reports
```

Rule: `console-components` never depends on `@lakebi/ui` ([ADR-0014](decisions/0014-loqe-reuse-and-dependency-direction.md)).

### 1. `lakebi-core` (Rust crate)
One crate, compiled to native and `wasm32-unknown-unknown` (CI builds wasm32 on
every commit). No direct fs/network/threads.
Why Rust: one implementation for the browser, MCP server, desktop app and CI
([ADR-0032](decisions/0032-rust-core.md)).
- Ossie 0.3.0.dev0 parsing and validation.
- Expression parsing with `sqlparser-rs` (`expression.sql` = OSSIE_SQL_2026; `ANSI_SQL` dialect entries).
- Semantic compiler: metrics × dimensions × filters → DuckDB SQL (patterns 1–8).
- Report JSON Schema validation, layout validation (bounds, min sizes).
- JSON Patch (RFC 6902) apply + validate.
- Scan-size estimate by parsing Iceberg manifests (Avro).
- SQL view expansion: SELECT-only check, table-name rewrite to LoQE's catalog alias.

`lakebi-wasm` is a thin `wasm-bindgen` wrapper published as `@lakebi/core`.

### 2. `@lakebi/ui` (Vue 3 + Vuetify)
Portal, viewer, report builder, model editor, chart rendering. Mounted only inside
the Lakekeeper console (both open-source console and Plus). No standalone web app;
"standalone" means the desktop app (phase 6).
- Charts: Apache ECharts via `vue-echarts`, driven by LakeBI's own visual spec.
- Canvas: own thin drag/resize/snap/guides/multi-select implementation; CSS-transform zoom ([ADR-0017](decisions/0017-canvas-layout.md)).
- Model editor: ER diagram on `@xyflow/vue`; YAML tab with comment-preserving editing (JS `yaml` library).

### 3. Later components
- `lakebi-mcp` (phase 4): local stdio binary, native DuckDB, reuses `lakebi-core`.
- Remote MCP service (phase 5), together with server-side execution.
- Desktop app (phase 6): Tauri, native agent, deep-link handoff from web.

## Storage in Lakekeeper (generic tables)

Lakekeeper 0.15.2 generic tables: create / list / load (vended creds) / drop /
rename; `format` is a free string; **no update endpoint** (properties frozen after
create). LakeBI needs **no Lakekeeper change** for the MVP.

| Object | `format` | Content |
|---|---|---|
| Semantic model | `ossie` | Ossie YAML, always valid Ossie; LakeBI extension section for BI metadata |
| Report | `lakebi-report` | JSON, validated by `schema/report.schema.json` |
| Geo layer | `lakebi-geo` | GeoJSON uploaded by users |

Custom-SQL sources are Iceberg **views** created via the REST createView call (`duckdb` representation) and expanded by LakeBI, since LoQE's DuckDB 1.5 cannot read views ([ADR-0012](decisions/0012-report-sources.md), [ADR-0029](decisions/0029-duckdb-1-5.md)).

### Versioned files ([ADR-0013](decisions/0013-storage-and-versioning.md))
```
<base_location>/
├── v1.json … vN.json   immutable
└── current.json        { "version": N, "file": "vN.json" }
```
Save: read `current.json` (ETag) → write `vN+1` with `If-None-Match: *` →
write `current.json` with `If-Match: <ETag>` (GCS: `x-goog-if-generation-match`).
Failure → "someone else saved: reload or overwrite". Ceph RGW and other stores
without reliable conditional writes → plain overwrite.
Version metadata (Ossie spec version, `schemaVersion`) lives inside the files.
Browser writes use vended credentials (`write_data`) and need bucket CORS
exposing `ETag`.

### References
- Report → source by UUID (model or view). Model → geo layer by UUID.
- Dependency chain: report → model/view → tables (and → geo layer).

## Access rules
All enforced by Lakekeeper; LakeBI has no users, roles or sharing.
- View report = read on report + read on its sources and underlying tables.
  Visuals whose source the user cannot read show "no access".
- Edit = write on report. Create = create in namespace.
- Opening a report never grants data access by itself.
- Auth: the console's OIDC token, same provider as Lakekeeper.

## Report sources
A report has one or more **sources**; each visual references one.
- **Ossie model** — governed; all metric patterns.
- **SQL Iceberg view** — "Unmanaged SQL" badge; LakeBI loads the view's SQL via
  REST, checks `SELECT` only, rewrites table names, runs it as a subquery; nested
  views refused; simple aggregations on top; filters on output columns.

Cross-filtering: within a source always; across sources only via
(a) shared physical table/column (conformed dimension, auto-detected by table UUID)
or (b) explicit "linked fields" in the report. Otherwise the visual shows an
"ignores selection" icon.

## Execution (browser)
`ExecutionBackend` interface; MVP implementation = LoQE (DuckDB-WASM) from
`console-components`.

**Live compilation:** every view/filter/drill action → `lakebi-core` compiles the
semantic query to DuckDB SQL → LoQE runs it. No generated Iceberg views.

**Import cache** (OPFS), keyed by table + column set + Iceberg snapshot ID:

| Action | Effect |
|---|---|
| Filter / slicer / drill / cross-filter / sort | new SQL on cached data |
| New column needed | load that table's missing columns |
| Model changed | load only new tables/columns |
| New snapshot | reload that table (after user confirms) |

**Scan estimate** before running: lakebi-core parses the Iceberg manifests (Avro),
prunes data files by the query's filters, sums needed column sizes.
- ≤ 200 MB → import and cache
- 200 MB – 5 GB → push down (remote reads)
- > 5 GB → "This query will download ~X GB. Continue?"

Thresholds are LoQE DuckDB settings (local, per browser; `duckdbSettings` store),
also reachable from the LakeBI menu. LakeBI-only settings in the same dialog:
snapshot check interval (5 min), default page size.

**Freshness:** snapshot IDs checked on open and every 5 min (must bypass
`loadTable` ETag/304 caching). New data → "refresh" chip; never auto-refresh.

Limitation: LoQE uses vended STS credentials client-side until LakeRunner exists
(phase 5). Tables with masking require server-side execution (phase 5).

## Semantic compiler
- Own Rust compiler, DuckDB SQL output only. No dialect layer until phase 5.
- Grains, joins and report calculations: [ADR-0031](decisions/0031-compiler-semantics.md).
  Each aggregate runs at its base dataset's grain; facts with conformed dimensions are
  aggregated separately and joined on the dimensions.
- MVP patterns: aggregates, filtered measures, ratios, percent of total,
  filter-ignoring measures, time comparisons (marked time dimension, no generated
  calendar), running totals, rank/top N.
- Refused loudly: multi-fact queries (fan-out), unsupported dialects, window
  functions inside measure definitions, subqueries in expressions.
- DuckDB `ossie` community extension (0.3.0, MIT) used as a test oracle for
  patterns 1–3, not at runtime (it refuses multi-grain and window metrics).
- Numbers never come from an LLM.

## Report JSON (outline)
```json
{
  "schemaVersion": 1,
  "name": "Sales overview",
  "description": "…",
  "sources": [{ "id": "sales", "model": "<uuid>" }, { "id": "top", "view": "<uuid>" }],
  "links": [{ "a": "sales:customers.country", "b": "hr:employees.office_country" }],
  "filters": [{ "source": "sales", "field": "orders.order_date", "op": "relative", "value": { "last": 12, "unit": "month" } }],
  "pages": [{
    "id": "p1", "name": "Overview", "size": { "w": 1280, "h": 720 }, "filters": [],
    "visuals": [{
      "id": "v1", "type": "bar", "source": "sales",
      "position": { "x": 16, "y": 16, "w": 600, "h": 320 },
      "encoding": { "category": "customers.country", "value": ["revenue"], "stack": "none" },
      "filters": [],
      "sort": { "by": "revenue", "dir": "desc" }, "limit": 20,
      "format": { "title": "Revenue by country", "legend": true },
      "interactions": { "crossFilter": true }
    }, {
      "id": "v2", "type": "slicer", "source": "sales",
      "encoding": { "field": "customers.country", "mode": "list", "multi": true,
                    "default": { "field": "customers.country", "op": "in", "values": ["DE"] } }
    }]
  }]
}
```
- **No stored `query`.** The compiler derives metrics/dimensions/filters from
  `encoding` + filters, so they cannot disagree ([ADR-0026](decisions/0026-visual-encodings.md)).
- **Filters** ([ADR-0025](decisions/0025-filters.md)): `{field, op, values}`, `{metric, op, value}`
  (HAVING), `relative` dates, `topN`, OR within one field via `any`. Levels report → page →
  visual, ANDed. Author slicer selections saved as `default`; viewer selections reset on open.
- **Formats** follow the browser locale via `Intl`; reports may override ([ADR-0027](decisions/0027-i18n.md)).

The full schema is a phase 0 deliverable: `schema/report.schema.json`.

## Ossie LakeBI extension
Core first: `dimension.is_time`, `description`, `ai_context`, `datatype`. LakeBI-only
metadata goes in `nonportable_extensions: [{vendor_name: LakeBI, data: …}]`
([ADR-0028](decisions/0028-ossie-extension.md)):
- model: `erLayout` (ER diagram positions)
- field: `format`, `hidden`, `folder`, `geo` (layer + match key)
- metric: `format`

## Edits
Every edit — builder, MCP, later agent — is a JSON Patch (RFC 6902) validated by
`lakebi-core` before preview. In-session undo/redo walks the patch list. Ossie
patches apply to the parsed model; the comment-preserving YAML writer updates only
changed parts.

## Agents and LLMs
- **No web agent** and **no LLM keys in the browser**, ever. Nothing in the web UI
  accepts an LLM key.
- Phase 4: `lakebi-mcp` local binary — stdio, OIDC with PKCE, token in OS keychain,
  native DuckDB, user's vended creds. The user's own agent (Claude Desktop, Claude
  Code, …) holds its own LLM key.
- Phase 5: remote MCP service with server-side execution.
- Phase 6: built-in agent in the desktop app (key in macOS Keychain or local model);
  web UI "Ask the agent" deep-links into the app (`lakebi://report/<uuid>`).
- A web agent (agent service with server-side keys) can be added later if customers
  ask; nothing in the MVP blocks it.

## Repo layout (`vakamo-labs/lakeBI`)
```
lakebi/
├── crates/lakebi-core/      wasm32 + native
├── crates/lakebi-wasm/      wasm-bindgen exports
├── packages/core/           @lakebi/core (built from lakebi-wasm; scripts/build-core.sh)
├── packages/ui/             @lakebi/ui
├── schema/                  report.schema.json, geo.schema.json, ossie/<version>/ (vendored, pinned)
├── spikes/                  phase-0 experiments (throwaway, kept for reference)
├── testdata/                golden dataset + expected results, Global Retail generator
├── e2e/                     against Lakekeeper via podman compose
└── docs/                    VISION, ARCHITECTURE, MVP, decisions/ (VitePress later)
```
Lakekeeper-side changes go as PRs into `console-components`, `console`,
`console-plus` (components first, then release, then apps).
