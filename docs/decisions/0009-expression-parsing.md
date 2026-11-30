# ADR-0009: Parse expressions with sqlparser-rs

Status: accepted (2026-11-30)

## Context
The compiler must know referenced tables, aggregation, safety, and later re-emit other dialects.

## Decision
Parse Ossie expressions with sqlparser-rs. Parse `expression.sql` as OSSIE_SQL_2026; also accept ANSI_SQL entries in `dialects`; reject expressions only available in other dialects with a clear error. Reject subqueries.

## Consequences
One dependency. Models with only DATABRICKS expressions are refused.
