# ADR-0003: Apache ECharts with LakeBI's own visual spec

Status: accepted (2026-11-30)

## Context
Report schema must not be tied to a chart library; agents and builder need a small validatable spec.

## Decision
Reports store LakeBI's own visual spec (type, bindings, sort, format). Rendering uses Apache ECharts via vue-echarts.

## Consequences
Renderer mapping code per visual type. Vega-Lite not used.
