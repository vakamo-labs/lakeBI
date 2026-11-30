# ADR-0018: Multiple sources per report, cross-filter rules, ER diagram

Status: accepted (2026-11-30)

## Context
Dashboards mix models; wrong cross-filters would give wrong numbers.

## Decision
Reports may have several sources (a multi-source report is the dashboard). Cross-filter across sources only via shared physical tables (auto) or explicit linked fields. Model editor uses an ER diagram on @xyflow/vue v2 (MIT; the old vue-flow repo was archived 2026-11-17).

## Consequences
No separate dashboard object. One dependency (@xyflow/vue).
