---
date: 2026-12-01
origin: engineering (issue #78, 2026-12-01)
status: accepted
---

# 0139 A note page parses its note once

The cause of the extra time of a job in the worker, left open below, is in [decision 0144](0144-a-worker-job-costs-what-its-heap-limit-costs.md): the worker's old-generation limit of 384 MB.

Partly superseded on 2026-12-02 by [decision 0146](0146-the-note-page-reads-what-the-write-stored.md): the targets pass runs only for the notes of a page without stored targets, and the render of a note with stored targets parses the note itself, still once per page.

Partly superseded on 2026-12-02 by [decision 0150](0150-the-note-page-renders-in-the-browser.md): the note page runs no render job on the server, so no render takes the trees its `targets` jobs keep.

Partly superseded on 2026-12-02 by [decision 0151](0151-history-and-skill-pages-render-in-the-browser.md): no page renders on the server, and the `targets` job carries no words and keeps no tree.

## Context

The 1.2.0 note page cost about 2.2 times the 1.1.1 render of the same note ([#78](https://github.com/Boathouse-Group/caderno/issues/78)). A profile of an ordinary 250 KB note (headings, paragraphs, lists, links, wikilinks, code, tables, callouts, math), each step of the pipeline timed in one process on the development machine, gave 581 ms against 233 ms for 1.1.1:

- the targets pass of [decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md): 240 ms, of which 172 ms parse the note;
- the render: 341 ms, of which 168 ms parse the note again, 67 ms for our steps on the markdown tree and 106 ms for the HTML steps and the output.

The parse costs the same as in 1.1.1. Past the two parses, the cost was the walks of the tree: unist-util-visit names a function for every node it visits, for its stack traces, so each walk of a 250 KB note took about 4.5 ms whatever it did, and the page made about twenty of them (our steps, rehype-slug and rehype-katex). The data copied in and out of the worker was not a large part.

## Decision

- **The render is two stages.** The first prepares the note: it parses the note and turns the syntax that needs no other note into what the reader shows (comments, front matter, title, images, the allowed HTML, callouts, tasks, footnotes, block ids, queries, highlights and math; `prepareTree` in `src/lib/markdown/render.ts`, `remarkObsidianBlocks` in `obsidian.ts`). The second resolves embeds, links and tags (`remarkObsidianLinks`), then makes the HTML.
- **The targets pass prepares each note as its render will, and keeps the tree.** The targets job carries the page's words and, for the shown note, its title. `noteLinkTargets` prepares the note, reads its link and embed targets from the tree without changing it (`linkTargets`: the targets the second stage asks for when nothing resolves, in the same order), and keeps the tree in the worker. The render takes the tree whose note text, path, title and words are the same, so the note and each embedded note are parsed once per page.
- **The kept trees are bounded.** They hold at most 512 KB of note text (a note and its embeds), the oldest go first, the note's render drops them all when it ends, and a render that finds no tree drops them before it parses. A render that finds no tree (its targets ran on the other worker, another page took the room, a page without a targets pass) prepares the note itself, with the same result.
- **The renderer's walks use a faster `visit`** (`src/lib/markdown/visit.ts`): the same order and the same answers from the visitor as unist-util-visit, without the name of each node. The heading ids are rehype-slug's rule on that walk (`rehypeHeadingIds`), and rehype-katex runs on each math element alone (`rehypeMath`) instead of walking the whole page.
- **A test holds the cost** (`src/lib/markdown/render-cost.spec.ts`). It counts the parses of a page (one per note) and checks that the page costs less than 2.5 bare parses (remark-parse and remark-gfm) of the same 100 KB note, measured in the same run, the two alternating and each the fastest of 9. A ratio to a parse on the same runner holds on a slow CI runner, where an absolute time does not. The page measures about 1.4 bare parses here, and 2.2 when it parses its note twice; on one CPU single runs measured from 0.8 to 2.3, so the bound leaves room for noise, and the count of parses catches a second parse exactly.

## Consequences

- The HTML is the same as before, byte for byte: the render tests pass unchanged, and a comparison of 153 notes rendered as the note page does (mixed notes, hostile shapes at 3 KB and 60 KB, edge cases of embeds, comments, titles, callouts, tasks, tables and math) found no difference in the HTML or in the targets.
- The cost, measured on the development machine, medians of 9 pages (scripts that run the page's two jobs through the real pool, and the 1.1.1 `renderNote` in process, on the same generated note), is in the table below.

| Note   | 1.1.1, in process | 1.2.0 page, through the pool | This page, through the pool | This page, in process |
| ------ | ----------------- | ---------------------------- | --------------------------- | --------------------- |
| 250 KB | 222 to 229 ms     | 728 ms                       | 312 to 323 ms               | 240 to 251 ms         |
| 100 KB | 93 ms             | 274 ms                       | 117 ms                      |                       |

- In one process the page costs about 1.05 to 1.1 times the 1.1.1 render. Through the pool it costs about 1.26 times at 100 KB and 1.4 times at 250 KB: the targets job takes about 60 ms more in the worker than in the main thread at 250 KB. The size of the worker's young generation is not the cause (32 MB and 64 MB give the same time); the cause is not found yet ([issue #82](https://github.com/Boathouse-Group/caderno/issues/82)). The parse is about three quarters of the cost, as in 1.1.1.
- A page whose two jobs run on different workers parses its note twice, as before; with one page at a time both go to the first free worker.
- rehype-slug is no longer used by the renderer; it stays in `package.json` until a change that updates the lockfile removes it.

## Alternatives considered

- **Sending the tree from the targets job back with the targets, and in again with the render job.** It copies the largest object of the page twice through the main thread, which then spends its own time on it.
- **A light walk of the note text for the targets, without a tree.** It would have to repeat what every step does to the text (comments, HTML, image text, links that hide words), and a target it missed would show as a missing link.
- **Pinning a page's jobs to one worker in the pool.** It changes the pool for a small gain under load, and the pool is changing for the queue priorities of [#72](https://github.com/Boathouse-Group/caderno/issues/72).

## Related

- [Decision 0135: notes render in a worker, with a time limit](0135-notes-render-in-a-worker-with-a-time-limit.md)
- [Decision 0131: Obsidian's syntax in the reader](0131-obsidian-syntax-in-the-reader.md)
- [Architecture overview](../architecture/overview.md)
