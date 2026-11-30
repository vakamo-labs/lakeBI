# ADR-0017: Free canvas, own drag/resize implementation

Status: accepted (2026-11-30, revised after spike research)

## Context
Power BI-like pixel layouts were requested. vue3-moveable has had no release since 2023-12 and has open bugs with CSS-scaled containers — exactly our zoom setup.

## Decision
Fixed page size with absolute positions; presets 1280×720, 4:3, A4 portrait. Own thin implementation (pointer events): drag, 8 resize handles, 8 px snap, alignment guides, multi-select via selection box, correct math under CSS zoom. Viewer fit-to-width; builder panes collapsible; minimum screen 1440×900.

## Consequences
About 4–5 days, no dependency. No reflow; phones get scaled pages. Agent layouts validated by lakebi-core.
