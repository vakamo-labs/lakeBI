# ADR-0006: Metric patterns 1–8 in the MVP

Status: accepted (2026-11-30)

## Context
Each pattern needs golden tests; unsupported ones must fail loudly.

## Decision
MVP: aggregates, filtered measures, ratios, percent of total, filter-ignoring measures, time comparisons (marked time dimension, no generated calendar), running totals, rank/top N. Later: moving averages, semi-additive, multi-fact. Queries joining two fact tables are refused.

## Consequences
Some real-world models are refused until multi-fact support exists.
