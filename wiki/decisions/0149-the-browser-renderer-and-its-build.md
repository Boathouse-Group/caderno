---
date: 2026-12-01
origin: engineering (issue 110, 2026-12-01)
status: accepted
---

# 0149 The browser renderer and its build

## Context

[Issue #110](https://github.com/Boathouse-Group/caderno/issues/110) moves the render of a note from the server's worker pool ([decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md)) to the reader's browser. A slow note then costs only the tab of the person who opens it. The output must stay the same: the Obsidian syntax of [decision 0131](0131-obsidian-syntax-in-the-reader.md), the allowlist and sanitiser schema of [decision 0132](0132-a-short-allowlist-of-html-in-notes.md), and the limits of [decision 0143](0143-formula-limit-and-parallel-embed-reads.md). The server keeps the permissions: it sends the note, where each link goes for this reader, and the embedded notes this reader can open ([decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)).

This step builds the browser renderer and its tests. No page uses it yet. A comparison of the designs measured the renderer bundled for a worker at 1342 KB raw and 434 KB gzip, mostly Prism's languages (229 KB gzip for all of them), KaTeX and the HTML parser that rehype-katex uses. Two packages of the renderer have a browser build that needs `document` or `DOMParser`, which a worker lacks.

## Decision

- **One renderer for both sides.** The renderer is `src/lib/markdown/render-core.ts`. It takes KaTeX and Prism as engines (`useEngines`). `render.ts` is the server's module: it gives the core rehype-katex and `refractor/all`, and every server import stays as it was. The browser runs the same `renderNote` on the same input: the server's `NoteContext` (`render-data.ts`, Maps that a worker message copies) and the page's words as text.
- **A module worker from this origin.** `renderInBrowser(input, { timeLimitMs, loadLimitMs, signal })` (`src/lib/markdown/browser/render-in-browser.ts`) starts the worker with `new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })`, or reuses it, and runs one render at a time. Vite builds the worker as ES modules (`worker.format: 'es'`), with hashed file names under `_app/immutable`, so the browser keeps them in its cache. The worker is never a `blob:` address, and the Content-Security-Policy is unchanged: `script-src 'self'` covers it.
- **The time limit.** The worker says when it works and when it waits for a part to load. `timeLimitMs` (15 s by default, as on the server) counts only the work. Past it, the page stops the worker and gets `timed-out`, and the next render starts a new worker. `loadLimitMs` (30 s) bounds the loading. A render that throws, or a part that does not load, gives `failed`; an aborted signal gives `aborted` and stops the worker. `stopBrowserRenderer()` stops the worker too, and the render that runs ends as `aborted` at once. A call that waits for its turn and is aborted ends as `aborted` at once and leaves the queue; the calls behind it go on, with a new worker when the old one stopped. The page that uses it shows the plain-text fallback for `timed-out` and `failed`.
- **What loads when.** The first chunk is the core: the parser, our syntax, the sanitiser and the HTML output. Before a render, the worker prepares each note as the render will (`noteRenderNeeds`, which keeps the tree for the render as `noteLinkTargets` does) and reads its code languages and whether it has math. Then it loads KaTeX with rehype-katex in one chunk when a note has math, and Prism's core with the language table in one chunk when a code block names a language.
- **Prism's languages.** Each language is a chunk of its own, and loads with its closure. On the server every language is registered, and some change others when they register: CSS and JavaScript add themselves to HTML, `js-extras` changes JavaScript, `javadoc` changes Java, JavaScript changes the base of the C-like languages, a language may copy another that is already registered, and some hooks act on the tokens of other languages. `scripts/refractor-languages.ts` computes each closure: the languages it imports, those that change a language of the closure, those whose grammar the closure reaches or reads while it registers, and those whose hooks act on its tokens. Vite serves the table as `virtual:refractor-languages`, made in a Node process of its own at build time. The worker registers the union of the closures it needs from an empty registry, in the order of `refractor/all`. 181 of the 296 languages load alone. The JavaScript family needs 21 languages, about 22 KB gzip.
- **A render that lacked a part runs again.** A hook can look a language up while it colours (Prism's Markdown colours the code inside it with the language its fence names). The worker notes a language that a render asked for and lacked, or math without KaTeX, then loads it and renders again, at most 4 times. The time limit counts the work of all the runs of one call together, from the first run's start, so a second run takes what the first left. Because a first run that lacked a part is wasted, `noteRenderNeeds` reads ahead: for a `markdown` or `md` code block it also lists the languages of the fences inside it, as Prism's Markdown names them. A note whose languages appear only inside Markdown fences then renders once. The second run stays for what the reading ahead misses.
- **Languages answer only when registered.** Prism's Markdown looks the language of an inner fence up in `refractor.languages`, a plain object. A fence language named like a built-in object property (`constructor`) found an inherited function there, and the render threw. The server and the browser both give refractor's instance a view of that object that answers only for its own properties (`onlyRegisteredLanguages` in `render-core.ts`), so such a name is an unknown language, as any other. Prism's own object keeps its prototype, because its helpers use `hasOwnProperty` on it.
- **The worker builds of two packages.** `decode-named-character-reference` and `hast-util-from-html-isomorphic` resolve to their `worker` export in the client (`workerBuildAliases` in `scripts/browser-renderer.ts`). That is also the build Node uses, so the browser decodes entities and reads KaTeX's output as the server does. Nothing else in the client imports them.
- **Tests.**
  - `src/lib/markdown/browser/browser-render.spec.ts` builds the renderer with Vite and the worker settings of `vite.config.ts`, runs the built worker under Node in a worker thread, and compares its HTML with the server's for a corpus of 16 notes (`corpus.ts`, about 67 KB): Obsidian's syntax, the allowlist and the tags shown as text, entities, math and its limit, 33 code blocks (languages, aliases, an unknown name and none), embeds (sections, blocks, a loop, a hidden note, a note gone, a note past the limits), footnotes, callouts and plain text. Every note is the same, byte for byte. The same test checks the first chunk against its gzip budget, and that KaTeX and each language tried are in other chunks.
  - `render-in-browser.browser.spec.ts` runs in Chromium. It renders the corpus in the module worker, as Vite's dev server serves it, against the server's HTML from a test command. It checks that a render past a time limit of 1 ms stops the worker and gives `timed-out`, and that the next render works. It also checks the abort and queue rules: an abort stops the worker that runs, `stopBrowserRenderer` settles the running render as `aborted` while the queued calls go on with a new worker, a queued call that is aborted leaves at once, a call aborted before its turn starts nothing, a reply the worker cannot send fails the render at once, and a job that throws fails its call and keeps the queue moving.
  - `scripts/refractor-languages.spec.ts` registers each closure, and 200 unions of a few, from an empty registry and compares each grammar with the one of `refractor/all`. It also pins refractor's list of hooks, checks that each closure holds the closure of each of its languages, and compares how each language of a closure colours a sample of mixed languages with how it colours it after `refractor/all`, so a refractor upgrade that changes a hook's behaviour fails the test.

## Consequences

- The sizes of the build, measured on the development machine:

| Chunk                                  | Raw       | Gzip      |
| -------------------------------------- | --------- | --------- |
| First chunk (the worker's entry)       | 297 KB    | 98 KB     |
| KaTeX with rehype-katex and its parser | 443 KB    | 124 KB    |
| Prism's core and the language table    | 35 KB     | 12 KB     |
| One language (Python, Rust, SQL)       | 2 to 3 KB | 1 to 2 KB |
| JavaScript with its closure (21 files) | 49 KB     | 22 KB     |
| The page's side (`renderInBrowser`)    | 1.3 KB    | 0.7 KB    |

- The budget of the first chunk is 110 KB gzip. The front matter parser (yaml) is not in the bundle.
- A new version of refractor can change the closures. The build computes them again, and `refractor-languages.spec.ts` fails when a hook appears, a closure is not closed, or a closure no longer gives the server's grammar or colours.
- The worker's files have hashed names. A tab left open across a deploy can fail to load a chunk (KaTeX or a language) that the new deploy no longer serves, and then the render ends as `failed` and the page shows the plain-text fallback. The page wiring in the next step must handle this, for example by offering a reload.
- The browser has no heap limit like the server's 384 MB per worker. A note dense in memory can stop the reader's tab. The page that wires the renderer decides how to meet that.
- The dev server optimises `refractor/core` and `rehype-katex` at start, so a page never reloads when a note first needs them.
- No page renders in the browser yet. The next step wires the note page, the version histories and the team skill pages, and moves the parse a page view still needs out of the pool.

## Alternatives considered

- **All of Prism's languages in one chunk.** Exact by construction, but 229 KB gzip for any note with code. The closures load about 1 KB for most languages and 22 KB for the JavaScript family.
- **Each language with only the languages it imports.** It colours code differently from the server for many languages: for example a `css` template in JavaScript, the inline scripts and styles of HTML, and the doc comments of Java.
- **The browser builds of the two packages.** They need `document` or `DOMParser`, and a worker has neither. The `worker` condition for the whole client would also give Svelte its server build.
- **A KaTeX-to-hast step of our own, without rehype-katex's HTML parser.** Smaller, but its output would have to match rehype-katex's, and KaTeX already loads only with math.
- **A `blob:` worker.** It needs `blob:` in the Content-Security-Policy, and its chunks would not load by relative address.
