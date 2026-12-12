---
date: 2026-12-12
origin: engineering (2026-12-12)
status: accepted
---

# 0154 A search in a mount matches the path the person sees

Follows [decision 0021](0021-shared-folders-as-mounts.md) and [decision 0141](0141-the-search-column-is-set-by-a-trigger.md), which stays as it is.

## Context

A person sees a share and the team space as a mount, `@<name>/…`. A search matches the path and the text of a note with the column `note.search`, which a trigger builds from the whole path in the owner's notebook. In a mount the person sees only the path below the folder, so the search there has to match that path and the text.

Parsing the path and the text of every note of the mount in each search is exact and slow: about 9 s for 5,000 notes of 5 to 20 KB on the development server.

## Decision

- **`note.text_words` holds the words of the text without the path.** It is a nullable `tsvector`, `to_tsvector('simple', searchText(' ' || content))`, with the same cleaning as `note.search`. The trigger `note_text_words_set` sets it on every insert and on every update that sets `content` or the column itself, whatever value the write gives it. A move or a rename leaves it as it is.
- **In a mount a search matches and ranks the words of the path below the mount, then those of the text**: `to_tsvector('simple', searchText(' ' || <path>)) || text_words` (`mountWords` in `src/lib/server/db/search-text.ts`). The path above the mount is in neither part, so the hits, their order and the cut at the limit are the same wherever the folder is. Notes with the same rank are ordered by the path the person sees.
- **The path and the text each have a space before them.** PostgreSQL reads a `~` at the very start of what it parses as the start of a file name: `~500` is then one word, and after a space it is the word `500`. With the space the first word of a text reads as in `note.search`, where the path comes before it, and a name that starts with `~` is found by its words.
- **A note without `text_words` has its text parsed in the search**, so the results are right from the first start after the upgrade.
- **Migration `0030`** adds the column and the trigger, with no default, no rewrite and no index, under a lock wait of at most 1 s ([decision 0111](0111-migrations-run-with-a-lock-timeout.md)). The previous release does not read the column, and the trigger sets it for its writes too ([decision 0152](0152-the-app-runs-more-than-one-process.md)).
- **The background job fills the older notes**, the recycle bin included: `fillTextWords` (`src/lib/server/notes/reparse.ts`), in the `note metadata` step, after the pending notes and before the plain text and page metadata, within the same 10 s a minute and the same lock. It has at least 2 s in each pass, so slow pending notes never hold it back for good. Each statement sets the column of at most 20 notes and 1 MB of text, at least one note, which runs the trigger, and leaves out notes that another transaction has locked. Nothing else in the row changes. When no note is left without words it records `note_text_words_filled` in `operation_run`. It never has to run again, after a rollback either.
- **One's own notebook keeps `note.search` and its query**, on the site and through a connection.

## Consequences

- `src/lib/server/notes/mount-search.spec.ts` compares the hits of one set of notes in folders at different places, with and without `text_words`, and in a notebook of its own, for every form of query. `src/lib/server/notes/text-words.spec.ts` covers the trigger and the fill.
- **Three small differences from one's own notebook remain.** Where a name below the mount has an open `<b` or `<!--`, the own notebook reads the tag or the comment on into the text and leaves out the words in it; in a mount the name ends it, and those words are found. A word with 255 uses or more in a note counts 256 times in a mount and 255 in the own notebook, which can change the order of such notes. A note whose path starts with `~`, such as `~500 euros.md`, has the word `500` in a mount and the word `~500` at the top of the own notebook, so `500` with a word of its text finds it only in the mount; the whole name finds it in both.
- No index serves this search. The condition on the path (`ilike`) has none, so a search reads every note of the mount, as the one in one's own notebook reads every note of the notebook; `note_search_idx` serves neither.
- Measured on the development server (PostgreSQL 16), for 5,000 notes of 5 to 20 KB, 59 MB of text:

  | Query                                     | Own notebook | Mount  | Mount before the fill |
  | ----------------------------------------- | ------------ | ------ | --------------------- |
  | A word in no note                         | 0.15 s       | 0.41 s | 8.8 s                 |
  | A word in every note                      | 0.31 s       | 0.48 s | 8.9 s                 |
  | A phrase of two common words              | 0.67 s       | 0.80 s | 9.2 s                 |
  | 1,000 characters of words, all required   | 0.30 s       | 0.57 s | 8.9 s                 |
  | 1,000 characters of words, joined by `or` | 0.61 s       | 0.79 s | 9.2 s                 |
  | 200 characters of words every note has    | 6.3 s        | 6.5 s  | 14.9 s                |

  The last row is the slowest one measured: almost all of it is `ts_rank`, which compares the places of every pair of words. The times are the same with a `<` in the path of the folder.

- The fill of those 5,000 notes took 15 to 22 s of work, two or three passes of the job, and 53 s in six passes with the disk busy. With only the 2 s a pass it took 14 passes. A batch of 20 of those notes took 50 to 65 ms in the median and 0.7 s at most. Notes of 250 KB go 4 to a batch, which took 0.15 to 0.27 s in the median and 0.55 s at most; 20 of them in one statement took 0.75 to 1.35 s.
- A pass of the job stays inside the minute: the last parse of a pending note starts within 10 s, waits at most 2 s for a worker and runs at most 15 s, then the fill takes 2 s and the end of its last batch.
- A write parses its text once more: an update of the text goes from 9.8 to 11.8 ms for 20 KB and from 44 to 95 ms for 250 KB in the database.
- The column takes about as much room as `note.search`: 64 MB for the 59 MB of text above, and about 100 KB for a note of 250 KB. The dumps grow with it.

## Alternatives considered

- **Parsing every note of the mount in each search.** About 9 s for the notes above, whatever the query.
- **Parsing only the notes that `note.search` finds.** A common word finds every note, and an excluded word that is in the whole path would drop notes that belong in the result.
- **Taking the words of the text from `note.search` by their place**, after the words of the folder's path. No migration. The place and the number of uses PostgreSQL keeps depend on how it splits and lowers the words of that path, which the app cannot count in the same way, and a path with a `<` needs every note parsed.
- **Taking the words of the folder's path out of `note.search` by name** (`ts_delete`). It also takes out the same words in the text.
- **Weights in `note.search` that tell the path from the text.** The same backfill, and other ranks in the previous release while both run.
- **A generated column.** Adding one rewrites the whole table under an exclusive lock.
