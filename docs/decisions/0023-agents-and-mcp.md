# ADR-0023: No web agent; MCP and desktop agent

Status: accepted (2026-11-30)

## Context
No LLM keys are held today, and keys in the browser (incl. DuckDB secrets) are unsafe.

## Decision
No agent in the web UI and no LLM keys in the browser. Phase 4: local lakebi-mcp (stdio, OIDC PKCE, keychain, native DuckDB). Phase 5: remote MCP with server-side execution. Phase 6: built-in desktop agent; web deep-links into the app. A web agent service with server-side keys may be added later. LLM providers: Anthropic API and OpenAI-compatible endpoints (covers Ollama, LM Studio, EU hosts); cloud-native providers only if a server-side agent is ever built.

## Consequences
Web users need their own agent or the desktop app for AI features.
