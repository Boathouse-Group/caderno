---
status: done
phase: v1
updated: 2026-12-01
---

# Connections and OAuth

## Summary

Every assistant reaches the notebook through a connection: one authorization, with a name and a scope the person chose when connecting. The authorization uses real OAuth 2.1. The server enforces the scope on every tool call.

Built: the OAuth flow (discovery, DCR, CIMD, PKCE, refresh tokens), the connect page, the connection record and its enforcement, the settings page, and manual OAuth clients for assistants that need a client ID and secret. "Allow" and a client's new secret need a recent sign-in ([decision 0101](../decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md)); the whole connection of an assistant through `/connect`, with an old sign-in and with a recent one, is proved by `tests/e2e/recent-sign-in-connect.e2e.ts`.

## Behaviour

### OAuth 2.1

- The connector is an OAuth 2.1 protected resource and the app is its authorization server ([decision 0013](../decisions/0013-better-auth-oauth-provider.md)). The issuer is `<ORIGIN>/api/auth`.
- Discovery: `/.well-known/oauth-protected-resource/mcp` (RFC 9728) names the authorization server, and `/.well-known/oauth-authorization-server/api/auth` (RFC 8414) lists its endpoints. The same authorization server metadata and the OpenID configuration are also served at the bare root (`/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration`) for clients that look there first ([decision 0057](../decisions/0057-discovery-at-the-root-and-one-mcp-address.md)).
- The MCP address is `<ORIGIN>/mcp` without a trailing slash; `/mcp/` answers 308 to it.
- Clients can register dynamically (DCR, open registration) or identify themselves with a client ID metadata document (CIMD, MCP 2026-07-28 profile). Claude.ai requires one of the two, so both are on. Dynamic registration is always anonymous: a session cookie on the request is dropped, so the client is nobody's own.
- A person can also create a manual OAuth client (below) for assistants that take a client ID and secret.
- Grants: the authorization code and the refresh token only. Discovery lists no other, the token endpoint answers `unsupported_grant_type` to `client_credentials`, and a registration keeps only these two ([decision 0058](../decisions/0058-no-client-credentials-grant.md)).
- PKCE with S256 is required. Access tokens are JWTs bound to the MCP resource (`<ORIGIN>/mcp`). A code or refresh token exchanged without `resource` is treated as asking for `<ORIGIN>/mcp` ([decision 0055](../decisions/0055-a-missing-resource-means-the-mcp-endpoint.md)). Clients that ask for `offline_access` (the default scope set includes it) get a refresh token; a retried refresh within 30 seconds gets the same answer.

### The flow, step by step

1. The client calls `/mcp`, gets 401, discovers the authorization server and registers.
2. The browser opens `/api/auth/oauth2/authorize`. Without a session, the person lands on the sign-in page, which says which assistant is asking. The magic link, the sign-in provider and a passkey all bring them back to the sign-in page, which restarts the authorization ([sign-in](sign-in.md)).
3. Signed in, the person always lands on the connect page `/connect` (Better Auth's post-login page). It receives a signed copy of the authorization request and refuses any other.
4. On the connect page the person chooses:
   - a name for the connection, for example "Claude at work" (the client name is pre-filled);
   - read only, or read and write;
   - all folders, or a list of folders (their sub-folders included). Private folders are not offered, and a folder made private later drops out of the scope. The list starts with a search field (a ui-sdk Input; Enter filters and never submits). Without a search it shows the five folders whose notes changed last (in the folder or its sub-folders, among the 500 notes changed last), and with one the folders whose path holds the words, accents ignored; a chosen folder always stays in the list, so it stays in the form. Without JavaScript there is no search and the list is the full one, shown by CSS once "Only some folders" is checked. The checkboxes stay native for that reason: the ui-sdk Checkbox is a button that only toggles after hydration. A box ticked before the scripts finish loading stays ticked and in the form, together with the "Only some folders" choice. The API token form uses the same fields ([API tokens](api-tokens.md)); proved by `tests/e2e/folder-choice.e2e.ts`.
   - The page also shows the address the browser returns to, because a dynamically registered client can choose any display name.
5. "Allow" stores the connection as pending for this browser session, continues the authorization, and answers the consent step at once, because the person already chose the scope. The browser goes back to the client with the code. "Cancel" denies the request.
   - **"Allow" needs a sign-in from the last 10 minutes** ([decision 0101](../decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md)). A person who signed in during this authorization (step 2) has one and sees nothing more. With an older session, "Allow" opens the recent sign-in's window ("Confirm it is you", "To give an assistant access, you need to have signed in within the last 10 minutes. …"): a passkey first when the account has one, else a code by email that says to type it on the page where the assistant is being connected. After it the same form posts again with the name, access and folders chosen, and the flow ends at the client as before. When the server finds the session old after the page opened, the window opens then and the form posts again. Without JavaScript the code's steps show above the form and carry the form's name, access and folders (hidden inputs, checked again with `connectSchema`), so after "Confirmed. Choose "Allow" again." the form shows exactly what was chosen and "Allow" is enough; values that do not validate come back as the narrowest choice (read only, no folder selected), never the page's defaults, and the person chooses again.
   - **The signed request lives 10 minutes** (Better Auth's expiry), the code's round trip included. When it has expired by "Allow", or when the page loads after the code steps, and its signature is still ours, the authorization restarts: the person is sent to `/api/auth/oauth2/authorize` with only the original `client_id`, `redirect_uri`, `response_type`, `scope`, `state`, `code_challenge`, its method and `resource` (never a value of the form), and a person with a session comes straight back to a fresh `/connect`. A request whose signature does not match is still `400 invalid_oauth_request`, and so is "Cancel" after the expiry (`restartExpiredOAuthQuery`, `src/lib/server/oauth-flow.ts`).
   - **A connection set up on the page is for its own client.** `/oauth2/continue` (after the connect page) and a yes at `/oauth2/consent` are refused with 400 when the session's newest pending connection belongs to another client than the request's `client_id` (the callback that picks the connection is not told the client, so the hook checks it). `/oauth2/update-consent` is in `disabledPaths` and answers 404; nothing in the app edits a consent.
   - The server decides: the `allow` action refuses an old session (403) before it makes the pending connection, and Better Auth's hook refuses a yes at `/oauth2/consent` to an old session (`RECENT_SIGN_IN_REQUIRED`), whoever calls it. "Cancel" never needs it. A refusal keeps nothing, so nothing can be replayed; the code works once and the signed request keeps its 10-minute expiry.
   - **The sign-in can turn old during "Allow"**, between the action's check and the hook's check of the consent. The action then answers as when its own check refuses: 403 with `reauth`, so the page opens the recent sign-in's window and posts the same form again, and it removes the pending connection it had just made, which no client got (`discardPendingConnection`). A connection that "replace the previous one" would replace is not touched by such a refusal: it keeps working, and the next "Allow" replaces it. Proved by `src/routes/connect/recent-sign-in.spec.ts` (issue [#52](https://github.com/Boathouse-Group/caderno/issues/52)).
6. The connection id travels inside every access token (claim `cid`, set from Better Auth's consent reference id). The first token use marks the connection active. A token is only accepted for the client the connection was created for (`azp` must match), so two authorizations finishing at the same time in one browser cannot swap scopes.

Every authorization creates a new connection, even for a client the person connected before, so two assistants of the same app can have different scopes. When an active connection of the same client with the same name already exists, the connect page shows it and offers "replace the previous one", checked by default; replacing revokes the old connection (and its refresh tokens, in one transaction) only after the new one exists and the authorization server has given its client the code, so a refused or failed "Allow" (an old sign-in, a plan limit, an error in the flow) leaves the old connection working (decided 2026-11-26, PM; order decided 2026-11-30, issue [#52](https://github.com/Boathouse-Group/caderno/issues/52)). The plan's limit counts the replaced connections as gone when the new one is made, so a person at the limit can replace. Better Auth writes its consent in its own transaction, so the two steps are not one transaction: if the revoke fails after the code was given, "Allow" answers an error, the old connection stays active and the new one stays pending; proved by `src/routes/connect/recent-sign-in.spec.ts`. "The same client" is the same registered client id (for a client ID metadata document, its URL), never only the same client name, which any dynamic registration chooses ([decision 0047](../decisions/0047-replacing-a-connection-matches-the-client.md)).

### The connection record

Table `connection`: name, kind (`oauth` now, `api_token` later), access (`read` or `write`), all folders or the rows of `connection_folder`, status (`pending`, `active`, `revoked`), client id, last use. On every MCP request the server loads the connection and resolves the scope from it, so a revocation or an edit takes effect on the next call, even for an access token that has not expired. The access token carries only the connection id (`cid`) and the client (`azp`), never the access or the folders. Only a pending connection becomes active on its first request; one revoked meanwhile stays revoked.

### Enforcement

The scope applies inside every tool ([MCP connector](mcp-connector.md)). Private folders are never in scope ([private folders and protected notes](private-folders-and-protected-notes.md)).

### Settings

`/settings/connections` opens with the block "Connected assistants" when there is at least one assistant connection: the list of active connections with name, client, access, folders, last use and creation date, and a button to revoke each (with a confirmation). The block has no connector link and no Copy button, since the guide below holds the link. With no connection the block is absent and the page opens straight on "Connect an assistant". Revoked connections stay visible for 30 days in a collapsed list ("N revoked in the last 30 days") directly under the list of connections, or at the end of the page when there is no active assistant connection. Revoking marks the connection revoked and revokes its refresh tokens in the authorization server; its access tokens are refused at `/mcp` from the next request. Last use is recorded at most once a minute.

### Editing a connection

Built 2026-11-28 ([decision 0095](../decisions/0095-editing-a-connection-in-place.md)); proved by `src/lib/server/connections.spec.ts`, `src/lib/server/teams/teams.spec.ts` and `tests/e2e/connection-edit.e2e.ts`.

- Each active connection's card has "Edit" beside "Revoke" (the button's accessible name includes the connection's name). It opens the edit in the card at `?edit=<id>`, with or without JavaScript: "Change its access", the line "To give it more access, you need a sign-in from the last 10 minutes.", the consent screen's choices through the same `ScopeFields` (read only or read and write; all folders or only some, with the same folder picker and search), "Save" and "Cancel". It opens on what the connection has now; a folder that is no longer on offer (deleted, private, no longer shared) is not shown and drops out when saved.
- **The change applies at the assistant's next request**, with the same access token or refresh token: no reconnect and no new sign-in in the assistant. The scope is read from the database on every request and no token carries it (see "The connection record").
- **More access needs a recent sign-in** (10 minutes): read only to read and write, "only some" to "all folders", or a folder that was not chosen. With an older sign-in, "Save" opens the Admin tab's window ("Confirm it is you"): a passkey first when the account has one, else "Send me a code by email"; after the code the edit saves with what was chosen, and nothing opens a new tab. The code's email says to type it in the Assistants and tokens tab and has no link. Without JavaScript, the card shows the code's steps; after "Confirmed. Make the change again." the person saves again. **Less access needs nothing**, "all folders" to some folders included. The server checks it in the edit's transaction.
- A saved edit lands on `?saved=<id>` with "Saved. The change applies from the assistant's next request." in the card. A folder that went away while chosen answers "A folder you chose is no longer available. Check the list and save again."; a connection revoked meanwhile answers "This connection was revoked or no longer exists." Nothing changes in either case.
- An edit is not a new connection: it never meets the assistant limit, and keeps the connection's id, client, history and creation date. A team space hidden from the connection by a team admin's "Revoke all connections" stays hidden: the edit does not offer it ([teams](teams.md)).
- Each change is recorded for the activity view: access, folder choice, folders added and removed, by folder id ([versions and activity](versions-and-activity.md)).

Below the connections, the section "Connect an assistant" lets the person choose an assistant and shows its step-by-step guide, the same guide as the public page `/ligar/<client>` ([onboarding](onboarding.md)):

- The choices are every guide in `GUIDE_CLIENTS` (Claude, ChatGPT, Cursor, Claude Code, Gemini, Antigravity with its Gemini CLI section, GitHub Copilot, Codex, Perplexity, Mistral Vibe, Terminal coding agents and Gemini Enterprise), as links to `?assistant=<client>#connect-assistant`. An old guide name in `?assistant=` (`le-chat`, `vscode`) opens the guide that replaced it. They work without JavaScript; with it, SvelteKit keeps the focus on the link and the scroll where it is (`data-sveltekit-reset="false"`) and replaces the history entry. The page reads the choice from its address, so changing it does not load the page's server data again. The chosen link has `aria-current="true"`, the selection colour and a check mark. Claude is chosen by default, so its steps show without `?assistant=` and without JavaScript (decided 2026-11-27, owner); the last choice is not remembered.
- The guide is the shared one (`connectionGuide` in `src/lib/onboarding/guides.ts`, rendered by `ConnectionGuide.svelte`), with its check date when it has one ([onboarding](onboarding.md)), the notebook's MCP address in a field to copy and in every command, and, for Gemini Enterprise, the authorization URL, its `resource` parameter, the token URL and the scopes. Its title is a level-3 heading and its sections level 4.
- The steps that need a token or a manual client (the token steps of Antigravity, Gemini CLI, Codex, GitHub Copilot's JetBrains, Xcode and Eclipse section and the terminal agents' guide, Gemini's client ID and secret, Gemini Enterprise's first step) end with a link to the form on this page ("Create a token below.", "Create an OAuth client below."), at `#token-new` and `#client-new`. Gemini's link to the Gemini Enterprise guide chooses that guide here instead of leaving the settings.
- Proved by `tests/e2e/settings-guide.e2e.ts`: with no connection, no "Connected assistants" block and Claude's steps visible without a query (also without JavaScript); every assistant among the choices, and the guides of Claude, Claude Code and Gemini Enterprise with the MCP address copied and the same steps and title as `/ligar/<client>` (every guide comes from the same component and source on both pages), the links to the forms, the keyboard, the other sections still there, the choice without JavaScript, and axe at 390 and 1440 px. `tests/e2e/settings.e2e.ts` proves the other side: with a connection, the list without the link or Copy, the revoked line under it, and at the end of the page once no connection is left.

### Manual OAuth clients

For assistants that need a client ID and secret instead of registering themselves: Gemini Enterprise, and Gemini or Antigravity when asked for one ([decision 0056](../decisions/0056-manual-oauth-clients-per-person.md)).

- `/settings/connections`, section "OAuth clients": a name, redirect addresses one per line (buttons add Gemini Enterprise's `https://vertexaisearch.cloud.google.com/oauth-redirect` and Antigravity's `https://antigravity.google/oauth-callback`), and under "Advanced" the client authentication method: HTTP Basic (default) or POST. A client accepts only its own method. Loopback or private-scheme addresses make it a native client, the rest a web client, with Better Auth's redirect rules for each.
- **Creating a client needs a sign-in from the last 10 minutes**, with the same window and the same server check as a new API token ([decision 0098](../decisions/0098-new-access-needs-a-recent-sign-in.md)). **So does a new secret** ([decision 0101](../decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md)): "New secret" opens the window first, then its question; the server refuses an old session (403) and keeps the old secret, and without JavaScript the code's steps show at the top of the page. Deleting a client needs nothing.
- Redirect addresses may use `https://`, an app's own scheme (such as `myapp://`), or `http://` on `localhost`, `127.0.0.1` or `[::1]`. A refusal from Better Auth other than a redirect problem shows a generic "could not do that" notice.
- After creation the page shows once: client ID, client secret, authorization URL, token URL, scopes (`openid profile email offline_access`) and the `resource` value, with a reminder to turn PKCE on. The secret is stored hashed and has no expiry. The values come from the server's answer, so they also show after a plain form post without JavaScript; with JavaScript each new result is announced to screen readers.
- The list shows name, method, client ID, redirect addresses and creation date, with "New secret" (shown once; the old one stops at once) and "Delete" (revokes every connection made through the client, whoever made it, deletes it and revokes again, so a code exchanged in between leaves nothing active). Each button's accessible name includes the client's name. Only clients with a secret (HTTP Basic or POST) are listed; a public client registered by an assistant before manual clients existed is not.
- A client belongs to the person who created them; another person can neither see, rotate nor delete it. Better Auth's client routes answer 404 over HTTP, and the settings page reaches them through `auth.api`. At most 20 clients per person, an abuse cap.
- Every sign-in through a manual client goes through the connect page and creates a normal connection. The clients do not count toward the assistant limit; their connections do ([plans and limits](plans-and-limits.md)).

### Why connections per agent

One person often runs several assistants with different needs: a read-only one for browsing and a read-write one for a project. Separate connections give each its own scope and its own history ([decision 0008](../decisions/0008-connections-per-agent-with-scope.md)).

## Open questions

- Lifetime of access and refresh tokens (today the library defaults).
- Decided 2026-11-28: a person edits the access and folders of a connection in place ([decision 0095](../decisions/0095-editing-a-connection-in-place.md)). Renaming a connection is not part of the edit.
- How the connect page presents folders other people shared.
- Whether revoking should also delete the refresh tokens of that connection in the authorization server, in addition to refusing them at `/mcp`.

## Related

- [API tokens](api-tokens.md)
- [Sign-in](sign-in.md)
- [Private folders and protected notes](private-folders-and-protected-notes.md)
- [Versions and activity](versions-and-activity.md)
- [Plans and limits](plans-and-limits.md)
