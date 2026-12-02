---
date: 2026-12-01
origin: engineering (issue #73, 2026-12-01)
status: accepted
---

# 0145 A slow note holds up only its reader

Partly supersedes [decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md) and [decision 0142](0142-turns-between-people-and-bounded-parse-work.md).

Partly superseded on 2026-12-02 by [decision 0151](0151-history-and-skill-pages-render-in-the-browser.md): the team settings page renders no skill, and the version histories and a built-in skill's page render in the browser and read no remembered time-out. Only the note page reads it.

## Context

Notes render and parse in a pool of 2 worker threads with a time limit per page ([decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md)), and one person holds at most one worker ([decision 0142](0142-turns-between-people-and-bounded-parse-work.md)). Issue [#73](https://github.com/Boathouse-Group/caderno/issues/73) asks that a slow note hold up nobody but the person who opens it, and that no scanner of the renderer grow faster than the size of the note. A review of the 1.2.0 work found these gaps:

- A note that ran out of time ran out of time again on each view, and each time-out cost a new worker.
- Two people who opened the same slow note held both workers, and the people who opened other notes waited.
- The team settings page rendered each team skill as its own job with its own time limit, and the number of team skills has no cap.
- An unclosed `^[` repeated took about 8.9 s at 250 KB. The fix of the 1.3.0 release (the log entry "An unclosed inline footnote between text renders in linear time") already made it linear: about 0.4 s at 250 KB on the development machine.
- Not every inline construct had a test that holds it to time linear in the size of the note.

The issue on the rendered HTML per version ([#77](https://github.com/Boathouse-Group/caderno/issues/77)) keeps the memory of time-outs apart: a time-out depends on the load of that moment, so it needs a shorter life than a stored render.

## Decision

- **A text that ran out of time is remembered for 5 minutes, per person.** When a job of a page runs out of its time in a worker (`RenderTimeout`), the page stores the SHA-256 of the release, the person's id and the text in the table `render_timeout` (`TIMEOUT_MEMORY_SECONDS`, `src/lib/server/render/timeouts.ts`). The release is `APP_VERSION`, the commit the image was built from, so a release that changes the renderer starts afresh. For 5 minutes after it, by the database's clock, the same person's page shows that text as plain text at once, under the notice of decision 0135, without a worker, and logs `RenderTimeoutRemembered` as the reason. This holds for the note page (its parse and its render), the version histories, a built-in skill's page and the team skills in the settings. The table is in PostgreSQL so that several processes share it. The periodic tick deletes the rows whose time is over (`pruneExpired`, [decision 0076](0076-expired-personal-data-deleted-by-the-tick.md)). When the lookup fails, the page logs it and renders the text as if nothing were remembered.
- **Only a text that had the whole time counts.** A time-out is remembered for a job that reads one text, when no job of another text, or of several texts, used the page's time before it (`RenderBudget` in `note-render.ts`). So a parse counts, and so do the note page's first step and its render when the note embeds no other note, and a team skill that runs out of time when no other skill of the page ran before it. A job with embedded notes, a skill that started after another skill used some of the time, a job that did not start because its page had spent its time (`RenderNoTimeLeft`, which logs its own name), a busy pool, a failed render and a closed pool are not remembered.
- **The memory says nothing across people.** The key holds the person's id, so only a request of the same person for the same text finds a row, and a row names neither the person nor the text. One person cannot learn from it whether another person's text ran out of time, nor anything about that text.
- **A note's jobs give way only to jobs queued before them.** A job about a stored note names its note to the pool (`RunOptions.note`): the note page's parse, targets and render, a version's parse and render, a write's parse, an outline or a section, `get_note_metadata` and the background parse (`parseStored`). The note is not a key of decision 0142: it has no round and no turn. The queue picks the next job as before, by round, priority and the order the jobs came in. When that job's note has a job running, it gives way to the best job of another note that was queued before it, within the same order, and starts when there is no such job. A job queued after it starts ahead of it only when the rounds and priorities put it first, as on a pool without notes. So two people who open the same slow note leave the other worker to a person whose job of another note was queued earlier, a worker never stays idle while a job waits, and the owner of a shared note waits only for jobs that were queued before theirs, however many other jobs come after it. The note named is the one the page shows: an embedded note does not name itself.
- **The team settings page renders its skills within one time limit and one wait.** `renderAllInWorker` renders them one after another with one `RenderBudget` of 15 s of render time and one deadline of 10 s for the wait for a free worker, for all of them. Each job gets what is left of the deadline as its own wait (`maxWaitMs`). A skill that runs out of the time left shows as plain text, and the skills after it show as plain text without a job. When no worker is free in time (`RenderBusy`), the skills left show as plain text at once. So the page holds one worker for at most 15 s, and waits for a worker for at most 10 s, whatever the number of skills.
- **Some inline constructs, and the check for links inside labels, render in time linear in the size of the note.** The reader and the note analysis read them with constructs of our own (`src/lib/markdown/linear-inline.ts`), each read once from left to right. They give the same trees as micromark and its extensions. The renderer has its own handler for footnote references (`footnoteReference` in `render.ts`), which gives the same HTML. `linear-inline.spec.ts` compares the trees of generated inputs with and without these constructs, in micromark's development and production builds, and fails when the installed version of one of the packages they follow changes. `render.spec.ts` checks that the time of some inline constructs grows with the size of the note, that trees of many inline nodes turn into HTML in linear time, and that `^[` repeated renders at 250 KB in less than 30 times the time of plain text of the same size. The tests run a small part of the inputs so that they stay quick on a slow runner. `node scripts/inline-linearity.ts` runs all of them: every construct at larger sizes, and all the generated inputs. CI does not run it.
- **The release part of the key is constant where `APP_VERSION` is empty.** In development, in tests and in an image built without `SENTRY_RELEASE` the release is empty, so a new build does not start afresh there. The remembered texts then expire after 5 minutes.

## Consequences

- The person who opened a note that ran out of time sees its plain text at once on the next views, for 5 minutes, also when the note would now render in time on an idle server. After 5 minutes, or after a new release, it gets a worker again. Other people's views are not affected.
- A page view costs one more query: the lookup of the text's key. A time-out costs one more write.
- A team skill that runs out of time after another skill ran is not remembered, so it takes the rest of the page's 15 s on each load.
- A note that embeds a slow note is not remembered, so each view of it tries again within its time limit.
- Two people who open the same note while nobody else waits still take both workers. One slow note never takes the second worker from a person whose job of another note was queued before it. A person whose job of another note was queued after it can wait for it, as on a pool without notes.
- A team settings page with many skills, or slow ones, shows the skills after the first 15 s of render time as plain text, and the skills left after 10 s without a free worker too.
- The constructs of `linear-inline.ts` follow micromark's own, at the versions named in its header. A new release of one of them fails a test, and the code is read again before the version changes there.

## Alternatives considered

- **A memory in the process.** It is lost at a restart and is not shared by several processes.
- **A key from the text alone.** A person could then write a text, open it and learn from the speed of the page whether someone else's note with that text ran out of time.
- **A key from the note's id and version.** Every reader of the note would share the memory. That tells a reader that someone else viewed the note a moment ago, and it does not cover the texts without a note (a version, a skill).
- **The render store of #77 for time-outs too.** A stored render lives until the note changes. A time-out depends on the load and must be tried again after a few minutes.
- **The note as a key of the pool, with its own rounds.** One note then holds at most one worker, but the owner of a shared note waits behind every job another reader queued for it, and a write's parse waits behind another person's view of the note. That breaks the rule of decision 0142 that other people never wait behind one person's jobs.
- **A job of a note that gives way to every job of another note.** The owner of a shared note then waits behind any number of jobs queued after theirs, and fails with `RenderBusy`, while another person gets two turns before them. Giving way only to the jobs queued before it keeps the order of a pool without notes.
- **Each embedded note's time-out under its own text.** It needs the time each embedded note took inside one render, which the renderer does not measure. Not remembering a job with embeds is simpler and never blames the wrong text.
- **One job for all the team skills.** One slow skill would make every skill plain text, including the ones before it.
- **A patch of micromark.** Decision 0138 leaves patches of micromark out. Our own constructs, as for inline footnotes, need no patched dependency.
