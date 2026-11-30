# ADR-0011: Import cache, scan estimate, thresholds

Status: accepted (2026-11-30)

## Context
Interactions must be fast in the browser; huge scans must not freeze the tab.

## Decision
Import needed columns into an OPFS cache keyed by table + columns + snapshot ID; filters run locally. Scan size estimated by parsing Iceberg manifests (Avro) in lakebi-core — independent of the DuckDB version (DuckDB 1.5 does not expose file/column sizes). ≤200 MB import, 200 MB–5 GB push down, >5 GB confirm. Thresholds are local LoQE settings, also reachable from the LakeBI menu. Snapshot check every 5 min shows a refresh chip; no auto refresh.

## Consequences
Imported data is a snapshot until the user refreshes. Snapshot check must bypass loadTable ETag caching.
