---
date: 2026-11-30
origin: product (owner's test in ChatGPT and answers on issue 53, 2026-11-30)
status: accepted
---

# 0127 The comparison for people who use Claude or ChatGPT, with the app tested in ChatGPT

Supersedes [decision 0123](0123-the-comparison-for-people-who-use-claude-or-chatgpt.md), whose rules it restates in full, with the app's "In ChatGPT" cell and the ChatGPT guide changed after the owner's test. [Decision 0122](0122-a-comparison-page-from-official-documentation.md) is superseded in part, as 0123 already said; the rules of 0122 that still hold are restated below too, so this page is the whole rule set. Answers items 1 to 3 of [#53](https://github.com/Boathouse-Group/caderno/issues/53); a listing in ChatGPT's directory is [#15](https://github.com/Boathouse-Group/caderno/issues/15).

The sources: [the research file](../../raw/2026-11-30-comparison-research.md), [its addendum](../../raw/2026-11-30-comparison-research-addendum.md), [the rework research file](../../raw/2026-11-30-comparison-research-rework.md) and [the ChatGPT test record](../../raw/2026-11-30-chatgpt-test.md), all from 2026-11-30.

## Context

The comparison page (`/comparar`) is for people who use Claude or ChatGPT on the web, on the phone or in the desktop app, set things up in a few clicks and never open a terminal ([decision 0123](0123-the-comparison-for-people-who-use-claude-or-chatgpt.md)). Its "In ChatGPT" cell for the app said only what OpenAI's page for custom MCP servers supports ([source G3](../../raw/2026-11-30-comparison-research-rework.md)): full MCP on Business and Enterprise/Edu, Pro read only, web only, and nothing on Free, Go or Plus. The ChatGPT guide still used ChatGPT's old menu names ("Settings", "Apps and Connectors"). On 2026-11-30 the owner connected the app to ChatGPT on the Free plan, on the web in Chrome: ChatGPT listed the folders and created a note. OpenAI's page, read again that day, still does not mention Free, Go or Plus, and says custom MCP servers are added on the web only.

## Decision

### The page

- **A page at `/comparar`**, in pt-PT and EN, linked from the footer's Product column and listed in the sitemap. It compares the app, then Notion, OneNote and Obsidian, in that order.
- **Only the hosted service shows it.** A self-hosted install answers 404 and leaves it out of the sitemap and the footer ([decision 0083](0083-privacy-policy-and-terms-only-on-the-hosted-service.md)).
- **The target reader** is a person who uses Claude or ChatGPT on the web or in the app, with no server and no terminal. Every cell says which assistant and under which conditions, in words that reader uses.
- **Three topics.** Use from an AI assistant ("In Claude", "In ChatGPT", what the assistant can do), the person and the assistant on the same notes (who made each version, access per connection, notes hidden from the assistant, notes it cannot change) and built-in skills (what comes with the product, how a person changes them). "In Claude" and "In ChatGPT" each say whether the product is in the assistant's own list, on which plans and with what. There is no row on how the assistant signs in.

### Sources and claims

- **Official documentation only, for the other products.** Every claim about another product comes from that product's own documentation, help centre or developer site, with a footnote to the source.
- **The app's own claims come from the wiki's feature pages**, and their footnotes link those pages on GitHub. A test by the maintainers counts once a feature page records it with its raw file: the owner's ChatGPT test is source C9, which links [onboarding](../features/onboarding.md), with the title "Test in ChatGPT, Free plan" ("Teste no ChatGPT, plano Free") in each language.
- **"Not in the official documentation" is not "no".** Where the documentation says nothing, the cell says so, and never that the product cannot do it.
- **Third-party plugins and servers are left out.** One sentence says that community plugins and other MCP servers exist, and that the page compares only what each product offers itself.
- **No logos.** Product names appear in text only. The app's name is `PUBLIC_APP_NAME` ([decision 0011](0011-brand-from-configuration.md)).
- **The date of the check is on the page.** The lead says when the comparison was checked, and each source in the list says when it was read. A new check is a new raw file with its own date, and the page's texts change with it.
- **The sources list** shows only the sources the page cites, grouped by product and then by assistant (Claude, ChatGPT).

### The app in ChatGPT

- **The app's "In ChatGPT" cell** says yes, on the web: the person pastes its link in ChatGPT's "Plugins"; it was tested on the Free plan, where it reads and creates notes; on business plans an admin adds it first. It cites C9 (the owner's test) and G3 (OpenAI's page). Notion and OneNote, which are in ChatGPT's directory, keep the tick in that row.
- **The ChatGPT guide** (`/ligar/chatgpt` and the settings) follows the test. A notice says to do it in ChatGPT on the web, since the phone app cannot add one's own plugins yet, that the test was on the Free plan, and that on Business, Enterprise and Edu only an admin can add it. The steps: "Plugins", "Add" and "Add custom MCP server"; "Name", "Server URL" kept under "Connection" with the link, OAuth kept under "Authentication"; "I understand and want to continue" and "Create as a plugin"; the sign-in step every guide shares (sign in, name the connection, choose what it can see and do); then a question about the notes in a new conversation.

### Marks

- Each Notion, OneNote and Obsidian cell starts with a mark: a tick when it works like the app on that line, a short bar when it works in part (or only with a paid add-on, an administrator's consent or a technical setup), and a cross when it is not available or not in the product's official documentation. **The app's cells have none**, in "In ChatGPT" too.
- Each mark is an inline SVG hidden from screen readers and followed by hidden text ("Same as {app}.", "Partly.", "No."); the colours (green, dark yellow, red, tokens of the [design system](../features/design-system.md)) reach WCAG AA for graphics and never carry the meaning alone. A legend sits above the first table.
- Obsidian's cells in "In Claude" and "In ChatGPT" are crosses: its plugin adds skills and does not connect the assistant to the notes.

### Prices and free plans

- A section shows the lowest paid plan for one person, its monthly and yearly amounts, VAT, and what the free plan keeps, its version history and its use from Claude or ChatGPT. A paid plan or add-on of another product is named with the amount its own page showed.
- The other products' amounts, currencies, plan names, free-plan numbers and the date they were read live in an optional `comparison` key of the hosted pricing file (`PRICING_CONFIG`); the app's column comes from the same price and default plan that `/precos` shows. The repository holds only the structure, with zero amounts and a placeholder date, in `config/pricing.example.json`.
- Without the key, or with a malformed one, the section is left out and nothing else changes: the key is validated on its own, so it cannot take the plans' prices down. Facts that are not numbers stay in the messages with their footnotes.

### Texts

- The texts were approved by the owner before the commit, and the page follows [decision 0019](0019-pt-pt-voice-tu.md).

## Consequences

- The other products change fast, so the page goes stale. Checking it again is a manual task, with a new raw file. A claim that cannot be traced to a source cannot be added, and changing a cell means changing its source in the same commit. The sources and dates live in `src/lib/components/site/comparison.ts`.
- The page holds amounts only from configuration: a price change is a change to the hosted pricing file and its `checkedOn`, not a commit. Checking the prices again means a new `checkedOn` and new amounts in the hosted file, with a new raw file when the facts in the messages change.
- A new test of the app in ChatGPT (on Plus, on Go or in the mobile app) is a new raw file, recorded on the onboarding page, and the cell and the guide change with it.
- The test does not prove that the connection survives the expiry of the first access token. OpenAI's page warns that ChatGPT may lose access when OAuth runs without `offline_access`; the server offers that scope ([connections and OAuth](../features/connections-and-oauth.md)), and whether ChatGPT asks for it was not checked.

## Alternatives considered

- **Keep the developer rows and add the assistant rows.** It would leave words the reader does not use on the page. Rejected in 0123.
- **Text without marks.** The rows compare many products at once; a mark lets the reader see the answer before reading the cell. Rejected in 0123.
- **Prices written in the messages.** They would be in the public repository and change with every price list. Rejected in 0123.
- **A bar for Obsidian in Claude and ChatGPT**, since its skills reach the assistant. On the web and on the phone the answer is no, which is what this reader sees. Rejected by the owner in 0123.
- **Keep the app's ChatGPT cell to OpenAI's documentation.** It would tell a Free user that the app may not work, against a test that shows it does. Rejected.
- **A tick in the app's ChatGPT cell.** The app's cells keep no mark, since the marks compare the other products with the app. Rejected by the owner.
- **Name Plus as supported**, since Free works. Nothing tested it and OpenAI's page does not mention it. Rejected.
- **Link C9 to the raw test file.** The app's claims link the wiki's feature pages; the onboarding page records the test and links the raw file. Rejected.
