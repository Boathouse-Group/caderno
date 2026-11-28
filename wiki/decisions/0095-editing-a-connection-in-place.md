---
date: 2026-11-28
origin: product (owner's criteria for editing a connection, 2026-11-28)
status: accepted
---

# 0095 Editing a connection in place

## Context

A connection's access and folders were chosen once, on the consent screen, and the only way to change them was to revoke the connection and connect the assistant again. The connections feature listed "whether a person can edit the scope of an existing connection" as an open question. The owner decided the edit and its rules.

## Decision

- **Each active connection and API token has "Edit"** in `/settings/connections`, with the consent screen's choices (read only or read and write; all folders or only some), through the same `ScopeFields` component and folder picker. The name and the token stay as they are. The edit opens at `?edit=<id>` in the connection's card, so it works without JavaScript; a saved edit lands on `?saved=<id>` with a notice.
- **The change applies at the next request, with the same token.** Nothing between a token and the access decision holds access or folders: the OAuth access token's claims are only `cid` (the connection) and `azp` (the client), and its `scope` claim holds the OpenID scopes, which no tool reads; an API token resolves through its hash; `/mcp` reads the connection and its folders from the database on every request and builds a server for that request; there is no in-memory cache of scopes. Refresh tokens keep the connection as their reference, so new access tokens follow the edit too.
- **Adding access needs a sign-in from the last 10 minutes**: read only to read and write, "only some" to "all folders", or any folder not chosen before. It uses the Admin tab's window ([decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md)): a passkey first when the account has one, else a code by email (the sign-in page's code, in an email with no link that names the Assistants and tokens tab), and the edit posts again with what was chosen. Without JavaScript the code's steps show in the card and the person saves again. The server decides, in the edit's transaction with the connection's row locked; the page only opens the window early. **Removing access needs nothing.** From "all folders" to some folders is a removal.
- **The activity view records each change** (`connection_change`: the new access when it changed, the new folder choice when it changed, and the folders added and removed by id). The person's activity view shows their own names for those folders, as it shows their note paths; a folder that is gone reads "a folder no longer available". No admin log, team audit log or server log gets folder names or note text from an edit.
- **Edge cases.** An edit is not a new connection: no plan limit applies, and the connection keeps its id, client, token and creation time. A revoked connection (or another person's) cannot be edited. A folder deleted, made private or no longer shared while chosen makes the save fail with a notice, and nothing changes. A team space whose admin revoked the person's connections stays hidden from a connection made before that moment; the edit does not offer it and refuses it ([decision 0028](0028-team-audit-log-and-revocation.md)). Shared folders and team spaces are chosen and removed like own folders, as mounts.
- The same on the hosted service and on a self-hosted install.

## Consequences

- An assistant's tool list changes with the edit, but a client that cached the list sees new write tools only when it asks for the list again; a removed write tool is refused at once ("tool not found"), as a removed folder is refused by every read, list, search and write tool.
- The recent sign-in's server steps (`recentSignInState`, `sendCodeAction`, `confirmCodeAction`) and its window (`RecentSignInDialog.svelte`) are shared by the Admin tab and the connections page.
- Migration `0017` adds `connection_change`.

## Alternatives considered

- **Revoke and connect again.** The owner's starting point: it loses the connection's history and forces a new sign-in in the assistant.
- **Access in the token's claims.** It would need new tokens after every edit, and an edit that removes access would wait for the old token to expire.
- **A recent sign-in for every edit.** Removing access is never a risk, so it needs no proof.
