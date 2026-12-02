---
date: 2026-12-02
origin: engineering (issue 110, 2026-12-02)
status: accepted
---

# 0151 History and skill pages render in the browser

Partly supersedes [decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0139](0139-a-note-page-parses-its-note-once.md) and [decision 0145](0145-a-slow-note-holds-up-only-its-reader.md). Follows [decision 0150](0150-the-note-page-renders-in-the-browser.md).

## Context

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110) moves the render of a note into the reader's browser. [Decision 0150](0150-the-note-page-renders-in-the-browser.md) did it for the note page. After it, three pages still rendered notes on the server, in the render pool:

- The version history of a note and the history of a team note parsed the shown version for its title, then rendered it (`versionPage`).
- A built-in skill's page (`/skills/<name>`) rendered the skill's text (`renderInWorker`).
- The team settings page rendered every team skill within one budget (`renderAllInWorker`). The page showed only each skill's name, description and link, so that HTML never reached the screen.

The owner's rules for the issue apply here as on the note page: the server decides what the reader may see and sends only that; the browser renders with the same syntax, allowlist, formula limit and time limit, with the plain-text fallback and its notice; the loading state shows only past about 300 ms, with reduced motion and screen readers in mind. The pool and its turns between people ([decision 0142](0142-turns-between-people-and-bounded-parse-work.md)) stay for the jobs that remain.

## Decision

- **Page views render in the browser.** No page view renders a note on the server. The server keeps the parse at write time, the MCP tools and the document pipeline (legal pages, docs, emails). The `render` job kind, `renderInWorker`, `renderAllInWorker`, `versionPage` and the page's words in the `targets` job are gone.
- **The note page keeps its fallback in the pool (owner decision).** A page view parses on the server only in these cases: the note page of a note whose stored page metadata is missing or does not come from its text (a pending parse, one the background job gave up on included, which the view parses unless the text ran out of time for the reader in the last 5 minutes), and a `targets` job for a note on the page that has no stored link targets. These jobs keep the turns between people of [decision 0142](0142-turns-between-people-and-bounded-parse-work.md).
- **A version page sends the markdown and the render input.** Both history pages (`/history/<path>` and `/settings/team/history/<path>`) return the version's markdown (`shown.content`) and `shown.render` from `textRender()` (`src/lib/server/notes/note-html.ts`): `NO_CONTEXT` and the page's words. A version reads no other note, as before: its links and embeds lead nowhere, so no other note's text or path is sent. The page reads no memory of time-outs ([decision 0145](0145-a-slow-note-holds-up-only-its-reader.md)): the browser never reports a time-out back, so the memory would only hold the server's own parses of the current text, and a read per view would rarely find anything.
- **A version shows its own title, given by the browser.** The page asks `NoteBody` for the title (`titleOf`, the note's path), and the browser's render job gives it with the HTML (`renderJob` in `src/lib/markdown/browser/render-job.ts`). The rule is the server's own: `analyzeNote` of the write parse, through `src/lib/markdown/browser/title.ts` (the front matter `title`, else the first `# heading`, else the file name). That part holds the note analysis and its YAML reader and loads on demand, only for a page that asks for a title, so the renderer's core stays as it was (`WIKILINK` and `INLINE_TAG` moved to `link-syntax.ts` for that). The version's heading and the tab show the title once the render is done. Before it, without JavaScript, on the plain-text fallback and past the time limit, they show the note's file name: the server reads no YAML on its event loop, and sends nothing for the version's title. The tab's cache keeps the title with the HTML.
- **The back link names the note by its title now.** `getVersion` returns the current note's title from three fields of its stored page metadata ([decision 0146](0146-the-note-page-reads-what-the-write-stored.md)) when that metadata comes from the note's text, else the stored front matter `title`, else the file name. It reads no targets and parses nothing.
- **A built-in skill's page sends the skill's markdown.** It returns `content` and `render` from `textRender()`, with `NO_CONTEXT`. It reads no memory of time-outs either: the text ships with the app.
- **The team settings page sends no skill text.** It sends each team skill's name, description and path. The skill renders on its note page.
- **The pages render through `NoteBody.svelte`**, as the note page does: the same time limit, plain-text fallback, cache of the last 4 inputs, Sentry report and reload after a deploy. The history pages sit outside the notebook layout, but inside the root layout, which provides `NoteArrival` to every page (`src/routes/+layout.svelte`: `onNavigate`, `afterNavigate` and the pending navigation). So `NoteBody` shows its own loading state over the version's body past the delay, on a first load and when another version is chosen, and the scroll of a reload, of an uncached Back or Forward and the heading of an address's fragment are reached once the version is in place, as on the note page. The notebook layout no longer holds `NoteArrival`. The heading of a version shows the note's file name until the render ends and then the version's title, in the same box with the same line height, so the page does not shift. Each history page keys the body by the note's path and the version, so the text of one version never shows under the header of the next, and a reload of equal page data keeps the body. A built-in skill's page sits in the notebook layout and takes the loading state of a navigation from `NoteArrival`.
- **The `targets` job keeps no tree.** It returns `targetsAt(noteTargetParts(content, title), path, title)`, the same targets a write stores, read for the note's place. No render job follows it on the server.
- **The render pool stays, for parses and targets.** Its callers: the write's parse (`parseWritten`), the background reparse and fill, the read parses (the note page's fallback above, `get_note_metadata`, the outline and section reads) and the note page's `targets` jobs for notes without stored targets. `RenderBudget` keeps the page's time limit and the memory of time-outs, and no longer has a deadline for the wait of several renders. The pool's workers load the renderer's core for the targets, and never KaTeX or Prism: `run-job.ts` imports `render-core.ts`.

## Consequences

- Page views render in the browser, and a page view runs no render in the pool. A slow version or skill costs only the reader's tab. The server parses on a page view only in the note page's fallback cases above.
- A version page shows the version's own title once its render is done, and the note's file name before. A page that asks for a title loads one more part of the renderer, with the YAML reader.
- The team settings page's data no longer holds the HTML of every team skill.
- `scripts/worker-job-cost.ts` measures a parse job in place of the render job ([decision 0144](0144-a-worker-job-costs-what-its-heap-limit-costs.md)).
- New tests: `history-page.spec.ts` and `team-pages-render.spec.ts` (what each load sends, with no pool job and nothing for the version's title), `history-page.svelte.spec.ts` (the title after the render, the file name before, the heading's height unchanged between the two, and the scroll of Back and the heading of an address reached once the version is in place) and `skill-page.svelte.spec.ts` (the pages render in Chromium), `run-job-engines.spec.ts` (the pool's jobs run without KaTeX and Prism), cases in `render-job.spec.ts` (the render's title is `analyzeNote`'s for the corpus and front matter texts), `rendered-html.spec.ts`, `tests/e2e/history-skill-render.e2e.ts`, and cases in `skills-folder.spec.ts`, `note-render.spec.ts` and `timeouts.spec.ts`.

## Alternatives considered

- **Parse the version in the pool for its title.** It keeps a pool job on each view of a version, which this issue removes.
- **Show the note's current title for a version.** It needs no part in the browser, but a version is read as the text it was, so its own title names it.
- **Read the version's front matter `title` on the server for the title before the render.** The server reads YAML only in a worker, since some YAML takes seconds, and the page would send one more value.
- **Render the team skills in the settings in the browser.** The page never showed that HTML, so sending it costs data for nothing.
- **Keep the memory of time-outs on a built-in skill's page.** The text ships with the app and is short, so no reader's text can run out of time there.
