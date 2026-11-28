---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0057 Discovery at the root, and one MCP address

## Context

The issuer is `<ORIGIN>/api/auth`, so its metadata lives at `/.well-known/oauth-authorization-server/api/auth` (RFC 8414) and `/api/auth/.well-known/openid-configuration`. Some clients try `/.well-known/oauth-authorization-server` and `/.well-known/openid-configuration` at the bare origin first and give up on a 404. Separately, `/mcp/` with a trailing slash answers 308 to `/mcp`, and Antigravity asks for the exact server address.

## Decision

- The app also serves the authorization server metadata at `/.well-known/oauth-authorization-server`, and the OpenID configuration at `/.well-known/openid-configuration` and `/.well-known/openid-configuration/api/auth`, with the same content, built by Better Auth's own helpers (`oauthProviderAuthServerMetadata`, `oauthProviderOpenIdConfigMetadata`) in `src/lib/server/discovery.ts`. The issuer inside stays `<ORIGIN>/api/auth`.
- The MCP address is `<ORIGIN>/mcp`, without a trailing slash. `/mcp/` keeps its 308 redirect instead of being served: the protected resource metadata names `<ORIGIN>/mcp` as the resource, and a client that checks the resource against the address it was given would refuse the slash form anyway. Guides and the settings show the address without the slash.

## Consequences

- Clients that guess the metadata at the origin root find it. Strict RFC 8414 clients still use the issuer path, which is unchanged.
- One canonical resource identifier for every token and every guide.
- Proved by `src/lib/server/discovery.spec.ts`.

## Alternatives considered

- **Change the issuer to the bare origin.** Would move every OAuth endpoint and break clients registered against the current issuer. Rejected.
- **Serve MCP on `/mcp/` too.** Two addresses for one resource, with the mismatch above. Rejected.
