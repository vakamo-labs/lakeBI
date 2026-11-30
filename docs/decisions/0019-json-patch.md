# ADR-0019: JSON Patch (RFC 6902) for all edits

Status: accepted (2026-11-30)

## Context
Builder, MCP and agent need one validated edit format for undo/redo and proposals.

## Decision
All edits are JSON Patch, validated by lakebi-core before preview.

## Consequences
Agents must handle JSON paths; named operations may be added in a later phase.
