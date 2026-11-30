# Comparison research, rework for people who use Claude or ChatGPT (2026-11-30)

Source: the owner-approved rework of the comparison page, for a reader who uses Claude or ChatGPT on the web, on the phone or in the desktop app, with no server and no terminal. It adds sources to `raw/2026-11-30-comparison-research.md` and its addendum, whose ids and entries stand. Every page was read on 2026-11-30, and the quotes are short.

Redacted on purpose: this repository holds no prices. Every price, amount and plan number in the quotes below is replaced with "[price removed]". The prices and free-plan numbers that the page shows are kept outside the repository, in the hosted service's pricing file (the `comparison` key of `PRICING_CONFIG`), and come from that configuration. This file is immutable, like the research it adds to.

## Caderno

- C7. `wiki/features/onboarding.md` ("Onboarding"), the Claude guide: "choose "Add a custom connector", name it after the app and paste the link".
- C8. `wiki/features/skills.md` ("Skills"): "Three delivery layers make sure each client can discover them"; `wiki/features/mcp-connector.md` ("MCP connector"): "connector instructions with the skill index, and the Skills over MCP extension".

## Claude (Anthropic)

- A1. https://support.claude.com/en/articles/11176164-use-connectors ("Use connectors to extend Claude's capabilities | Claude Help Center"), read 2026-11-30: "Web connectors are available for all users on Claude, Cowork, Claude Desktop, and Claude Mobile (iOS and Android)."; "Free users are limited to [price removed] custom connector."; "Installing connectors on mobile is currently in beta."
- A2. https://support.claude.com/en/articles/11175166 ("Get started with custom connectors using remote MCP | Claude Help Center"), read 2026-11-30: custom connectors are available "for users on Free, Pro, Max, Ultra, Team, and Enterprise plans."
- A3. https://claude.com/docs/plugins/overview ("Plugins"), read 2026-11-30: "The directory's plugins appear on Pro, Max, Ultra, Team, and Enterprise plans."; "Chat on the web, desktop, and mobile: its skills, commands, and connectors are available in your conversations".
- A4. https://support.claude.com/en/articles/13837440-use-plugins-in-claude-cowork ("Use plugins in Claude | Claude Help Center"), read 2026-11-30: "Plugins are available to all paid plans (Pro, Max, Ultra, Team, Enterprise)." On editing: organisation-managed and shared plugins cannot be edited; plugins a person uploaded or created can be adjusted in Cowork.

## ChatGPT (OpenAI)

- G1. https://help.openai.com/en/articles/11487775-apps-in-chatgpt ("Connected apps in ChatGPT | OpenAI Help Center"), read 2026-11-30: "App availability depends on the app, your ChatGPT plan, region, workspace, role, model, and ChatGPT interface you use." No cell of the page cites it.
- G2. https://help.openai.com/en/articles/20001256-plugins-in-chatgpt-and-codex ("Plugins in ChatGPT | OpenAI Help Center"), read 2026-11-30: "The plugin directory is available across ChatGPT plans"; plugins can bundle skills and connected apps; "Skills in ChatGPT and Codex may need to be managed separately."
- G3. https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-apps-in-chatgpt ("Connecting custom MCP servers in ChatGPT | OpenAI Help Center"), read 2026-11-30: "Full MCP is only available to Business and Enterprise/Edu users, currently."; "Pro users can connect custom MCP servers with read/fetch permissions."; on mobile, "No - web only."; on Business, only admins and owners can add one. Free, Go and Plus are not mentioned anywhere on the page. The page names the steps as "Plugins", the plus button, "Add custom MCP server", a risk warning, then "Create as a plugin".

## Notion

- N2 (new quotes). https://www.notion.com/help/notion-mcp ("Connect AI tools to your workspace with Notion MCP"), read 2026-11-30: "Connect Claude Desktop or Claude.ai to your Notion workspace."; MCP lets AI apps "read from and write to your Notion pages in real-time".
- N13. https://claude.com/marketplace/connectors/notion ("Notion connector | Claude by Anthropic"; claude.com/connectors/notion redirects there), read 2026-11-30: "Search your workspace, create and update pages, and save your work back to Notion." Made by Notion, marked "Anthropic verified".
- N14. https://developers.notion.com/guides/mcp/get-started-with-mcp ("Connect to Notion MCP"), read 2026-11-30, FAQ "Which Notion plans can use Notion MCP?": "Notion MCP works on every plan."
- N15. https://help.openai.com/en/articles/12532955-notion-app-and-setup-in-chatgpt ("Notion app and setup in ChatGPT"), read 2026-11-30: "The Notion app lets ChatGPT search and read content from Notion pages that your connected account is allowed to access."; "ChatGPT may be able to create or update Notion pages"; "Availability depends on your ChatGPT plan, workspace configuration, and Notion account permissions."
- N16. https://www.notion.com/help/skills-for-notion-agent ("Skills for Notion Agent | Notion Help", heading "Create & manage skills"), read 2026-11-30: "Agents connected to Notion over MCP can load your skills from Notion at the start of each session and pick the right one for the task."; "When you edit a skill in Notion, every connected agent gets the update."; "Set up each agent app separately."; "followed by the built-in defaults: Improve Writing, Proofread, Explain, and Reformat."
- N17. https://claude.com/plugins/notion ("Notion | Claude by Anthropic"), read 2026-11-30: "Notion Skills + Notion MCP server packaged as a Claude Code plugin."
- N18. https://www.notion.com/pricing ("Notion Pricing Plans: Free, Plus, Business, & Enterprise."), read 2026-11-30: "Plus* [price removed] per seat / month" (with "Pay yearly" selected); "Save up to [price removed] with yearly"; "* Plans may not be available for every workspace."; Page history "[price removed]" (Free); File uploads "Up to [price removed]" (Free); the "Skills library" row has a tick in all four plan columns. The page states nothing about VAT.
- N19. https://www.notion.com/help/understanding-block-usage ("Understanding block usage in Notion | Notion Help"), read 2026-11-30: "A workspace with just one person can add up to [price removed] blocks." Older third-party pages, and the claim that the Free plan is unlimited for individuals, are out of date.

## Microsoft OneNote

- M11. https://support.claude.com/en/articles/15183774 ("Connect to Microsoft 365", Claude Help Center), read 2026-11-30: "OneNote isn't supported."; "In every tenant, a Microsoft Entra Global Administrator also needs to grant a one-time consent."; "The Microsoft 365 connector is available on all Claude plans".
- M12. https://help.openai.com/en/articles/20001511-using-onenote-in-chatgpt-and-codex ("Using OneNote in ChatGPT and Codex | OpenAI Help Center"), read 2026-11-30: an "OpenAI-developed" plugin in Plugins; "A managed workspace or Microsoft organization may require administrator approval."; "A connection that can read notes may not have permission to create or edit them."; "Personal notebook operations are limited to notebooks owned by the connected Microsoft account."; "The plugin may not be available for all workspaces."
- M13. https://support.microsoft.com/en-us/topic/a624e692-b78b-4c09-b07f-46181958118f ("What's the difference between the OneNote versions?"), read 2026-11-30: "While all supported versions of OneNote are free to download and use".
- M14. https://www.microsoft.com/pt-pt/microsoft-365/buy/compare-all-microsoft-365-products ("Comparar Todos os Planos e Preços do Microsoft 365 (anteriormente, Office 365) - Microsoft Store Portugal"), read 2026-11-30: "[price removed] gratuito com uma conta Microsoft"; "Microsoft 365 Pessoal | [price removed] | [price removed]". The US version, https://www.microsoft.com/en-us/microsoft-365/buy/compare-all-microsoft-365-products ("Compare Microsoft 365 Plans & Pricing (Formerly Office 365) - Microsoft Store"): "Free [price removed] with a Microsoft account"; Personal carries a "Limited-time offer", "[price removed]". Neither page states anything about VAT.
- M15. https://www.microsoft.com/pt-pt/microsoft-365/basic ("Guia de Utilizador do Microsoft 365 para Utilizadores Individuais | Microsoft 365"), read 2026-11-30: "Microsoft 365 Basic | [price removed] | /ano"; "compre por [price removed] /mês"; "Armazenamento seguro na nuvem | [price removed]"; "As funcionalidades de IA não estão disponíveis no Microsoft 365 Basic."; OneNote "Utilize gratuitamente apenas na Web, iOS e Android". The US version, https://www.microsoft.com/en-us/microsoft-365/basic: "[price removed] /year", "[price removed]/month".

## Obsidian

- O1 (new quotes). https://obsidian.md/help/connectors ("Connectors - Obsidian Help"), read 2026-11-30: for Claude, "Add Obsidian from the official Claude plugin directory."; for ChatGPT, "Add Obsidian from the ChatGPT plugin directory." and "The plugin works in ChatGPT, Codex, and Dots."; the Markdown, Bases and Canvas skills work "in any agent that can read and write files in your vault"; "The `obsidian-cli` skill needs the Obsidian desktop app running with Obsidian CLI turned on". The page does not mention MCP.
- O4 (new quote). https://obsidian.md/help/plugins/file-recovery ("File recovery - Obsidian Help"), read 2026-11-30: snapshots are "kept for [price removed]" by default; "File recovery is a core plugin".
- O7 (new quotes). https://obsidian.md/pricing ("Pricing - Obsidian"), read 2026-11-30: "Free without limits."; "No sign-up required."; Sync "[price removed] USD Per user, per month, billed annually" and "[price removed] USD Per user, per month, billed monthly". The page states nothing about tax.
- O8. https://obsidian.md/sync ("Obsidian Sync"), read 2026-11-30: "Sync Standard | [price removed] | USD | Per user, per month, billed annually | [price removed] | USD | Per user, per month, billed monthly"; "[price removed] synced vault | [price removed] total storage | [price removed] maximum file size | [price removed] version history"; Sync Plus "[price removed]".
- O9. https://obsidian.md/help/sync/plans ("Plans and storage limits - Obsidian Help"), read 2026-11-30: Standard "[price removed]", "[price removed]"; Plus "[price removed]", "[price removed]". No cell of the page cites it.

## Could not confirm from an official page

- Which ChatGPT plans (Free, Go, Plus) can use the app as a custom MCP server: OpenAI's page names only Business, Enterprise, Edu and Pro.
- Which ChatGPT plans can use the Notion and OneNote plugins: OpenAI's pages say availability depends on plan and region and list no plans.
- Whether Notion's four built-in skills reach Claude and ChatGPT over the connector, and whether Notion's skills need a paid Notion plan.
- Whether Obsidian's skills give Claude Desktop (Cowork) access to a vault: Obsidian's page does not name Cowork or Claude Desktop.
- How long OneNote keeps page versions, and what ChatGPT's OneNote plugin sees in password-protected sections.
- Whether VAT is included in any of the three prices: none of the pages says.
- The contents of the Obsidian listings in Claude's and ChatGPT's plugin directories: both need a sign-in, so the cells rest on Obsidian's own page.
