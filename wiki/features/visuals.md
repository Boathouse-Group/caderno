---
status: done
phase: v1
updated: 2026-12-27
---

# Visuals

## Summary

Visuals live in the text. The reader renders Mermaid blocks in v1, and Excalidraw drawings come in phase 2. The app stores no attachments and hosts no images ([decision 0005](../decisions/0005-no-attachments-text-visuals.md)).

Progress (2026-11-26): Mermaid blocks render in the reader and in the version history (yours and the team's), through one component, `src/lib/components/notes/NoteHtml.svelte`. Proved by `tests/e2e/poc.e2e.ts` and `tests/e2e/layout.e2e.ts`.

## Behaviour

- A fenced code block with the language `mermaid` renders as a diagram wherever a note's content is shown: the reader and every version in the history. The source stays in the note as text, so an assistant can write and edit it.
- Rendering happens in the browser. The server does not render diagrams ([decision 0017](../decisions/0017-unified-remark-markdown-pipeline.md)).
- A block that fails to render shows the error and the source.
- **Size, and diagrams on a phone.** A diagram is drawn at its natural size and never shrunk to fit (its text stays at Mermaid's 17 px). When it is wider than the reading column, at any screen width, its box scrolls sideways inside the note: the box takes keyboard focus (arrow keys scroll it), the page itself does not move sideways, and a line below it says "Este diagrama não cabe na página: desliza para o lado para o veres todo." ("This diagram is wider than the page: scroll sideways to see all of it."), linked to the box with `aria-describedby`. A full-screen view was considered and not built: it needs a control and a dialog inside sanitised note HTML, and a wide diagram would still scroll inside it on a phone ([decision 0052](../decisions/0052-reading-type-footers-and-wide-diagrams.md)). No script was added, and the Content-Security-Policy is unchanged (`src/lib/markdown/mermaid.ts`, `NoteHtml.svelte`, proved by `tests/e2e/reading.e2e.ts`).
- **Other visuals in text** ([decision 0131](../decisions/0131-obsidian-syntax-in-the-reader.md)): math (`$…$`, `$$…$$`) renders on the server as MathML that the browser draws, with no fonts, styles or scripts; fenced code gets Prism's highlighting in colours that keep 4.5:1 on the code block; callouts are tinted boxes with a bar and a Lucide icon in the colour of their type (blue for note, info and todo, teal for abstract and tip, green for success, orange for question and warning, red for failure, danger and bug, purple for example, grey for quote), the icons drawn by CSS masks from `data:` URLs, which the policy already allows for images. The title and the text stay ink. The app has no dark theme; the tint is a transparent mix over the page, so a dark theme would only change the colours. Note embeds sit behind a grey bar under a link to the embedded note, and highlights use the sun accent.
- Excalidraw (phase 2) will also keep its content as text inside the note. Its design is open, tracked in [#29](https://github.com/Boathouse-Group/caderno/issues/29).
- Notes cannot hold uploaded files or images. Export and import deal with markdown only ([export and import](export-import.md)).
- An image written in a note (`![alt](https://…)`) is never loaded: the reader shows "External image not shown: <alt>" in a dashed box, and the Content-Security-Policy allows images only from the app and `data:` URLs, so a note in a shared folder cannot act as a tracking pixel ([decision 0041](../decisions/0041-security-headers-and-content-security-policy.md)). Beside the placeholder, an image with an absolute `http(s)` address gets a small link, "Open image from <host>", that opens it in a new tab for people who trust its source ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md)): `target="_blank"`, `rel="noopener noreferrer"` and `referrerpolicy="no-referrer"`, so the image's server learns neither the note nor the app, and screen readers hear "(opens in a new tab)". Other addresses (relative, protocol-relative, `data:`, `javascript:`) get no link. The sanitiser allows those three attributes only with those values, and a note cannot set them. Other links to another site open a new tab too, with the referrer the site's policy sends ([decision 0169](../decisions/0169-links-to-other-sites-open-a-new-tab.md)). The image still never loads in the reader, and the policy is unchanged. Mermaid works under that policy (its styles need `'unsafe-inline'` for styles only).

## Open questions

- How Excalidraw content is embedded in a note while staying readable and editable by an assistant: [#29](https://github.com/Boathouse-Group/caderno/issues/29).
- Which Mermaid diagram types and theme settings are enabled.

## Related

- [Notes and folders](notes-and-folders.md)
- [Export and import](export-import.md)
- [Design system](design-system.md)
- [Decision 0052: reading type, footers and wide diagrams](../decisions/0052-reading-type-footers-and-wide-diagrams.md)
- [Decision 0131: Obsidian's syntax in the reader](../decisions/0131-obsidian-syntax-in-the-reader.md)
