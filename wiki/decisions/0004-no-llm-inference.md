---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0004 The product never runs LLM inference

## Context

Many note products bundle their own assistant. This one targets people who already use an assistant they chose and pay for.

## Decision

The agent belongs to the user. The product never runs LLM inference: no model calls from the server, no built-in assistant, no embeddings computed by a hosted model.

## Consequences

- The product holds no model API keys and has no per-token costs.
- Search is full-text search in the database ([MCP connector](../features/mcp-connector.md)), not semantic retrieval.
- Features that need intelligence are done by the user's assistant through the connector ([product overview](../product/overview.md)).

## Alternatives considered

- **A built-in assistant.** Adds cost and privacy exposure, and competes with the assistants people already use. Rejected.
- **Semantic search with hosted embeddings.** Requires model calls. Rejected.
