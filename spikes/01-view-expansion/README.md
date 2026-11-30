# Spike 1 — Iceberg view round trip (DuckDB 1.5)

DuckDB 1.5 can't read Iceberg views, so LakeBI loads the view's `duckdb`
representation over REST and expands it itself (ADR-0012). This spike covers
the risky half: **name rewriting with sqlparser and running the result in DuckDB.**

Run: `cargo build && python oracle.py` (needs `duckdb>=1.5,<1.6`).

## Result: pass (30 cases, DuckDB 1.5.6, sqlparser 0.64)
`src/lib.rs` (~90 lines): parse with `DuckDbDialect` → reject non-queries,
multiple statements and table functions → qualify every relation
(1 part = default namespace; leading default-catalog stripped; multi-level
namespace → DuckDB schema `"a.b"`) to `"<alias>"."<ns>"."<table>"`; CTE names left alone.

Oracle: each view SQL runs as written (`USE lk.sales`) and expanded (from the
default db); results must be identical. **26 DuckDB-flavoured cases match**, including
QUALIFY, GROUP BY / ORDER BY ALL, `::` casts, intervals, EXCLUDE/REPLACE,
COLUMNS(), lambdas, struct access, FILTER, UNNEST, FROM-first, SQL-standard
PIVOT, CTEs that shadow table names, and table/schema-qualified column refs.
Rejected as intended: `read_parquet(...)`, INSERT, DROP, `SELECT 1; SELECT 2`.

## Gaps
- sqlparser 0.64 can't parse DuckDB's `ASOF JOIN … ON` or the `PIVOT … ON … USING`
  statement. Views LakeBI creates are validated with the same parser at save
  time, so they can't contain these. External views with them show "unsupported
  view syntax". The SQL-standard PIVOT form works. Upstream PRs are possible later.
- A CTE name shadows a table everywhere in the query (conservative scoping).

## REST round trip — pass (2026-11-30, local Lakekeeper, warehouse `demo-sts`, S3)
`POST /catalog/v1/{warehouse-id}/namespaces/{ns}/views` with one `sql`
representation (`dialect: duckdb`) and `default-namespace: [sales]` → 200, metadata
written to S3. `GET …/views/{name}` returns the same SQL; `default-catalog` is
absent (so 3-part names are namespace paths). Expanded with `lib.rs`:
`FROM orders` → `"lk"."sales"."orders"`, `hr.employees` → `"lk"."hr"."employees"`,
CTE `o` untouched. Test view and namespace dropped afterwards.
Notes: the catalog prefix is the warehouse id (`/config` returns it in
`defaults`, not `overrides`). Running the expanded SQL inside LoQE against
real data is covered in Phase 2 integration tests.
