---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0013 Better Auth for sign-in and as the OAuth 2.1 authorization server

## Context

The app needs user sign-in without passwords ([sign-in](../features/sign-in.md)) and a real OAuth 2.1 authorization server for the MCP connector ([connections and OAuth](../features/connections-and-oauth.md)). Claude.ai requires dynamic client registration or client ID metadata documents. Authorization code is security-sensitive and best not owned by us.

## Decision

Better Auth (MIT license) handles user sign-in: magic link now, Google and passkeys next. Its oauth-provider plugin acts as the OAuth 2.1 authorization server. It provides:

- dynamic client registration,
- client ID metadata documents (CIMD) through its cimd plugin,
- PKCE with S256,
- refresh tokens and revocation,
- the RFC 8414 and RFC 9728 metadata.

A connection is our own record: name, access level (read-only or read and write), all folders or a list, last used and revoked. It is tied to the OAuth consent through the plugin's consent reference id. Every token therefore carries its connection, and the server resolves the scope from it on every request. Revoking the connection kills its tokens ([decision 0008](0008-connections-per-agent-with-scope.md)).

How it is wired (verified while building the first milestone, 2026-11-26):

- `@better-auth/mcp` is the oauth-provider plugin preconfigured for MCP: tokens are JWTs bound to the MCP resource, it serves the RFC 9728 document, and `requireMcpAuth` verifies tokens at `/mcp`. `@better-auth/cimd` adds client ID metadata documents with the MCP 2026-07-28 profile.
- Our connect page is the plugin's post-login page. It records the pending connection, continues the flow, and answers the consent step in the same request, because the person already chose the scope there. `consentReferenceId` returns the connection id and `customAccessTokenClaims` copies it into the token as `cid`.
- A magic-link sign-in cannot carry the signed authorization request, so the link returns to the sign-in page, which restarts the authorization with the original parameters.

## Consequences

- We own the connection model and the scope enforcement, and rely on a maintained library for protocol details.
- Better Auth tables live in the same PostgreSQL database ([decision 0012](0012-postgresql-only-store.md)).
- The MCP endpoint validates bearer tokens against this server ([decision 0014](0014-mcp-sdk-v2-sveltekit-endpoint.md)).
- Plugin upgrades need a check of the consent and metadata behaviour.

## Alternatives considered

- **Writing our own authorization server.** Security-sensitive code that we would own and maintain. Rejected.
- **panva/oidc-provider.** Koa-based and harder to embed in SvelteKit. Rejected.
