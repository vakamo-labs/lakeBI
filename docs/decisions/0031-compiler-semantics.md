# ADR-0031: Compiler semantics: grains, joins, report calculations

Status: accepted (2026-11-30). Refines ADR-0006 and ADR-0008.

## Context
The compiler turns a visual's query (dimensions × measures × filters) into one
DuckDB statement. Numbers must be right without the author thinking about join
fan-out, and the MVP metric patterns need a place to live: Ossie metrics stay
portable and window-free, so percent of total, running totals, ranks and time
comparisons cannot be metric definitions.

## Decision
**Grain.** Every aggregate has a base dataset. A dataset metric aggregates its own
dataset. A model metric is split into its top-level aggregate calls (`AGG(ds.m)`,
`SUM(…)`, `COUNT(…)`, …); each call's base is the dataset from which every dataset
it reads is reachable along relationships (many → one). The parts are combined after
aggregation, so `AGG(order_lines.revenue) / AGG(orders.order_count)` counts orders,
not order lines.

**Joins.** From a base, dimensions and filter fields are joined only along
many-to-one paths, with LEFT JOIN, so rows never fan out. Two different paths to the
same dataset are refused (`compile.ambiguous_path`); unreachable datasets are refused
(`compile.no_path`).

**Several bases.** Aggregates with different bases (order lines, orders, customers,
returns) are computed separately and joined on the dimensions. This is the safe form
of "multi-fact": it works whenever the dimensions are conformed (reachable from every
base) and is refused otherwise. Two fact tables are never joined row by row.

**Time grain.** A time field in a report may carry a grain:
`orders.order_date@month` (day, week, month, quarter, year).

**Report calculations** (`{ "of": <metric>, "calc": … }`, schema `calcMeasure`):
- `percent_of_total`: value / total under the same field filters (metric filters and
  top N do not change the total).
- `previous_period`: one grain earlier on a time axis; on a KPI without a time axis,
  the length of the relative date filter earlier. `previous_year`: one year earlier
  (not defined for weeks). Filters on the comparison time field shift with it.
- `running_total`: running sum of the aggregated values along the time dimension
  (else the first), restarting for each value of the other dimensions.
- `rank`: 1 = highest, within each combination of the other dimensions.
- `ignoreFilters: [fields]`: evaluate without filters on those fields and without
  grouping by them ("share of all countries").
A calculation and `ignoreFilters` cannot be combined yet.

**Small rules.** Division in a combined metric yields NULL instead of ±Infinity
(`NULLIF(divisor, 0)`). `not_in` keeps NULLs. `contains` / `starts_with` ignore case.
Relative dates are half-open ranges computed from `CURRENT_DATE` (or a fixed date
in tests). Output columns are named `d0…` / `m0…`; ordering is always deterministic.
Matrix subtotals and table totals are separate queries with fewer dimensions, so
non-additive measures stay correct.

## Consequences
- Golden tests (testdata/golden/shop) compare each pattern with independent
  hand-written SQL in DuckDB; refusals are tested by error code.
- Models whose dimensions are not conformed across facts are refused, not guessed.
- `@lakebi/core` grew to ~2.1 MB gzipped (sqlparser printing and rewriting); wasm-opt
  is a follow-up.
