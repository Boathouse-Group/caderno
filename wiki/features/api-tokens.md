---
status: done
phase: v1
updated: 2026-11-29
---

# API tokens

## Summary

API tokens let an agent that cannot do OAuth reach the connector. They carry the same scope options as a connection and appear in the same settings area.

## Behaviour

- Built 2026-11-26: `/settings/connections` creates and revokes tokens; `src/lib/server/connections.ts` holds the logic; `tests/e2e/settings.e2e.ts` proves it.
- A token looks like `nbk_` followed by 43 random characters. The prefix makes leaked tokens easy to spot. Clients send it as `Authorization: Bearer <token>` to `/mcp`; tokens with the prefix skip OAuth verification and resolve through their SHA-256 hash.
- A person creates a token with a name, an access level (read-only or read-write) and a folder scope (all or a list). The list is chosen as on the consent page: a search first, the five folders changed last without one, the chosen ones always, and the full list without JavaScript ([connections and OAuth](connections-and-oauth.md)).
- **Creating a token needs a sign-in from the last 10 minutes**, as adding access to an existing one does: with an older sign-in the recent sign-in's window opens, then the token is made with what was typed; the action refuses on the server too ([decision 0098](../decisions/0098-new-access-needs-a-recent-sign-in.md)).
- The secret is shown once at creation. The server stores only a hash.
- A token resolves to a scope the same way a connection does, and the same enforcement applies on every tool ([MCP connector](mcp-connector.md)).
- The settings list shows name, scope and last use, and a token can be revoked at any time.
- A token's access and folders can be edited in place, as a connection's: the same token works on, with the new scope from its next request, and more access needs a recent sign-in ([connections and OAuth](connections-and-oauth.md), [decision 0095](../decisions/0095-editing-a-connection-in-place.md)).
- Writes made with a token are tagged with it in the version history ([versions and activity](versions-and-activity.md)).
- Tokens count toward the limit on connected assistants ([plans and limits](plans-and-limits.md)).

## Open questions

- Whether tokens can expire and how a person chooses the lifetime.
- Decided: one settings page, two sections (connected assistants, API tokens), and one list of recently revoked items.

## Related

- [Connections and OAuth](connections-and-oauth.md)
- [Private folders and protected notes](private-folders-and-protected-notes.md)
