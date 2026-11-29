---
status: done
phase: v1
updated: 2026-11-29
---

# Onboarding

## Summary

A new person should see their assistant write a note and open it in the browser within minutes. The empty notebook (and only an empty one) shows three live steps, guides for each assistant, optional starter templates, and a built-in skill lets the assistant interview the person.

Built 2026-11-26, proved by `tests/e2e/onboarding.e2e.ts` and `src/lib/server/onboarding/onboarding.spec.ts`.

## Behaviour

### Milestones

`user_milestone` records, once each: first sign-in, the first call of any assistant, the first note an assistant created (and its path), **activation** (that note opened in the browser) and **habit** (an assistant reads the notebook on a later UTC day than its first note). The lifecycle emails use them ([emails](emails.md)).

### The three steps

They are for an empty notebook: they never appear to someone who already has notes (written on the site, imported, from a template, or in a folder shared with them or a team space); the only note that keeps them is the assistant's first one, so "Open it here" can still open it. Until activation, `/notes` shows "Connect your assistant" (the connector link and links to the guides), "Ask it to save something" (a sentence to paste) and "Open it here" (a button to the assistant's first note once it exists). While the first two steps are pending the page checks every three seconds; the "Waiting for your assistant…" dot turns green at the first call. The guide buttons of "Connect your assistant" open the guide in the settings (`/settings/connections?assistant=<client>#connect-assistant`), whose steps link to the token and manual client forms; the public guides stay the landing pages for visitors who are not signed in. Once an assistant is connected (its first call), the first step is done: its number turns into a tick, a tick follows its title (kept on the line of the title's last word), the connection link and the guide buttons are hidden, and the status line "Your assistant is connected" says it once to assistive technology; the link and the guides stay in the settings' Connections tab. The sentence of "Ask it to save something" is in a read-only box that wraps and is as tall as its text, one line for a short text, up to 10 rem, past which it scrolls (the ui-sdk Textarea's `autoResize`, through `CopyField`'s `multiline` option), so the whole prompt can be read before copying; the box takes the keyboard's focus, "Copy" copies all of it, and on a phone the button sits below the box. The connection link keeps its one-line field.

### Guides per assistant

`/ligar/claude`, `/ligar/chatgpt`, `/ligar/cursor`, `/ligar/claude-code`, `/ligar/gemini`, `/ligar/antigravity` and `/ligar/gemini-enterprise`: the connector link, the steps in that assistant (with the exact command or configuration where there is one), a reserved space for a short video, and a note that menu names change. They are public, so they also serve as landing pages ([public site](public-site.md)). The step "Connect your assistant" links to every guide but Gemini Enterprise's, in the settings. Guides for more assistants are tracked in [#21](https://github.com/Boathouse-Group/caderno/issues/21).

The guides have one source, used by the public pages and by the guide in the settings ([connections and OAuth](connections-and-oauth.md)): `connectionGuide` in `src/lib/onboarding/guides.ts` builds each guide (title, intro, notice, sections, steps, commands, fields, the link to another guide) from the messages, and `src/lib/components/guides/ConnectionGuide.svelte` renders it, with the title at level 1 on `/ligar/<client>` and at level 3 in the settings. `src/lib/server/onboarding/guides.ts` gives both the MCP address and Gemini Enterprise's OAuth values. On the public page the guide also has the video space and, signed out, the call to start; in the settings the steps that need a token or a manual client link to their forms. The onboarding step held no guide text of its own, only the list of guides; it now takes the clients and names from the same source (`GUIDE_CLIENTS` and `GUIDE_NAMES`).

- **Claude (approved 2026-11-28, owner):** four steps. In Claude, open "Plugins" in the left menu and press "Add"; choose "Add a custom connector", name it after the app and paste the link; Claude detects the settings by itself, so press "Add" at the bottom; Claude opens the app's sign-in page, where the person signs in and allows the connection. The menu names are Claude's own and stay in English in both languages. A test pins the texts (`src/lib/onboarding/guides.spec.ts`).
- **Gemini:** a notice that, for now, Gemini lets people add their own apps only in the United States, at 18 or over, with a personal Google account and Gemini in English; then Settings, Connected apps, a custom app with the link. If Gemini asks for a client ID and secret, the person creates a [manual OAuth client](connections-and-oauth.md). Links to the Gemini Enterprise guide.
- **Antigravity:** the simplest path is the address alone in `mcp_config.json` (`serverUrl`) and a sign-in in the browser (Antigravity uses CIMD or DCR); the alternative is an [API token](api-tokens.md) in `headers`. A section for Gemini CLI: `gemini mcp add --transport http --header "Authorization: Bearer <token>" <name> <url>`, with a note that Google is replacing it with the Antigravity CLI and it no longer serves personal Pro or free accounts.
- **Gemini Enterprise**, for administrators: create a manual client with the Gemini Enterprise redirect and HTTP Basic, then fill in Google's Custom MCP Server form (MCP Server URL, Authorization URL, Authorization URL Parameters with `&resource=<the MCP address, encoded>`, Token URL, Client ID and secret, Scopes, Enable PKCE Support on, Use HTTP Basic Authentication on), and what to ask for when the organisation's policy blocks custom MCP servers or outgoing traffic. Google's form has no field of its own for `resource`; the server defaults it anyway ([decision 0055](../decisions/0055-a-missing-resource-means-the-mcp-endpoint.md)).
- Every guide gives the address without a trailing slash ([decision 0057](../decisions/0057-discovery-at-the-root-and-one-mcp-address.md)).

### Starter templates

On an empty notebook the person can start from a template, in their language: **Personal project** (index, decisions, next steps, project rules as a folder skill) or **LLM Wiki** (index, log, sources, and skills to ingest, query and tidy, after Andrej Karpathy's pattern). Template notes are marked `is_template` and never count toward the plan; existing notes are never overwritten. Templates live in `src/lib/server/onboarding/templates/<name>/<locale>/`. A "Demo" folder for every new account is tracked in [#2](https://github.com/Boathouse-Group/caderno/issues/2).

### Welcome skill

The built-in skill `welcome-interview` has the assistant ask up to six questions, one at a time, offer what it already knows from its own memory, show the draft, and save only what the person confirms in "About me" / "Sobre mim" ([skills](skills.md)).

## Open questions

- The short videos for each guide: [#22](https://github.com/Boathouse-Group/caderno/issues/22).
- Whether to offer templates at sign-up itself, before the notebook page.

## Related

- [Emails](emails.md)
- [Skills](skills.md)
- [Plans and limits](plans-and-limits.md)
