# ADR-0007: Pin Ossie 0.3.0.dev0 to an exact commit

Status: accepted (2026-11-30, revised same day from 0.2.0.dev0)

## Context
0.1.x is the only published release (dbt reads it). apache/ossie main moved to 0.3.0.dev0, with a primary `expression.sql` field in OSSIE_SQL_2026 and optional vendor `dialects`. The DuckDB ossie extension still reads only 0.2.0.dev0.

## Decision
Pin 0.3.0.dev0 at an exact apache/ossie commit. Bump deliberately and migrate stored models. Test-oracle fixtures are converted 0.3 → 0.2 by a test script.

## Consequences
Draft may change; migrations are on us. No dbt (0.1.x) interop. The oracle depends on the converter.
