---
date: 2026-12-01
origin: engineering (2026-12-01)
status: accepted
---

# 0143 A limit on formulas, and the embeds of one level read in parallel

## Context

Issue [#67](https://github.com/Boathouse-Group/caderno/issues/67) came out of the reviews of the first Obsidian syntax work ([decision 0131](0131-obsidian-syntax-in-the-reader.md), [decision 0132](0132-a-short-allowlist-of-html-in-notes.md)) and of the render in a worker ([decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md)).

- Many inline formulas are linear but heavy. On the development machine each formula cost about 35 µs and 185 bytes of MathML or more, so 250 KB of `$x$ ` took 2.3 s and made 12 MB of HTML, and 80 KB of formulas gave 3.7 MB of HTML.
- A page of 6 embedded notes made 24 queries one after the other: the notes of a level resolved their links one by one, and the notes they embed were read one by one.
- Three rare inputs rendered differently from Obsidian: a ` ```math ` block, a formula in a heading that a link names, and a `summary` without a `details`.

## Decision

- **A page draws at most 2000 formulas** (`MAX_FORMULAS` in `render.ts`), its embedded notes included, in the order they stand. The rest show their source as code. A formula costs about as much as 50 to 60 characters of text. With the limit, 250 KB of `$x$ ` takes 0.8 s and makes 3.4 MB of HTML (inline code of the same size takes 0.5 s), and 2000 formulas take 70 to 140 ms.
- **A ` ```math ` block is a code block**, as in Obsidian, whose help names only `$` and `$$` for math, and whose forum asks for ` ```math ` as a feature.
- **A `summary` renders only directly inside a `details` that renders**, as HTML has it. Without one, its tags go and its words stay, so a `<details>` without its end tag shows its own tag as text and never leaves a `summary` element alone in the page. This holds inside a line too.
- **Math inside a wikilink stays its text**, as in Obsidian, where a link's words are never math. A heading with math gets its id from the formula's source: `## Energy $E=mc^2$` has the id `h-energy-emc2`, which `[[#Energy $E=mc^2$]]` opens. A heading with math thus has a new id, so an old link with the old fragment no longer jumps to it.
- **A section embed finds its heading by its words first**, as before: lower case with the white space collapsed, so `![[Box#A B]]` still finds `## A  B`, and `![[Box#C]]` finds `## C` even when `## C++` stands before it. Only when no heading has those words does it compare slugs, as the links and the heading ids do: `![[Box#Energy $E=mc^2$]]` shows the section `## Energy $E=mc^2$`.
- **The notes of one level resolve their links and are read 4 at a time** (`EMBED_READS_AT_ONCE` in `note-html.ts`): up to 4 reads run, and each one that ends frees its place for the next, so a slow read holds one place and not a group. The results keep the order of the level, so the limits of decision 0135 (3 levels, 20 notes read, 256 KB of text) apply in the same order as before. The cap leaves most of the 10 connections of the database pool to other requests.
- **A page reads each notebook's folder flags and the reader's mounts once** (`PageReads` in `workspace.ts`), for `readNote`, `resolveLinks` and `resolveLinkTargets`. Every read still checks its own scope against them. The flags and mounts are read at the first read of the page and kept for the deeper levels, so a share revoked or a folder made private before that read is seen. A failed read is not kept: the next read of the page asks again. A page of 6 embedded notes makes 13 queries, with 4 at most at once, where it made 24 one after the other.

## Consequences

- A note with more than 2000 formulas shows the rest as code. Nothing is lost, and the page stays fast.
- The embed reads of a page no longer take more than a share of the database pool, however many notes a level names.
- A link that kept the old fragment of a heading with math no longer jumps to it. The link of the same heading, written as the heading reads, does.
- The checks of decision 0115 are unchanged: an embed of a note the reader cannot open still looks like a missing link. `src/lib/server/notes/note-html.spec.ts` counts the queries and the reads in flight, and `src/lib/markdown/render.spec.ts` and `src/lib/markdown/render-cost.spec.ts` cover the rest.

## Alternatives considered

- **A limit on the total size of the MathML.** It needs each formula rendered before it is counted, which is the cost the limit is there to save.
- **All the reads of a level at once.** A level of 20 notes would take twice the connections of the pool.
- **The folder flags read before the parse.** A share revoked or a folder made private while the parse waits would still show.
- **Groups of 4 reads.** A group waits for its slowest read before the next group starts.
- **A ` ```math ` block drawn as math.** Obsidian shows it as code, and the notes of an Obsidian vault should read the same here.
