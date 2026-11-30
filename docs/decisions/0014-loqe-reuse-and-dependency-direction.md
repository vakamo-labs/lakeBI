# ADR-0014: Reuse LoQE from console-components

Status: accepted (2026-11-30)

## Context
LoQE lives in console-components (Apache 2.0) as a separate module.

## Decision
LakeBI depends on console-components for LoQE, theme and shared UI. No extraction. console-components never depends on @lakebi/ui.

## Consequences
LakeBI follows the components-first release chain.
