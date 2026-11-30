# ADR-0025: Filter model

Status: accepted (2026-11-30)

## Context
Filters must cover Power BI/Tableau basics without a full boolean language.

## Decision
Forms: {field, op, values} (in, not_in, =, !=, <, <=, >, >=, between, is_null, is_not_null, contains, starts_with), relative dates, {metric, op, value} on aggregates, topN. OR only within one field via `any`. Report, page and visual levels, all ANDed. Each filter names its source in multi-source reports; linked fields apply automatically. Slicer defaults set by the author are saved; viewer selections reset on open.

## Consequences
No OR across fields. Per-viewer persistence and bookmarks later.
