---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0047 "Replace the previous connection" matches the registered client, not its name

## Context

On the connect page, the box "replace the previous connection" was offered for an active connection of a client with the same client id or only the same client name. Any dynamic registration chooses its own name, so a stranger's client named "Claude" could offer to replace, and so revoke, the person's Claude connection.

## Decision

The box is offered only for active connections of the same registered client id (for a client ID metadata document, its URL is the id) and the same connection name (`connectionsOfSameApp` in `src/lib/server/connections.ts`).

## Consequences

- An app that registers a new client on every connection no longer offers to replace the old one; the person revokes it on `/settings/connections`.

## Alternatives considered

- **Matching the redirect address as well as the name.** Anyone can register a client with another app's redirect address.
