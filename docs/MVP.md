# LakeBI — MVP scope

The MVP is the old phases 1–3 merged: Lakekeeper support, viewer + portal, and a
full builder for reports **and** Ossie models ([ADR-0001](decisions/0001-mvp-scope.md)).
A phase is done when its acceptance criteria pass, not when it is complete.

## Revised phases
| Phase | Content |
|---|---|
| 0 | Decisions (this interview), report JSON Schema, spikes |
| **1** | **Lakekeeper support** |
| **2** | **Viewer + portal** |
| **3** | **Builder: reports + models** |
| 4 | `lakebi-mcp` local MCP server |
| 5 | Governance at scale: LakeRunner, server-side execution, masking, remote MCP, multi-dialect output, "publish as Iceberg view" |
| 6 | Desktop app (Tauri, macOS and Windows), built-in agent, web → desktop deep link |
| 7 | Materialized reports (Iceberg tables, worker role) |

## Phase 0 deliverables
- `schema/report.schema.json` — **draft written 2026-11-30** with `schema/examples/sales-overview.json`.
  Rules JSON Schema cannot express are checked in lakebi-core: unique ids, references to
  existing sources, positions inside page bounds, link/filter sources exist, aggregate
  refs only on SQL-view sources, metric refs only on model sources.
- Spikes — **done 2026-11-30**, code and results in `spikes/*/README.md`:
  1. Iceberg view expansion (sqlparser → DuckDB 1.5): **pass**, 30 cases incl. oracle
     comparison; gaps: DuckDB `ASOF JOIN … ON` and `PIVOT` statement (sqlparser 0.64).
     REST create → load → expand verified against local Lakekeeper (S3 warehouse).
  2. Conditional writes from the browser: **pass** on Silo (MinIO), SeaweedFS, Azure
     (Azurite). Azure answers a duplicate create with 409, not 412. AWS S3 / GCS not run.
  3. JS `yaml`: **pass** with range splicing (whole-document re-serialise reformats).
  4. Own canvas under transform/CSS zoom: **pass**, 3 browsers; integer page units.
  5. Avro manifests on wasm32: **pass**, numbers match pyiceberg; zstd manifests unsupported.

## Phase 1 — Lakekeeper support
Scope:
- Icons for `ossie`, `lakebi-report`, `lakebi-geo` in the catalog browser.
- Ossie YAML viewer with validation (uses `@lakebi/core`).
- "Open in LakeBI" / "Edit" on reports and models (routes to `/reports/...`).
- `/reports` route mounted in `console` and `console-plus`.
- LoQE settings: import limit (200 MB), warn threshold (5 GB); LakeBI section
  (snapshot interval, default page size).

Acceptance criteria:
- [ ] Generic tables with the three formats show their icons in both consoles.
- [ ] Opening an `ossie` table shows its YAML; invalid Ossie shows located errors.
- [ ] "Open in LakeBI" on a report navigates to its viewer URL.
- [ ] `console-components` has no dependency on `@lakebi/ui`.
- [ ] Settings persist per browser and are shared between LoQE and LakeBI.

## Phase 2 — Viewer + portal
Scope:
- Portal: "Reports" in left nav; collections = namespaces; report cards.
- Direct links: UUID-based URL with readable slug.
- Viewer: load report → load sources → compile → run in LoQE → render.
- 14 visuals: bar/column (stacked, clustered), line, area, pie/donut, scatter,
  KPI card, table, matrix/pivot (subtotals, expand/collapse), slicer (list,
  dropdown, date range), text, treemap, combo (bar + line), heatmap, region map.
- Region maps: bundled world countries, US states, EU NUTS 0–2 (lazy-loaded);
  user-uploaded `lakebi-geo` layers.
- Cross-filtering, drill-down, slicers; cross-source via shared tables and linked
  fields.
- Import cache + scan estimate + thresholds; snapshot check with refresh chip.
- Fit-to-width viewer; minimum screen 1440×900.

Acceptance criteria:
- [ ] Demo: the Global Retail Ossie model in Lakekeeper, a report on top, opened
      from the portal, the catalog browser and a direct link, running fully in the
      browser.
- [ ] A user without read on a source table sees "no access" for affected visuals;
      opening the report never grants data access.
- [ ] Golden tests pass for metric patterns 1–8 and for every refusal case.
- [ ] Compiled SQL for patterns 1–3 matches the DuckDB `ossie` extension's numbers
      on TPC-DS.
- [ ] Performance on the 14" baseline (1440×900, 100 Mbit) with Global Retail:
      cold open ≤ 10 s, cached open ≤ 3 s, interaction on imported data ≤ 300 ms,
      push-down query ≤ 5 s, snapshot check ≤ 200 ms.
- [ ] Queries estimated > 5 GB show the confirmation before running.
- [ ] A new snapshot on a source table shows the refresh chip within 5 min; no
      automatic refresh.
- [ ] Cross-filter between the sales and HR models works through shared
      `dim_country` / `dim_date` without configuration.

## Phase 3 — Builder (reports + models)
Scope:
- Report builder: free canvas (page presets 16:9 1280×720, 4:3, A4 portrait),
  8 px snap, alignment guides, multi-select, zoom-to-fit, collapsible panes;
  fields pane, visual wells, formatting, filters at report/page/visual level,
  multiple sources, linked fields.
- SQL sources: create an Iceberg view from a `SELECT` via REST; LakeBI expands it
  at run time; "Unmanaged SQL" badge; nested views refused.
- Model editor: ER diagram (`@xyflow/vue`) for tables and joins; visual measure editor
  (sum, count, count distinct, avg, min, max, ratio, filtered); time dimension
  marker (`dimension.is_time`); YAML tab with comment-preserving round trip.
- Save via versioned files + `current.json` with conditional writes; conflict
  dialog; version list with restore.
- Every edit is a JSON Patch validated by `lakebi-core`; in-session undo/redo.

Acceptance criteria:
- [ ] A business user builds the Global Retail model from raw tables and a
      two-page report on it, without editing YAML or JSON by hand.
- [ ] Editing a model visually keeps hand-written YAML comments and formatting
      intact outside the changed parts.
- [ ] Two users saving the same report: the second gets the conflict dialog
      (on storage with conditional writes); no silent overwrite.
- [ ] Restoring version N makes it current; older versions remain readable.
- [ ] Invalid edits (out-of-bounds layout, unknown field, unsupported pattern) are
      rejected by `lakebi-core` before preview, with a clear message.
- [ ] A SQL source with non-`SELECT` or multiple statements is rejected.
- [ ] A user without create rights in a namespace cannot create a report there;
      without write rights cannot save.

## Out of MVP (explicit)
DuckDB 2.0 upgrade of LoQE (follow-up); nested views; Moving averages, semi-additive measures, multi-fact queries; lat/long point maps
and tile basemaps; mobile layouts; any LLM or agent feature; server-side execution;
materialization; Lakekeeper `UpdateGenericTable`; public docs site.
