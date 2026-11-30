---
date: 2026-11-30
origin: product (owner's decisions 2026-11-30)
status: accepted
---

# 0122 A comparison page from official documentation

Partly superseded on 2026-11-30 by [decision 0123](0123-the-comparison-for-people-who-use-claude-or-chatgpt.md): the page is for people who use Claude or ChatGPT, "In Claude" and "In ChatGPT" replace the connector row, the sign-in row goes, the other products' cells carry marks, and a prices section comes from the hosted pricing file. The rest stands as decided here.

Answers [#41](https://github.com/Boathouse-Group/caderno/issues/41). The sources, read on 2026-11-30, are in [the research file](../../raw/2026-11-30-comparison-research.md) and, for two claims checked later (sources N12 and O7), in [its addendum](../../raw/2026-11-30-comparison-research-addendum.md).

## Context

People who already keep notes in Notion, Microsoft OneNote or Obsidian ask how the app differs when an AI assistant works on the same notes. The public site had no answer, and the [public site](../features/public-site.md) rule says it makes no claim about another product that cannot be proved.

## Decision

- **A page at `/comparar`**, in pt-PT and EN, linked from the footer's Product column and listed in the sitemap. It compares four products, the app first, then Notion, OneNote and Obsidian, on three topics: use from an AI assistant (the official MCP connector, how the assistant signs in, what it can do), the person and the assistant on the same notes (who made each version, access per connection, notes hidden from the assistant, notes the assistant cannot change) and built-in skills (what comes with the product, how a person changes them).
- **Only the hosted service shows it.** A self-hosted install answers 404, leaves it out of the sitemap and the footer, as with the privacy policy and the terms ([decision 0083](0083-privacy-policy-and-terms-only-on-the-hosted-service.md)): the page describes the hosted service and is part of how the company presents it.
- **Official documentation only.** Every claim about another product comes from that product's own documentation, help centre or developer site, with a footnote to the source. The app's own claims come from the wiki's feature pages and link to them on GitHub.
- **"Not in the official documentation" is not "no".** Where the documentation says nothing, the cell says so, and never that the product cannot do it.
- **Third-party plugins and servers are left out.** One sentence says that community plugins and other MCP servers exist, and that the page compares only what each product offers itself.
- **No prices and no logos.** Product names appear in text only, with no brand marks; a paid plan or add-on is named as paid, without an amount. The app's name is `PUBLIC_APP_NAME` ([decision 0011](0011-brand-from-configuration.md)).
- **The date of the check is on the page.** The lead says the comparison is as checked on 30 November 2026, and each source in the list says when it was read. A new check is a new raw file with its own date, and the page's date and texts change with it.
- The texts were approved by the owner before the commit, and the page follows [decision 0019](0019-pt-pt-voice-tu.md).

## Consequences

- The other products change fast (Notion's setup prompt is versioned, Obsidian's Connectors are new, Microsoft's MCP servers are in preview), so the page goes stale. Checking it again is a manual task, with a new raw file.
- A claim that cannot be traced to a source cannot be added. Changing a cell means changing its source in the same commit.
- The layout's `legal` value and `SiteFooter.svelte`'s `legal` prop, named in decision 0083, are now `hosted`, since they also gate the comparison link. The content pages' `{{#if legal}}` blocks are unchanged.
- The page's sources and dates live in code (`src/lib/components/site/comparison.ts`), kept in step with the raw file.

## Alternatives considered

- **Show the page on every install.** A self-hosted install would present the hosted service's comparison as its own. Rejected.
- **Count third-party MCP servers as the products' features.** They are not the products' own, and change without notice. Rejected.
- **A plain "No" where the documentation is silent.** It would claim more than the sources prove. Rejected.
