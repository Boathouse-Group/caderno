---
date: 2026-12-01
origin: engineering (review of the reader's render time, 2026-11-30)
status: accepted
---

# 0135 Notes render in a worker, with a time limit

Partly superseded on 2026-12-01 by [decision 0143](0143-formula-limit-and-parallel-embed-reads.md): the notes of one level resolve and are read 4 at a time, with the folder flags read once per notebook per page.

Partly superseded on 2026-12-01 by [decision 0145](0145-a-slow-note-holds-up-only-its-reader.md).

Partly superseded on 2026-12-02 by [decision 0146](0146-the-note-page-reads-what-the-write-stored.md): the note page takes the link and embed targets of a note from what its write stored, and the worker lists them only for the notes without them.

Partly superseded on 2026-12-02 by [decision 0150](0150-the-note-page-renders-in-the-browser.md): the note page renders its note in the reader's browser, with the same time limit, and runs no render job on the server.

Partly superseded on 2026-12-02 by [decision 0151](0151-history-and-skill-pages-render-in-the-browser.md): the version histories and a built-in skill's page render in the reader's browser too, and the team settings render no skill. The pool and its time limit serve parses and `targets` jobs only.

## Context

The reader renders a note on the server, synchronously, with the pipeline of [decision 0131](0131-obsidian-syntax-in-the-reader.md). Notes can be written by other people (a shared folder, a team space), and a review measured notes of 250 KB that held the event loop for seconds: an unclosed `^[` repeated (15 s at 50 KB), `<a ` repeated in a block of HTML (23 s), an unclosed `[[` or `![[` repeated (16 s and 39 s), a paragraph of 128 000 short lines (a stack overflow, so a 500). Each of these has its own fix, with a test at 250 KB in `src/lib/markdown/render.spec.ts`. They also showed that any scanner can be slow on some input nobody tried yet, including the libraries' own: micromark itself reads to the end of a paragraph from every unclosed inline `<!--` (43 s at 250 KB, on `main` too), and merges its plain text pieces with a `splice` per run, which takes seconds on paragraphs where every character starts a construct. While one note renders, every other request of the server waits, whoever made it.

## Decision

- **Notes render in worker threads.** The note page, a built-in skill's page, the team skills in the settings and both version histories render their note in a pool of 2 worker threads (`src/lib/server/render/`), never on the event loop. The legal and docs pages and the emails (`flavour: 'document'`, the site's own texts) stay synchronous.
- **15 seconds of worker time per page.** The limit counts from the moment a worker takes the page's work and covers every step of it: the link and embed targets of the note and of its embedded notes, then the render. Past it the worker is stopped and replaced, and the page shows the note as plain text (escaped, line breaks kept) under the notice `notes_render_fallback`: "Não foi possível formatar esta nota, por isso aparece como texto simples." / "This note could not be formatted, so it shows as plain text." A render that throws, or a worker that dies (each has 384 MB of heap; 250 KB of dense links needs between 256 and 384 MB), shows the same, so a note never makes a page answer 500. A page that waits more than 10 s for a free worker shows the same too.
- **Plain data crosses into the worker.** Functions cannot cross, so the server does what needs the database and the worker what needs the parser. The worker lists the link and embed targets of a note (the same pass as the render, so the targets are the ones the render will ask for); the server resolves them with `resolveLinks` from each note's own place and reads the embedded notes with the reader's scope ([decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)); it does this once per level of embeds, at most 3, so a note without embeds takes two round trips. Then it sends the note, every note it read and where each of their targets goes (paths and hrefs, `NoteContext` in `src/lib/markdown/render-data.ts`), and the worker renders with the same embed rules as before (3 levels, 30 embeds, 20 notes read, 256 KB of text). The embedded notes of one level are read in the order that level names them, so when a limit is reached, a note at a shallower level is read before a deeper one.
- **The renderer imports no translations.** Its own words (image placeholders, the query line, the footnotes' heading and back links) come in as text, `rendererWords(locale)` in `src/lib/markdown/words.ts`, in the language of the request. So the worker loads `render.ts` as it is: Node runs the TypeScript file in development and tests, and the build adds `render-worker.js` to the server output beside `index.js`, as adapter-node adds its own entries (`renderWorker` in `vite.config.ts`, checked by `scripts/check-build.ts`).
- **One log line per fallback**, at `warn`: the note's id (the note page) or the first 16 hex digits of the SHA-256 of its path (the other pages), and the reason (`RenderTimeout`, `RenderFailed`, `RenderBusy`). Never the note's text or path.

## Consequences

- A slow note never holds the event loop, so the rest of the server keeps answering. It can still hold one of the two workers for 15 seconds, and the queue is first in, first out: one person who opens slow notes in several tabs makes other people's pages wait, up to the 10 s after which they show as plain text. A limit per person and a memory of content that ran out of time are [#73](https://github.com/Boathouse-Group/caderno/issues/73).
- A note that takes more than 15 seconds of worker time is read as plain text, and the notice says so; the editor and the assistants see it as before. The note page parsed its note twice inside that time (targets, then render); since [decision 0139](0139-a-note-page-parses-its-note-once.md) it parses it once, and the page costs about 0.3 s for an ordinary note of 250 KB on the development machine. Before that change, such a note took about 2 s on a fast development machine, and 18.6 s on the hosted service's node with half a CPU (100 KB: 6.2 s). The limit was 2 seconds, then 5, and became 15 before the release, together with a CPU limit of 1.5 CPUs for the hosted deployment, so the worker gets a whole core while the main thread answers. Keeping the rendered HTML per note version ([#77](https://github.com/Boathouse-Group/caderno/issues/77)) and a cheaper render ([#78](https://github.com/Boathouse-Group/caderno/issues/78)) would bring these times down.
- A page waits at most 10 s for a free worker, less than the time limit: when both workers render notes near the limit, a third page shows its note as plain text.
- Two workers rendering dense 250 KB notes at once reach about 1.1 GB of memory for the whole process with 512 MB of heap each; with 384 MB each the peak is lower, and the deployment's memory limit must leave room for both workers and the main process.
- The front matter, title, tags and headings of a note are still read on the event loop by `analyzeNote` (`extract.ts`), on the page and when a note is written, with micromark: the slow paths of micromark above reach it too, on `main` as well. A fix there belongs to micromark or to a patch of it, not to this guard.
- A change to the renderer in development loads the guard module again, which stops the old workers; the next render starts new ones with the new code.

## Alternatives considered

- **Only fixing the scanners found.** Each fix stays, but the review found a new slow path in every library it looked at; a time limit holds whatever the cause.
- **A time check inside the renderer.** The slow parts are inside libraries that never yield, so nothing could check the time while they run.
- **A child process per render.** Isolated as well, but slower to start and heavier on memory than two long-lived threads.
- **Rendering everything (documents too) in the worker.** The site's own texts are ours and short; they gain nothing and would wait in the queue.

## Related

- [Decision 0131: Obsidian's syntax in the reader](0131-obsidian-syntax-in-the-reader.md)
- [Decision 0132: safe HTML in notes](0132-a-short-allowlist-of-html-in-notes.md)
- [Decision 0139: a note page parses its note once](0139-a-note-page-parses-its-note-once.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Architecture overview](../architecture/overview.md)
