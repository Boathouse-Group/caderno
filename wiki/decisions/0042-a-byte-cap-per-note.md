---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0042 A note holds at most 256 KB of text

## Context

Notes had no size cap and every version keeps a full copy, so a write connection, a write recipient or a team member could grow the owner's storage without bound by rewriting a large note. Above PostgreSQL's 1 MB limit for a `tsvector`, the search index of a note cannot be built, writes failed with database errors, and an import stopped halfway. Text of short distinct words gives an index about 2.4 times its size.

## Decision

- **`MAX_NOTE_BYTES` is 256 KB** of UTF-8 (`src/lib/notes/limits.ts`), so the index of any note stays below 1 MB.
- **Every write path checks it** in the notes service: `write_note` and `edit_note` from the connector, the site's editor, the import and restoring a version (`assertNoteSize`, in `writeNote` and `updateContent`). A refusal is `too_large` with a plain message ("A note can hold at most 256 KB of text …", on the site "This note is too long to save …").
- **The import's per-file cap is the same value.** A file above it is left out and named in the result ("N notes were left out because they have more than 256 KB"); the zip as a whole still stops above its own limit.

## Consequences

- Restoring a version saved before the cap that is larger is refused with the same message; the note stays as it is.
- A link rewrite that would push a note above the cap refuses the move that caused it.

## Alternatives considered

- **A cap per notebook instead.** It bounds the total but not one write's cost, and does not prevent the index error.
- **A larger cap with search over a prefix of the note.** It keeps very long notes but makes part of them unsearchable without saying so.
