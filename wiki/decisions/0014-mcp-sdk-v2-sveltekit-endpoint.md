---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0014 MCP TypeScript SDK v2, served from a SvelteKit endpoint

## Context

The connector must run inside the SvelteKit app ([decision 0003](0003-sveltekit-for-app-site-and-mcp.md)), serve current MCP clients and still work with clients that speak older protocol versions.

## Decision

Use `@modelcontextprotocol/server` v2 (MCP specification 2026-07-28) with `createMcpHandler`. It is a web-standard per-request handler, served from a SvelteKit `+server.ts` at `/mcp`.

- Each request is stateless.
- Legacy 2025-era clients are served by the SDK's stateless fallback.
- Authentication: our code validates the bearer token and passes the result to the SDK as `authInfo`. The tool layer receives a resolved scope and never parses tokens ([connections and OAuth](../features/connections-and-oauth.md)).

## Consequences

- No long-lived sessions or sticky routing, so the app scales horizontally and runs the same way when self-hosted.
- The tool layer is plain functions over the database, and it is testable without HTTP ([testing](../operations/testing.md)).
- Tool behaviour is specified in [MCP connector](../features/mcp-connector.md).
- The SDK is a v2 line, so upgrades need attention to protocol changes.

## Alternatives considered

- **Stateful sessions per client.** Needs session storage and routing. Rejected.
- **A separate MCP process.** A second deployable to run ([decision 0003](0003-sveltekit-for-app-site-and-mcp.md)). Rejected.
