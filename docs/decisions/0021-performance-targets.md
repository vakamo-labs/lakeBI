# ADR-0021: Performance targets on the 14-inch baseline

Status: accepted (2026-11-30)

## Context
Browser execution needs explicit budgets.

## Decision
Cold open ≤10 s, cached ≤3 s, interaction ≤300 ms, push-down ≤5 s, snapshot check ≤200 ms; >5 GB estimated scan asks before running.

## Consequences
Targets measured with the Global Retail demo on 1440×900 / 100 Mbit.
