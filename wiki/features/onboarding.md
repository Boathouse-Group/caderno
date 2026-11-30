---
status: done
phase: v1
updated: 2026-11-30
---

# Onboarding

## Summary

A new person should see their assistant write a note and open it in the browser within minutes. Every new account starts with a Demo folder that shows what a note can do. The empty notebook (and only an empty one, the Demo folder aside) shows three live steps, guides for each assistant, optional starter templates, and a built-in skill lets the assistant interview the person.

Built 2026-11-26, proved by `tests/e2e/onboarding.e2e.ts` and `src/lib/server/onboarding/onboarding.spec.ts`.

## Behaviour

### Milestones

`user_milestone` records, once each: first sign-in, the first call of any assistant, the first note an assistant created (and its path), **activation** (that note opened in the browser) and **habit** (an assistant reads the notebook on a later UTC day than its first note). The lifecycle emails use them ([emails](emails.md)). Two more mark work done once per account: `demo_created_at` (the Demo folder, below) and `welcome_due_at`, set at sign-up for the email tick to send the welcome email ([decision 0128](../decisions/0128-the-welcome-email-goes-from-the-email-tick.md)).

### The three steps

They are for an empty notebook: they never appear to someone who already has notes (written on the site, imported, from a template, or in a folder shared with them or a team space); the notes of the Demo folder do not count, and the only other note that keeps them is the assistant's first one, so "Open it here" can still open it. Until activation, `/notes` shows "Connect your assistant" (the connector link and links to the guides), "Ask it to save something" (a sentence to paste) and "Open it here" (a button to the assistant's first note once it exists). While the first two steps are pending the page checks every three seconds; the "Waiting for your assistant…" dot turns green at the first call. The guide buttons of "Connect your assistant" open the guide in the settings (`/settings/connections?assistant=<client>#connect-assistant`), whose steps link to the token and manual client forms; the public guides stay the landing pages for visitors who are not signed in. Once an assistant is connected (its first call), the first step is done: its number turns into a tick, a tick follows its title (kept on the line of the title's last word), the connection link and the guide buttons are hidden, and the status line "Your assistant is connected" says it once to assistive technology; the link and the guides stay in the settings' Connections tab. The sentence of "Ask it to save something" is in a read-only box that wraps and is as tall as its text, one line for a short text, up to 10 rem, past which it scrolls (the ui-sdk Textarea's `autoResize`, through `CopyField`'s `multiline` option), so the whole prompt can be read before copying; the box takes the keyboard's focus, "Copy" copies all of it, and on a phone the button sits below the box. The connection link keeps its one-line field.

### Guides per assistant

`/ligar/claude`, `/ligar/chatgpt`, `/ligar/cursor`, `/ligar/claude-code`, `/ligar/gemini`, `/ligar/antigravity`, `/ligar/vscode`, `/ligar/codex`, `/ligar/perplexity`, `/ligar/le-chat` and `/ligar/gemini-enterprise`: the connector link, the steps in that assistant (with the exact command or configuration where there is one), a reserved space for a short video, and a note that menu names change. They are public, so they also serve as landing pages ([public site](public-site.md)). The step "Connect your assistant" links to every guide but Gemini Enterprise's, in the settings. Guides for more assistants, after the four of [#21](https://github.com/Boathouse-Group/caderno/issues/21), are tracked in [#49](https://github.com/Boathouse-Group/caderno/issues/49).

The guides have one source, used by the public pages and by the guide in the settings ([connections and OAuth](connections-and-oauth.md)): `connectionGuide` in `src/lib/onboarding/guides.ts` builds each guide (title, intro, notice, sections, steps, commands, fields, the link to another guide) from the messages, and `src/lib/components/guides/ConnectionGuide.svelte` renders it, with the title at level 1 on `/ligar/<client>` and at level 3 in the settings. `src/lib/server/onboarding/guides.ts` gives both the MCP address and Gemini Enterprise's OAuth values. On the public page the guide also has the video space and, signed out, the call to start; in the settings the steps that need a token or a manual client link to their forms. The onboarding step held no guide text of its own, only the list of guides; it now takes the clients and names from the same source (`GUIDE_CLIENTS` and `GUIDE_NAMES`).

- **Claude (approved 2026-11-28, owner):** four steps. In Claude, open "Plugins" in the left menu and press "Add"; choose "Add a custom connector", name it after the app and paste the link; Claude detects the settings by itself, so press "Add" at the bottom; Claude opens the app's sign-in page, where the person signs in and allows the connection. The menu names are Claude's own and stay in English in both languages. A test pins the texts (`src/lib/onboarding/guides.spec.ts`).
- **ChatGPT ([decision 0127](../decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md)):** a notice to do it in ChatGPT on the web (the phone app cannot add one's own plugins; OpenAI: "No - web only"), that it was tested on the Free plan, and that on Business, Enterprise and Edu only an admin can add it. Then five steps: "Plugins", "Add" and "Add custom MCP server"; the app's name under "Name", "Server URL" kept under "Connection" with the link, OAuth kept under "Authentication"; "I understand and want to continue" and "Create as a plugin"; the shared sign-in step, as in the other guides; in a new conversation, a question about the notes ("List my folders in {app}"). The menu names are ChatGPT's own, in English in both languages. Sources: the owner's test on 2026-11-30 (ChatGPT Free, web, Chrome: ChatGPT listed the folders and created a note) and OpenAI's page, both in [the test record](../../raw/2026-11-30-chatgpt-test.md). The mobile and desktop apps and the other plans were not tested. This paragraph is the page the comparison cites for the test (source C9). A test pins the texts (`src/lib/onboarding/guides.spec.ts`).
- **Gemini:** a notice that, for now, Gemini lets people add their own apps only in the United States, at 18 or over, with a personal Google account and Gemini in English; then Settings, Connected apps, a custom app with the link. If Gemini asks for a client ID and secret, the person creates a [manual OAuth client](connections-and-oauth.md). Links to the Gemini Enterprise guide.
- **Antigravity:** the simplest path is the address alone in `mcp_config.json` (`serverUrl`) and a sign-in in the browser (Antigravity uses CIMD or DCR); the alternative is an [API token](api-tokens.md) in `headers`. A section for Gemini CLI: `gemini mcp add --transport http --header "Authorization: Bearer <token>" <name> <url>`, with a note that Google is replacing it with the Antigravity CLI and it no longer serves personal Pro or free accounts.
- **Gemini Enterprise**, for administrators: create a manual client with the Gemini Enterprise redirect and HTTP Basic, then fill in Google's Custom MCP Server form (MCP Server URL, Authorization URL, Authorization URL Parameters with `&resource=<the MCP address, encoded>`, Token URL, Client ID and secret, Scopes, Enable PKCE Support on, Use HTTP Basic Authentication on), and what to ask for when the organisation's policy blocks custom MCP servers or outgoing traffic. Google's form has no field of its own for `resource`; the server defaults it anyway ([decision 0055](../decisions/0055-a-missing-resource-means-the-mcp-endpoint.md)).
- **VS Code with GitHub Copilot, Codex, Perplexity and Le Chat** (issue #21): each one signs in with OAuth, as the other guides do: the person pastes the link, signs in to the app and allows the connection. The menu labels are the product's own, in English and in quotes in both languages. A test pins the texts of the four (`src/lib/onboarding/guides.spec.ts`).
  - **VS Code:** a notice that with Copilot Business or Copilot Enterprise an administrator must first turn on the "MCP servers in Copilot" policy; then the Command Palette, "MCP: Add Server", "HTTP (HTTP or Server-Sent Events)", the link, the server ID (the app's name as a slug), "Global" then "Copilot Global", the trust request, and the sign-in.
  - **Codex:** three sections. Codex CLI: `codex mcp add <name> --url <link>`, then `codex mcp login <name>` and the sign-in. The editor extension, which reads the same configuration: the gear menu, "MCP servers", "Add server", "Streamable HTTP", "Restart extension" and "Authenticate". An [API token](api-tokens.md) in `~/.codex/config.toml` with `bearer_token_env_var`, the alternative Codex documents.
  - **Perplexity:** a notice that in an organisation an administrator must first turn on "Allow members to add custom connectors"; then "Plugins", "Add custom", "Add MCP connector", "Remote", the name and link, "OAuth" under "Advanced", "Add", and the connector's card to sign in.
  - **Le Chat:** a notice that only an administrator can add connectors, and that on a Free, Pro or Student account the account's owner is the administrator; then "Connectors", "+ Add Connector", the "Custom MCP Connector" tab, a name of letters and digits only (the form refuses spaces and special characters), the link, "Connect" and the sign-in.
  - **Sources**, read on 2026-11-30: VS Code, <https://code.visualstudio.com/docs/copilot/customization/mcp-servers> and <https://code.visualstudio.com/docs/agents/reference/mcp-configuration>; the Copilot policy, <https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp/extend-copilot-chat-with-mcp>; Codex, <https://learn.chatgpt.com/docs/extend/mcp?surface=cli> and `?surface=ide` (developers.openai.com/codex/mcp redirects there); Perplexity, <https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors>; Le Chat, <https://docs.mistral.ai/le-chat/knowledge-integrations/connectors/mcp-connectors>. That Mistral page now speaks of "Work" and never of Le Chat, and says only "Open the Connectors page"; the side panel comes from Mistral's help centre, and third-party guides name the menu "Intelligence" or "Context".
  - **Not tested here:** the real sign-in of these four products was not tried from this repository. The steps come from the documentation above, and the server side is the same OAuth flow the other guides use.
- Every guide gives the address without a trailing slash ([decision 0057](../decisions/0057-discovery-at-the-root-and-one-mcp-address.md)).

### Starter templates

On an empty notebook the person can start from a template, in their language: **Personal project** (index, decisions, next steps, project rules as a folder skill) or **LLM Wiki** (index, log, sources, and skills to ingest, query and tidy, after Andrej Karpathy's pattern). Template notes are marked `is_template` and never count toward the plan; existing notes are never overwritten. A starter vault is written in one transaction, like the Demo folder ([decision 0112](../decisions/0112-starter-notes-written-in-one-transaction.md)). Templates live in `src/lib/server/onboarding/templates/<name>/<locale>/`. The templates are offered while the person has no notes besides the Demo folder's.

### The Demo folder

[Decision 0107](../decisions/0107-a-demo-folder-for-every-new-account.md). Every new account starts with a folder "Demo" (the same name in both languages), written in the language of the sign-up, that the person deletes like any folder.

- **Notes.** `Demo.md`, the folder's MOC, which says what a MOC is, how the person and the assistant use it, lists the notes and has an example "Where the work is" section ("Onde está o trabalho"); a long welcome note ("Welcome", "Boas-vindas") on what the product is, how it differs from an assistant's own memory (a table), why to keep the work there, the three steps, sentences to paste ("Start a session on the Demo folder", "Get to know me", a rule saved as a skill, a diagram) and what a note can hold; "Mermaid diagrams" ("Diagramas Mermaid") with three diagrams; "Built-in skills" ("Skills incluídas"): the five built-in skills, editing one as one's own copy, and adding a skill for everything; "How skills work" ("Como funcionam as skills"): where skills live, the folder's skill, how the assistant finds skills, writing one and safety; the example `Playbook.md` and its folder skill `Skills/playbook.md`, as [`session-start-playbook`](skills.md) writes them. The notes link each other with wikilinks and show tags (all share `demo`), front matter, tables and task lists. Files in `src/lib/server/onboarding/demo/<locale>/Demo/`, with `{{app}}` replaced by the configured brand; no link to the hosted service and no plan number.
- **When.** At sign-up, in the `user.create.after` hook, by any sign-up method; the review account gets it in English. Never on an existing account. Once per account (the `demo_created_at` milestone): after the person deletes the folder, its notes are in the recycle bin and nothing writes them again. A failure is logged and the sign-up goes on. The notes are written in one transaction, inside the sign-up request, so the folder is complete on the first page; it adds about 37 ms to the sign-up ([decision 0112](../decisions/0112-starter-notes-written-in-one-transaction.md)).
- **Limits.** The notes never count toward the note limit and are ignored by the lifecycle emails, like starter-vault notes (`is_template`); they count toward the reasonable-use storage cap like every note ([plans and limits](plans-and-limits.md)). Notes added to the folder count as usual.
- **Onboarding.** They are marked `is_demo` and do not make the notebook "have notes": the three steps and the templates still show. They appear in Recent and in the sidebar.
- **Descriptions.** Each note of the Demo folder and of the starter vaults carries a `description` in its front matter (the Skills notes already had one), and the Demo MOC adds it to each line of its notes list. This applies to new accounts only: existing Demo folders are not changed.
- **Self-hosted.** The same folder, with the install's brand.

Proved by `src/lib/server/onboarding/demo.spec.ts` and `tests/e2e/demo-folder.e2e.ts`. `scripts/demo-signup-timing.spec.ts` measures what it adds to the sign-up.

### Welcome skill

The built-in skill `welcome-interview` has the assistant ask up to six questions, one at a time, offer what it already knows from its own memory, show the draft, and save only what the person confirms in "About me" / "Sobre mim" ([skills](skills.md)).

## Open questions

- The short videos for each guide: [#22](https://github.com/Boathouse-Group/caderno/issues/22).
- Whether to offer templates at sign-up itself, before the notebook page.

## Related

- [Decision 0107: a Demo folder for every new account](../decisions/0107-a-demo-folder-for-every-new-account.md)
- [Decision 0112: starter notes written in one transaction](../decisions/0112-starter-notes-written-in-one-transaction.md)
- [Visuals](visuals.md)
- [Emails](emails.md)
- [Skills](skills.md)
- [Plans and limits](plans-and-limits.md)
