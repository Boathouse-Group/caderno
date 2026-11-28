---
date: 2026-11-26
origin: product (owner approval of the Gemini and Antigravity design, 2026-11-26)
status: accepted
---

# 0055 A missing resource means the MCP endpoint

## Context

Access tokens are JWTs bound to the MCP resource `<ORIGIN>/mcp` (RFC 8707), and `/mcp` refuses a token without that audience. Better Auth binds a token to a resource only when the client sends `resource` at the authorization or token request. A survey against the development server showed that a client that leaves it out (Gemini Enterprise has no field for it, and other OAuth clients do the same) gets a token without an audience, which `/mcp` then refuses, so the person connects and nothing works.

## Decision

When a token request with the authorization code or refresh token grant has no `resource`, the server treats it as `<ORIGIN>/mcp`. A `before` hook of Better Auth fills it in on `/oauth2/token` (`withDefaultResource` in `src/lib/server/oauth-clients/policy.ts`); Better Auth then checks it like a resource the client sent, against the resources of the authorization code or refresh token and the client's linked resources. A resource the client did send is never changed. This applies to every client, not only Google's.

## Consequences

- Every client gets a token `/mcp` accepts, whether or not it sends `resource`. The app protects one resource, so the default cannot point a token at the wrong one.
- A refresh token issued before this change without resources gets an audience at its next refresh.
- If the app ever protects a second resource, this default has to be revisited: a missing `resource` would then be ambiguous.
- Proved by `src/lib/server/oauth-clients/policy.spec.ts` and by `tests/e2e/manual-client.e2e.ts`, whose client never sends `resource`.

## Alternatives considered

- **Ask every client to send `resource`.** Gemini Enterprise has only a free "authorization URL parameters" field, and other clients cannot be changed. The guide still suggests it, but the server does not depend on it.
- **Accept tokens without an audience at `/mcp`.** Weakens the binding of tokens to this resource for every client. Rejected.
- **Default the resource at the authorization request.** The token request is where the audience is decided, and the refresh grant never passes through the authorization request.
