---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0003 SvelteKit for the app, the site and the MCP server

## Context

The product needs a web app for reading and editing, a public site, OAuth screens and a remote MCP server. A small team maintains it, and the owner already works in Svelte.

## Decision

SvelteKit serves the web app, the site and the MCP server from one codebase and one deployable.

## Consequences

- One build and one deploy artifact, which suits [self-hosting](../features/self-hosting.md).
- The MCP endpoint is a SvelteKit server route ([decision 0014](0014-mcp-sdk-v2-sveltekit-endpoint.md)).
- Shared code (the markdown pipeline, the scope checks) is used by the web app and by the tools alike ([architecture](../architecture/overview.md)).

## Alternatives considered

- **A separate backend service for MCP and OAuth.** Two deployables to run and keep in sync. Rejected for the first versions.
- **Another web framework.** No advantage that outweighs the owner's experience with Svelte.
