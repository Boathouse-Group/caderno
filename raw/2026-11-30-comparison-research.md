# Comparison research: Notion, OneNote and Obsidian (2026-11-30)

Source: the research behind the comparison page ([#41](https://github.com/Boathouse-Group/caderno/issues/41)). Every claim about another product comes from that product's own documentation, help centre or developer site, all read on 2026-11-30. Quotes are short and were checked word for word against the downloaded page. Caderno's facts come from the wiki pages named below. Third-party plugins and servers are not the products' own features and are left out.

This file is immutable. A later check of the same facts is a new raw file with its own date.

## Caderno

- C1. `wiki/features/mcp-connector.md`: "A remote MCP server, served by the app at `/mcp`".
- C2. `wiki/features/connections-and-oauth.md`: "The authorization uses real OAuth 2.1." `wiki/features/api-tokens.md`: API tokens for "an agent that cannot do OAuth".
- C3. `wiki/features/versions-and-activity.md`: "The version records the connection or the person that made the change."
- C4. `wiki/features/connections-and-oauth.md`: "read only, or read and write" and "all folders, or a list of folders".
- C5. `wiki/features/private-folders-and-protected-notes.md`: a private folder is "invisible to every agent"; a protected note "can be read by agents and never changed by them".
- C6. `wiki/features/skills.md`: "Base skills ship with the product"; "Edit" creates the person's copy.

## Notion

- N1. https://developers.notion.com/guides/mcp/get-started-with-mcp ("Connect to Notion MCP"): the server is `https://mcp.notion.com/mcp`; "Complete the OAuth flow"; the bearer token option is "on Business and Enterprise plans".
- N2. https://www.notion.com/help/notion-mcp ("Connect AI tools to your workspace with Notion MCP"): "MCP tools act with your full Notion permissions."
- N3. https://www.notion.com/help/duplicate-delete-and-restore-content ("Delete & restore content in Notion"): "see clear info about who made each change"; retention depends on the plan.
- N4. https://developers.notion.com/guides/mcp/tools-faqs.md ("Notion MCP tool FAQs"): "whether the edits came from a person, AI, or an MCP client"; "An admin may limit the tools".
- N5. https://developers.notion.com/guides/mcp/tools-search-reference.md ("Search and read information, technical reference"): "expose only the tools an admin selected".
- N6. https://developers.notion.com/guides/mcp/get-started-with-mcp: "can read and update content that you can access".
- N7. https://www.notion.com/help/use-notion-pages-in-chatgpt ("Use Notion pages in ChatGPT & Claude"): "Your usual page permissions apply."
- N8. https://developers.notion.com/reference/patch-page ("Update page"), on page lock: "It does not affect updates through the API."
- N9. https://developers.notion.com/guides/mcp/notion-skills.md ("Use Notion Skills with MCP"): "You can edit the instructions yourself".
- N10. https://developers.notion.com/prompts/setup.md ("Set up Notion for your agent"): the agent creates "a private Agent Operating Guide page". Version 0.0.6, published 2026-10-30.
- N11. https://developers.notion.com/guides/mcp/mcp-security-best-practices.md ("Security best practices"): "Enable confirmation before actions that change content."

Not found in Notion's documentation: a read-only mode or a per-page scope for MCP, and a way to hide pages from the assistant.

## Microsoft OneNote

- M1. https://learn.microsoft.com/en-us/microsoft-agent-365/tooling-servers-overview ("Understand MCP server options in Agent 365"): the listed servers are "(Copilot, Calendar, Mail, SharePoint, OneDrive, Teams, User, and Word)". OneNote is not on the page.
- M3. https://learn.microsoft.com/en-us/graph/api/resources/onenote-api-overview ("Use the OneNote REST API"): "doesn't support app-only authentication."
- M4. https://learn.microsoft.com/en-us/graph/permissions-reference ("Microsoft Graph permissions reference"): "read OneNote notebooks on behalf of the signed-in user"; "read, share, and modify OneNote notebooks".
- M5. https://support.microsoft.com/en-us/onenote/onenote-for-web-help-and-learning/differences-between-using-a-notebook-in-the-browser-and-in-onenote: "View and restore previous versions of a page."
- M6. https://support.microsoft.com/en-us/office/show-authors-in-a-shared-notebook-in-onenote-for-windows-b6a043bd-e46b-4d50-9e96-b6df1b0ce569 ("Show authors in a shared notebook in OneNote for Windows"): author initials under History.
- M7. https://learn.microsoft.com/en-us/graph/api/resources/onenotepage ("onenotePage resource type"): `createdByAppId`, "The unique identifier of the application that created the page".
- M8. https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/protect-your-notes-with-a-password ("Protect your notes with a password"): "Password-protected sections are not included in notebook searches"; add-ons can access them "when they are unlocked".
- M9. https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/how-to-share-a-onenote-notebook ("How to share a OneNote notebook"): "can edit or can view your notebook", for people.
- M10. https://support.microsoft.com/en-us/microsoft-365-copilot/provide-custom-instructions-for-your-microsoft-365-copilot-notebook: "You can edit your instructions at any time." https://support.microsoft.com/en-us/microsoft-365-copilot/compare-microsoft-365-copilot-notebooks-and-microsoft-onenote-notebooks: "Copilot Notebooks is now built into OneNote".

Not found in Microsoft's documentation: an official OneNote MCP server, a way to choose which notebooks an app sees, and how API writes are attributed to people.

## Obsidian

- O1. https://obsidian.md/help/connectors ("Connectors"): "Connectors let you easily give agents access to Obsidian". The page does not mention MCP.
- O2. https://obsidian.md/help/cli ("Obsidian CLI"): "requires the Obsidian app to be running."
- O3. https://obsidian.md/help/sync/version-history ("Version history", Sync): "you can see who last edited the file."
- O4. https://obsidian.md/help/plugins/file-recovery ("File recovery"): "Snapshots are device-specific and remain local to each device."
- O5. https://obsidian.md/help/sync/collaborate ("Collaborate on a shared vault"): "Fine-grained permissions are not supported yet."
- O6. https://obsidian.md/help/connectors: to install the skills by hand, "copy the folders"; the skills cover Obsidian's file formats and the CLI.

Not found in Obsidian's documentation: an official MCP server, per-connection access, who or what made a change when the editor is an AI, and whether the skills can be edited.

## Changing fast

- Notion's setup prompt is versioned (0.0.6) and its MCP tools keep growing.
- Obsidian Connectors are new; Obsidian Headless is in open beta.
- Microsoft's Work IQ MCP is in public preview.
