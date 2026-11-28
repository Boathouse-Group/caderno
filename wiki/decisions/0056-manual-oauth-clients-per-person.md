---
date: 2026-11-26
origin: product (owner approval of the Gemini and Antigravity design, 2026-11-26)
status: accepted
---

# 0056 Manual OAuth clients, per person

## Context

Gemini Enterprise registers no client by itself: an administrator creates an OAuth client at the authorization server and types its client ID and secret into Google's form. Gemini on the web and Antigravity also accept a client ID and secret when a server offers no registration. Better Auth already had an endpoint to create clients for a signed-in person (`/oauth2/create-client`, with its siblings to list, read, update, rotate and delete), but it was reachable by any signed-in person over HTTP, with no page and no rule of ours. Its dynamic registration endpoint also made a client the person's own when the request carried a session cookie.

## Decision

- A person creates manual OAuth clients in Settings, Assistants and tokens, OAuth clients: a name, redirect addresses (one per line, with buttons for Gemini Enterprise and Antigravity) and, under "Advanced", the client authentication method (HTTP Basic by default, or POST). Each client accepts that one method.
- The client ID, the secret, the authorization and token URLs, the scopes and the `resource` value are shown once after creation. Rotating shows a new secret once and the old one stops at once. Deleting revokes every connection made through the client, whoever made it, and then deletes it (Better Auth removes its tokens and consents).
- Better Auth creates, hashes (`storeClientSecret: 'hashed'`), rotates and deletes the clients and checks that the client belongs to the person. The secret has no expiry. Clients are confidential, for the authorization code grant with PKCE and refresh tokens, with the default scopes.
- Better Auth's client management routes answer 404 over HTTP (`disabledPaths`); the settings page calls them through `auth.api` inside its own form actions. `clientPrivileges` lets a real person (never a team space's account) create up to 20 clients, a cap against abuse and not a plan limit, and list, read, rotate and delete them; nobody may update a client's metadata or give it client-credentials scopes.
- Dynamic registration is always anonymous: the request hook drops the cookie before `/oauth2/register`, so DCR and CIMD keep working for Claude, ChatGPT, Cursor and Antigravity, and only manual clients belong to a person.
- Every sign-in through a manual client goes through the connect page and creates a normal connection. Manual clients do not count toward the plan's assistant limit; the connections made through them do, for the person who connects.
- Clients belong to the person who created them. Team clients are later.

## Consequences

- An organisation's administrator can connect Gemini Enterprise once; each member signs in with their own account and chooses the scope of their own connection.
- Deleting a client revokes the connections of everyone who used it, which the confirmation says.
- Code: `src/lib/server/oauth-clients/` (policy and the wrappers around `auth.api`), `src/routes/settings/connections`. Tests: `src/lib/server/oauth-clients/manual.spec.ts` (ownership between two people, the cap, the closed routes) and `tests/e2e/manual-client.e2e.ts`.

## Alternatives considered

- **Our own client table and secret hashing.** Better Auth already stores, hashes, rotates and checks client secrets at the token endpoint. Rejected.
- **Keep Better Auth's HTTP routes and only add `clientPrivileges`.** The update route would still let a person change a client's metadata outside our validation. Closing the routes and keeping one entry point is simpler to reason about.
- **Count manual clients toward the assistant limit.** A client is not an assistant until someone connects through it, and those connections already count.
