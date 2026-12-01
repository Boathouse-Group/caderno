---
date: 2026-11-30
origin: product (issues 61 and 62, 2026-11-30), details by engineering
status: accepted
---

# 0131 Obsidian's syntax in the reader

Partly superseded on 2026-12-01 by [decision 0143](0143-formula-limit-and-parallel-embed-reads.md): a page draws at most 2000 formulas, a ` ```math ` block is code, and math in a heading or a wikilink follows the rules there.

## Context

An Obsidian vault of 817 notes was imported into caderno.io, and the reader showed much of its syntax as plain text or rendered it wrong: callouts, highlights, comments, math, inline footnotes, tasks with other marks, heading and block links, note embeds and inline tags; single line breaks joined lines, and blockquotes got quote marks and italics ([#61](https://github.com/Boathouse-Group/caderno/issues/61)). Footnote links went nowhere, because the `user-content-` prefix went on the ids twice and on the links once ([#62](https://github.com/Boathouse-Group/caderno/issues/62)). The reader had no highlight, math, comment or callout plugin. The pipeline stays the one unified/remark pipeline of [decision 0017](0017-unified-remark-markdown-pipeline.md), and images stay placeholders ([decision 0041](0041-security-headers-and-content-security-policy.md), [decision 0049](0049-share-acceptance-and-fifth-milestone-answers.md)).

## Decision

**Scope.** Every syntax of Obsidian's core app and core plugins that the reader showed as text or rendered wrong now renders as in Obsidian, on every page that shows a note's content: the note page, a built-in skill's page, a team skill in the settings and both version histories. This changes the display only: what counts as a tag or a link for the notebook (`extract.ts`, `list_tags`, backlinks) is unchanged, and the data rules (tag rules, `aliases`, markdown links as links) are [#66](https://github.com/Boathouse-Group/caderno/issues/66). Image and file embeds stay out ([decision 0005](0005-no-attachments-text-visuals.md)), and the live results of query and Bases blocks are [#65](https://github.com/Boathouse-Group/caderno/issues/65).

**Two flavours of one renderer.** `renderNote` (`src/lib/markdown/render.ts`) renders notes by default. The legal and docs pages and the emails pass `flavour: 'document'` and get the HTML they had before, apart from the footnote fix below (checked by rendering the three pages in both languages, with and without the legal texts, and a corpus of every new syntax, before and after: the only change is the ids of footnotes, which lost their second prefix).

**The rules.**

- **Line breaks.** A single newline inside a paragraph is a line break ("strict line breaks" off, Obsidian's default), as remark-breaks does it, by a pass of our own (`remarkLineBreaks`): remark-breaks overflowed the call stack on a paragraph of many short lines.
- **Highlights.** `==text==` is a `<mark>`, with markdown inside, the colour emoji form (`==🔴 text==`) included, through remark-highlight-mark. An escaped `\==` stays text.
- **Code.** A fenced block in a language Prism knows is highlighted with Prism's token classes, through refractor, as Obsidian does. Mermaid blocks stay text for the browser to draw.
- **Tasks.** Any one character between the brackets (`- [-]`, `- [~]`, `- [/]`) shows a checked box, read only like the others.
- **Footnotes.** Every id gets the `user-content-` prefix once, from the sanitiser, and every link to a part of the same page gets it too, so a footnote reference opens its footnote and the back link returns; documents get the same fix, for their footnote links only. The footnotes' heading (for screen readers) and the back links' labels follow the reader's language: "Notas de rodapé" and "Voltar à referência 1" in Portuguese, "Footnotes" and "Back to reference 1" in English (`notes_footnotes`, `notes_footnote_back`). A legal or docs page uses the language of its text; an email, rendered by the email tick outside any request, gets English, as before. Inline footnotes `^[text]` are footnotes numbered where they stand, read as micromark-extension-inline-footnote reads them (brackets inside pair up), by a construct of our own (`inline-footnote.ts`) that reads an unclosed `^[` once per paragraph; they nest 4 deep at most.
- **Math.** `$…$` and `$$…$$` render with KaTeX as MathML, which the browser draws with no fonts, styles or scripts; `$$…$$` inside a line is shown as a block. Inline dollars follow Pandoc's rule, as Obsidian does: the opening `$` is followed by a character that is not a space, the closing one follows one and is not followed by a digit, so `$5 to $10` stays text. A formula KaTeX cannot read shows its source in red.
- **Comments.** `%%…%%` hides its text, inline or across blocks; a `%%` left open hides the rest of the note, as in Obsidian. Marks inside code, math and the front matter do not count (`title: 50%% off` keeps the body visible); raw HTML does count, so a comment inside a `<details>` block hides its words.
- **Headings and blocks.** Headings get ids from their text (rehype-slug), always with `h-` in front (`# Intro` is `h-intro`), so that no heading shares an id with a footnote (`fn-1`, `footnote-label`) or an embedded note's element; the links use the same prefix (`anchorOf`). `[[Note#Heading]]`, `[[Note#H1#H2]]` and `[[#Heading]]` open the note at that heading, and `[x](#Heading)` too. A block identifier `^id` at the end of a paragraph or list item, or on its own line after a list, a quote or a table, is hidden and becomes that block's anchor; `[[Note#^id]]` opens the note at the block, with the note's name as its words.
- **Markdown links to notes.** A link without a scheme (`[x](Other%20note.md)`, `[x](../Folder/Note.md#Heading)`) names a note: first from the note's folder, then from the top of the notebook or by its name, with the resolver of [decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md); one that opens no note looks like a missing wikilink. A link that would climb out of a share's folder only resolves from the top.
- **Note embeds.** `![[Note]]`, `![[Note#Heading]]` (the heading and its section) and `![[Note#^id]]` (that block) show the other note's text in a box with a link to it; the paragraph around it splits. The embedded note obeys [decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md): one the reader cannot open looks like a missing link, and its own links and embeds resolve from its own place. An embed nests 3 levels deep at most and a page shows 30 at most, reading at most 20 other notes and 256 KB of embedded text in all (`src/lib/server/notes/note-html.ts`, `MAX_EMBED_CHARS` in `render.ts`; each shown copy counts the whole text of its note and of the embeds inside it, and the loader reads a note once however often it is embedded); past that, and for a note already being shown (a loop), it is a link. A page processes each embedded note once and copies the result for each use. Pages without a note around them (history, skills) show embeds as missing links. An embedded note's names are kept apart from the host's, because remark-rehype gathers definitions and rehype-slug numbers headings over the whole page: its footnotes, link reference definitions (and the references to them), heading ids and block ids all get an `embed-N-` prefix of their own, N being the number of that use. The host's `[x][ref]` keeps the host's definition, `[[#Intro]]` opens the host's heading even when an embedded note has an `Intro` of its own, and a block id written in both notes stays unique. The embedded headings have ids of their own (`embed-N-h-1`) rather than none, because rehype-slug leaves a heading that has an id out of its numbering.
- **Inline tags.** A `#tag`, by the same rule `extract.ts` counts it, is a chip drawn like the tag chips under the title (sun), never inside code or link text. Its class is `note-tag`, so that the tokens Prism writes for the tags of HTML and XML in a code block (`token tag`) do not get the chip.
- **Callouts.** `> [!type]` is a callout for every type and alias of Obsidian's help (note; abstract, summary, tldr; info; todo; tip, hint, important; success, check, done; question, help, faq; warning, caution, attention; failure, fail, missing; danger, error; bug; example; quote, cite), in any case; an unknown type is a note. Text after the marker is the title, with markdown; without it the title is the type as written in title case ("Tldr"), not translated, as in Obsidian. A callout may have no body. `-` makes it a `details` that starts closed and `+` one that starts open, with no script. Callouts nest at any depth, and their body holds markdown, wikilinks and embeds. Each type has its colour and its Lucide icon (Obsidian's icons), drawn by CSS masks from `data:` URLs.
- **Quotes.** A plain blockquote has its border and no quote marks, italics or extra weight.
- **Query and Bases blocks.** ` ```query ` and ` ```base ` show their text as code under a line that says their results are not shown here.

**Libraries.** remark-highlight-mark 1.4, mdast-util-inline-footnote 1.0, micromark-extension-math 3.1 with mdast-util-math 3, rehype-katex 7 (KaTeX 0.16), rehype-slug 6 with github-slugger 2, and refractor 5. Our own code is the glue and what no library does as Obsidian does: the inline math rule (a micromark construct beside the extension's `$$` blocks), inline footnotes and line breaks (see above), comments, callouts (rehype-callouts drops unknown types and titles aliases with their main type), tasks, block identifiers, embeds, tags and markdown links to notes. Everything runs on the server; no client bundle changed, and the Content-Security-Policy is unchanged.

## Consequences

- An imported Obsidian vault reads as it did in Obsidian, apart from images, files and live query results.
- The ids of a note's elements carry `user-content-` and so do the links to them, so a note cannot clobber the page's own names; an address with `#user-content-h-…` opens a heading and one with `#user-content-^…` a block of a note.
- The page of a note with embeds does one more resolve and one read per embedded note, at most 20 notes and 256 KB, and the HTML an embed adds is bounded by the same 256 KB (30 embeds of a 250 KB note once took 19 s and made 15 MB).
- Rendering takes time in proportion to the text: an inline `$` or `^[` that never closes (`Prices $5 and …`) is turned down at once once a scan from an earlier one has run to the end of the paragraph, no part of a wikilink or embed holds `[` (so an unclosed `[[` stops at the next `[`, in `extract.ts` too), a tag is matched against the links in one pass, the comments walk the code spans once, a parent's children are rebuilt once however many links, tags, breaks or images it holds, and allowed HTML nested deeper than 50 tags shows as text. Even so, notes render in a worker with a time limit ([decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md)).
- The editor still highlights CommonMark only ([#61](https://github.com/Boathouse-Group/caderno/issues/61) leaves it for later).
- The app has no dark theme ([design system](../features/design-system.md)); the callouts tint with transparency over the page, so a dark theme would only need new colours.

## Alternatives considered

- **Rendering Obsidian syntax in the browser.** It would add scripts to the reader and break the pages without JavaScript; the server already renders.
- **remark-math as it is.** Its inline math takes `$5 to $` as a formula, which would break prices in ordinary notes.
- **KaTeX's HTML output.** It needs KaTeX's stylesheet and fonts, and inline styles; MathML needs none.
- **rehype-callouts.** It renders unknown types as quotes and titles aliases with the main type ("Abstract" for `[!summary]`), unlike Obsidian, and puts SVG in the note's HTML.
- **Hiding comments node by node.** A comment that spans a list or a code block ends inside it; removing the marked text and parsing again follows Obsidian.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Visuals](../features/visuals.md)
- [Decision 0132: safe HTML in notes](0132-a-short-allowlist-of-html-in-notes.md)
- [Decision 0135: notes render in a worker](0135-notes-render-in-a-worker-with-a-time-limit.md)
- [Architecture overview](../architecture/overview.md)
