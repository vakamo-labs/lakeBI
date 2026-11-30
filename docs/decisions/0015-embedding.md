# ADR-0015: Mounted in both consoles under /reports

Status: accepted (2026-11-30)

## Context
Standalone web app would duplicate login, shell and config.

## Decision
@lakebi/ui is mounted under /reports in the open-source console and in console-plus. Standalone means the desktop app (phase 6).

## Consequences
No separate web deployment.
