# ADR-0010: Live compilation, no generated Iceberg views

Status: accepted (2026-11-30)

## Context
Pre-aggregated views give wrong numbers for ratios, distinct counts, percent of total, ranks under filters, and drift from the model.

## Decision
Reports compile from the model at view time. LakeBI generates no views in the MVP. Phase 5 may add 'publish as multi-dialect Iceberg view' as an export.

## Consequences
Spark/Trino cannot read LakeBI logic until phase 5.
