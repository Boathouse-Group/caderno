---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0008 Connections per agent, with scope chosen at consent

## Context

A person may connect several assistants and wants to limit what each can see and do. Non-technical people need a simple way to do it.

## Decision

Each authorization is a connection with a name, for example "Claude work". At the consent screen the person chooses read-only or read and write, and all folders or some. The server enforces the scope in every tool, and the settings list connections with their last use and a revoke action. API tokens carry the same scope options for agents that cannot use OAuth.

## Consequences

- Every write is traceable to a connection ([versions and activity](../features/versions-and-activity.md)).
- Revoking one assistant does not affect the others.
- Scope logic lives in one place on the server and applies to every tool ([connections and OAuth](../features/connections-and-oauth.md), [API tokens](../features/api-tokens.md)).
- The implementation uses an authorization server with consent references ([decision 0013](0013-better-auth-oauth-provider.md)).

## Alternatives considered

- **One account-wide token per person.** No way to limit a single assistant. Rejected.
- **Scopes defined by the client, not the user.** The person must decide what an assistant sees. Rejected.
