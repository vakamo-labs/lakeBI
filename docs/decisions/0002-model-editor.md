# ADR-0002: Visual model editor with comment-preserving YAML tab

Status: accepted (2026-11-30)

## Context
Business users must build Ossie models; engineers want YAML control and clean diffs.

## Decision
Visual editor (ER diagram + measure editor) and a YAML tab editing the same parsed model. The YAML writer preserves comments and formatting outside changed parts.

## Consequences
About a week extra and one dependency: the JS `yaml` library (eemeli, ISC) Document API in the UI; lakebi-core validates the parsed result.
