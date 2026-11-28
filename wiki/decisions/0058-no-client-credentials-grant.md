---
date: 2026-11-26
origin: product (2026-11-26)
status: accepted
---

# 0058 No client credentials grant

## Context

Better Auth's OAuth provider supports the `authorization_code`, `refresh_token` and `client_credentials` grants by default, and the app advertised and accepted all three. A `client_credentials` token is issued to a client with no person behind it, so it carries no connection (`cid`), and `/mcp` refuses it. The grant could only confuse clients that read the discovery metadata, and it gave a client a token that does nothing.

## Decision

The product owner decided to remove the grant. The authorization server is configured with `grantTypes: ['authorization_code', 'refresh_token']` in the `mcp` plugin (`src/lib/server/auth.ts`). Better Auth applies that one list everywhere:

- `grant_types_supported` in the authorization server metadata and the OpenID configuration lists only those two.
- The token endpoint answers `400 unsupported_grant_type` to any other grant.
- Dynamic registration and client ID metadata documents keep the grants they share with the server, so a client that sends every grant still registers, without `client_credentials`; a registration that asks only for grants the server does not issue is refused with `invalid_client_metadata`. Manual clients register the two grants only.

Unit tests in `src/lib/server/oauth-clients/grants.spec.ts` prove all three.

## Consequences

- Every token the server issues is on behalf of a person, through the connect page, and belongs to a connection.
- An agent without a browser uses an [API token](../features/api-tokens.md) instead.
- Clients registered with `client_credentials` before the change keep the value in their row, but the token endpoint refuses that grant.

## Alternatives considered

- **Keep the grant and refuse its tokens at `/mcp`.** That was the state before: discovery promised a flow that never worked.
- **Give `client_credentials` tokens a connection.** A connection is chosen by a person on the connect page; API tokens already cover agents without a browser.
