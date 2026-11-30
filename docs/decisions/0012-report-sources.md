# ADR-0012: Report sources: Ossie model or SQL Iceberg view (expanded by LakeBI)

Status: accepted (2026-11-30, revised after spike research)

## Context
Analysts expect custom SQL; governance must stay visible. LoQE runs DuckDB 1.5.x, which cannot read Iceberg views (native view support needs DuckDB 2.0).

## Decision
Sources are Ossie models (governed) or SQL Iceberg views (badge 'Unmanaged SQL'). LakeBI creates views via the Iceberg REST createView call with a `duckdb` representation, reads them via loadView, validates SELECT-only with sqlparser, rewrites fully qualified table names to LoQE's catalog alias, and runs the SQL as a subquery. Nested views are refused in the MVP. Simple aggregations only on top; filters on output columns.

## Consequences
About 2 days. Views never grant data access: underlying tables are read with the user's credentials. When LoQE moves to DuckDB 2.0, native view reading can replace the expansion.
