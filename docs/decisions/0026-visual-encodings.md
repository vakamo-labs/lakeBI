# ADR-0026: Visual wells; query derived from encoding

Status: accepted (2026-11-30)

## Context
Builder, agent and validation need fixed wells per visual; storing query and encoding separately allows disagreement.

## Decision
Wells per visual type as in ARCHITECTURE.md (bar: category/value/series/stack; line/area: x/value/series; combo: x/bars/lines/secondaryAxis; pie: category/value; scatter: x/y/detail/color/size; KPI: value/comparison/target; table: columns; matrix: rows/columns/values/subtotals; treemap: group/value; heatmap: x/y/value; map: region/value/layer; slicer: field/mode/multi/default; text: markdown). Shared: sort, limit, format. Reports store only `encoding`; the compiler derives the query.

## Consequences
Encoding schema per visual type must be complete and versioned.
