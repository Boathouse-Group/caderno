---
date: 2026-11-30
origin: product (owner's decisions on the comparison rework 2026-11-30)
status: superseded
---

# 0123 The comparison for people who use Claude or ChatGPT

Superseded on 2026-11-30 by [decision 0127](0127-the-comparison-with-the-app-tested-in-chatgpt.md): the app's "In ChatGPT" cell rests on the owner's test on the Free plan as well as on OpenAI's page, the ChatGPT guide follows that test, and 0127 states the whole rule set of the comparison page.

Supersedes in part [decision 0122](0122-a-comparison-page-from-official-documentation.md): its rows on the connector and the sign-in, and its "no prices" rule, go. Everything else in it stands: official documentation only, "not in the official documentation" is not "no", third-party plugins left out, no logos, the hosted service only. The new sources, read on 2026-11-30, are in [the rework research file](../../raw/2026-11-30-comparison-research-rework.md), next to [the research file](../../raw/2026-11-30-comparison-research.md) and [its addendum](../../raw/2026-11-30-comparison-research-addendum.md).

## Context

The first version of `/comparar` spoke to developers: an "Official MCP connector" row and a "How the assistant signs in" row (OAuth, tokens, the Graph API). The people the page is for use Claude or ChatGPT on the web, on the phone or in the desktop app, set things up in a few clicks and never open a terminal. For them "MCP" means nothing, and the sign-in is a click in the assistant in every case they can use. They also ask what each product costs and what its free plan gives, which the page did not say. A new pass over the official pages (Anthropic's and OpenAI's help centres, Notion, Microsoft and Obsidian) found that OneNote is in ChatGPT through an OpenAI-made plugin, that Notion's skills reach Claude and ChatGPT over its connector, and that Obsidian's skills come as a plugin that does not connect the assistant to the notes.

## Decision

- **The target reader** is a person who uses Claude or ChatGPT on the web or in the app, with no server and no terminal. Every cell says which assistant and under which conditions, in words that reader uses.
- **Two rows replace the connector row**: "In Claude" and "In ChatGPT", each saying whether the product is in the assistant's own list, on which plans and with what. "How the assistant signs in" is dropped. The other rows keep their labels with new cells, and the third-party sentence stays.
- **Marks.** Each Notion, OneNote and Obsidian cell starts with a mark: a tick when it works like the app on that line, a short bar when it works in part (or only with a paid add-on, an administrator's consent or a technical setup), and a cross when it is not available or not in the product's official documentation. The app's cells have none. Each mark is an inline SVG hidden from screen readers and followed by hidden text ("Same as {app}.", "Partly.", "No."); the colours (green, dark yellow, red, new tokens of the [design system](../features/design-system.md)) reach WCAG AA for graphics and never carry the meaning alone. A legend sits above the first table. Obsidian's cells in "In Claude" and "In ChatGPT" are crosses: its plugin adds skills and does not connect the assistant to the notes.
- **Prices and free plans from production configuration.** A section shows the lowest paid plan for one person, its monthly and yearly amounts, VAT, and what the free plan keeps, its version history and its use from Claude or ChatGPT. The other products' amounts, currencies, plan names, free-plan numbers and the date they were read live in an optional `comparison` key of the hosted pricing file (`PRICING_CONFIG`); the app's column comes from the same price and default plan that `/precos` shows. The repository holds only the structure, with zero amounts and a placeholder date, in `config/pricing.example.json`. Without the key, or with a malformed one, the section is left out and nothing else changes: the key is validated on its own, so it cannot take the plans' prices down. Facts that are not numbers stay in the messages with their footnotes, since they change with the documentation and not with a price list.
- **The ChatGPT finding for the app itself is on the page.** OpenAI's page for custom MCP servers says that full MCP is only for Business and Enterprise/Edu, that Pro can only read, that it is web only, and it never mentions Free, Go or Plus ([source G3](../../raw/2026-11-30-comparison-research-rework.md)). The app's "In ChatGPT" cell says so, and Notion and OneNote, which are in ChatGPT's directory, get the tick there. Testing the app on other ChatGPT plans, the ChatGPT guide's menu names and a listing in ChatGPT's directory are [#53](https://github.com/Boathouse-Group/caderno/issues/53).
- The texts were approved by the owner before the commit, and the page follows [decision 0019](0019-pt-pt-voice-tu.md).

## Consequences

- The page holds amounts again, but only from configuration: a price change is a change to the hosted pricing file and its `checkedOn`, not a commit. The same file holds every public price of the hosted service.
- The sources list shows only the sources the page cites, grouped by product and then by assistant (Claude, ChatGPT), so the sources only the prices section cites leave with it.
- The prices change faster than the documentation. Checking them again is a manual task: a new `checkedOn` and new amounts in the hosted file, with a new raw file when the facts in the messages change.
- The app's own place in ChatGPT reads worse than Notion's and OneNote's until [#53](https://github.com/Boathouse-Group/caderno/issues/53) is done.

## Alternatives considered

- **Keep the developer rows and add the assistant rows.** It would leave words the reader does not use on the page. Rejected.
- **Text without marks.** The rows compare many products at once; a mark lets the reader see the answer before reading the cell. Rejected.
- **Prices written in the messages.** They would be in the public repository and change with every price list. Rejected.
- **A bar for Obsidian in Claude and ChatGPT**, since its skills reach the assistant. On the web and on the phone the answer is no, which is what this reader sees. Rejected by the owner.
