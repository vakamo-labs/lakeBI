# LakeBI — Vision

## One line
BI that lives in your catalog.

## What it is
LakeBI is open-source (Apache 2.0) business intelligence native to Lakekeeper.
Semantic models and reports are governed Lakekeeper objects stored next to the
tables they use. Queries run in the browser (DuckDB-WASM via LoQE); there is no
BI server to operate. Business users build models and reports in a full visual
builder. AI agents connect through MCP (bring your own agent) and, later, a
built-in agent in the desktop app.

## Positioning: "Keep BI open"
- Business logic in an open standard: Apache Ossie (incubating).
- Data in an open lakehouse: Apache Iceberg.
- Access governed by Lakekeeper — never a second user/role system.

## First user
A business user at a company that already runs Lakekeeper, who builds their own
reports (and, where needed, their own Ossie models) without help from engineering.

## Why they choose LakeBI over Superset, Metabase, Lightdash
1. **No BI server.** Nothing to deploy, scale or patch; reports run in the browser.
2. **Governance is already right.** Lakekeeper permissions apply to every model,
   report and table. Opening a report never grants data access by itself.
3. **Open end to end.** Ossie models, Iceberg data, Apache 2.0 code. Nothing is
   locked into LakeBI.
4. **Agent-ready without handing over keys.** MCP server for the user's own agent;
   LakeBI never holds LLM keys in the browser.

## Product shape
- **Portal:** "Reports" in the Lakekeeper console (open-source console and
  Lakekeeper Plus). Collections = namespaces.
- **Viewer:** fixed-size pages, fit-to-width, cross-filtering, drill-down, slicers.
- **Builder:** free-canvas report editor (Power BI-like UX, not trade dress).
- **Model editor:** ER diagram + visual measure editor, with a YAML tab.
- **MCP server** (phase 4), **desktop app** with built-in agent (phase 6).

## Non-goals
- No DAX, Power BI or Tableau compatibility.
- No own query engine, auth, users, roles or sharing.
- No LLM calls or LLM keys in the browser.
- No catalogs other than Lakekeeper.
