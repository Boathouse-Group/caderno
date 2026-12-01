---
date: 2026-11-30
origin: product (issue 63, 2026-11-30), details by engineering
status: accepted
---

# 0132 A short allowlist of HTML in notes, the rest as text

## Context

The renderer dropped raw HTML before the sanitiser saw it: a `<details>` block disappeared from the reader with its text, inline tags such as `<u>` and `<kbd>` lost their effect, and `Line one<br>line two` joined the words ([#63](https://github.com/Boathouse-Group/caderno/issues/63)). The editor still showed the text, so the reader and the editor disagreed. Obsidian renders a sanitised subset of HTML, and 19 notes of an imported vault of 817 held raw tags, mostly `<br>`. The issue left two ways open: an allowlist through the sanitiser, or all HTML as text. Either way no text may disappear, and external images and frames stay blocked ([decision 0041](0041-security-headers-and-content-security-policy.md), [decision 0005](0005-no-attachments-text-visuals.md)).

## Decision

- **These tags render**, in notes only ([decision 0131](0131-obsidian-syntax-in-the-reader.md)): `details` (attribute `open` only), `summary`, `kbd`, `sub`, `sup`, `br`, `u`, `mark`, `s`, `del`, `ins`, `small`, `abbr` (attribute `title` only) and `span` (no attributes). Any other attribute of an allowed tag is dropped and the tag still renders, so `<span style="color:red">red</span>` shows "red".
- **Every other tag shows as the text it is**, `div` and `iframe` included: `<div>text</div>` reads "<div>text</div>". So does an allowed tag without its end tag in the same block, or with its end tag in the wrong order (`<u><s>x</u></s>` keeps `<u>` and `</u>` as text). So does an allowed tag nested deeper than 50 tags (`MAX_HTML_DEPTH`), with its end tag: every later pass walks the tree recursively, and 2000 nested `<span>` once made the render throw and the page answer 500. `details` and `summary` render only where blocks stand (the note, a quote, a list item), and words between the tags of a block go in a paragraph. A `summary` renders only directly inside a `details` that renders, as HTML has it; otherwise its tags show as text too, so a `<details>` without its end tag never leaves a `summary` alone in the page (added 2026-12-01, [#67](https://github.com/Boathouse-Group/caderno/issues/67)). HTML comments (`<!-- … -->`) stay hidden, as in HTML; a `<!--` that never closes is text.
- **Nothing parses HTML.** CommonMark already cuts the tags out as `html` nodes; `src/lib/markdown/html-allowlist.ts` matches each one against the tag syntax (CommonMark's, attribute names included, tried at each `<`, so a block of `<a <a <a …` is read once and not once per `<`; the end of a comment is looked for once), pairs start and end tags, and builds an element of our own for each allowed pair with only its allowed attributes. Everything else becomes a text node. remark-rehype still runs without `allowDangerousHtml`, so no raw HTML reaches the HTML step, and rehype-sanitize stays the final guard: its schema for notes adds `u`, `mark`, `small` and `abbr` to the default list, and drops scripts, event handlers, `style` attributes, frames and `javascript:` addresses whatever comes before it.
- **Tests** (`src/lib/markdown/render.spec.ts`): a block element, inline elements, `<br>`, the disallowed tags as text, and the cases that must stay inert: `<script>`, `on*` handlers, `style`, `<iframe srcdoc>`, `<svg onload>`, `<img onerror>`, `javascript:` in HTML and in markdown links, unclosed, misnested and split tags, and 2000 nested `<span>` (no throw, every word kept).
- The legal and docs pages and the emails keep their old handling (raw HTML dropped).

## Consequences

- No text a person writes disappears from the reader; the reader and the editor agree on the words.
- A note in a shared folder cannot run code, style the page or load anything through HTML.
- `<placeholder>` written in prose now shows, where it used to vanish.

## Alternatives considered

- **rehype-raw and the sanitiser alone.** The sanitiser removes a disallowed element but keeps its text, so `<div>` would vanish instead of showing, and an HTML parser re-nests and auto-closes tags, so an unclosed `<details>` would fold the rest of the note away.
- **All HTML as text.** Safe, but `<br>`, `<kbd>` and `<details>` are common in imported notes and Obsidian renders them.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Decision 0131: Obsidian's syntax in the reader](0131-obsidian-syntax-in-the-reader.md)
- [Decision 0041: security headers](0041-security-headers-and-content-security-policy.md)
