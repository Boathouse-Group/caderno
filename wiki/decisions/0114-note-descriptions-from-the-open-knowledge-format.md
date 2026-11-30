---
date: 2026-11-30
origin: product owner (issue #42, 2026-11-30), details by engineering
status: accepted
---

# 0114 Note descriptions from the Open Knowledge Format

## Context

`search_notes` returned a path and an excerpt, so an assistant had to read notes to learn whether they were the ones it needed ([#42](https://github.com/Boathouse-Group/caderno/issues/42)). The Open Knowledge Format (OKF) is an open specification for agent-readable markdown with YAML front matter. Google Cloud started it (launch post on the Google Cloud blog, 2026-06-12), and it now lives at [open-knowledge-format/open-knowledge-format](https://github.com/open-knowledge-format/open-knowledge-format) under Apache-2.0. The text read is "Version 0.3" in `SPEC.md` at commit `527e81aff5` (2026-11-18), checked on 2026-11-29. OKF is before 1.0, and its own versioning rule says that a minor version before 1.0 may hold breaking changes.

OKF defines a `description` key in the front matter of a concept: one sentence about it, which index generators, search snippets and previews use. Its index files list each entry as a link and that description, which is what a folder's MOC already does here.

## Decision

- **Only `description` is adopted.** A note can carry `description` in its front matter: one sentence that says what the note holds. The key and its meaning are OKF's; nothing else of OKF is adopted.
- **`search_notes` returns it** with each hit, next to the path: a `description:` line under the path in the text for the model, inside the search results' data fence, and a `description` key in each hit of the structured content. The tool's description and the connector instructions say so.
- **A hit without a description returns no summary.** The line and the key are left out, and the excerpt stays as before. Nothing is derived from the note's first paragraph: the excerpt already shows text around the matches.
- **Only a text value counts**, on one line (whitespace runs become one space), and a search hit cuts it at 300 characters with an ellipsis (`noteDescription`, `src/lib/markdown/extract.ts`). A number, a list or an empty text is no description.
- **The description obeys the connection's scope** like the rest of the note: it comes from the same row the search already returns under the scope, so a private folder, a folder outside the connection's list or a share not accepted never gives one.
- **The site shows it** under the note's title on the note page, in muted text, and under the title of each hit in the site's search, with no new label. On the note page the Properties block leaves it out, as it leaves out the title.
- **The built-in skill `note-conventions` asks for it**: a description in every note, in the person's language and under 160 characters, added when a note without one is edited and kept right in the same edit; the MOC lists each note with its link and description; reading starts by picking notes by their description in `search_notes` or the MOC.

## Consequences

- The front matter is already stored as structured data on every write, so the search reads the description with no migration and no new index. The words of a description are searchable, as all front matter already was.
- Notes written before this have no description until the person or the assistant adds one; their hits look as before.
- People who edited `note-conventions` keep their copy, which still replaces the built-in skill; their skills page says that a newer default exists, and nothing merges ([decision 0124](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)). Everyone else gets the new text at once.
- A later OKF version may change `description`. Before 1.0 that is allowed, so a new version is read before following it.
- Exporting a folder as an OKF bundle is a separate issue ([#48](https://github.com/Boathouse-Group/caderno/issues/48)).

## Alternatives considered

- **OKF's `type`.** OKF requires it for a file to be a concept, and a file without it is skipped. Asking for a type on every note adds a key people would not understand, for no use in the app. Rejected.
- **OKF's `status` values** (`draft`, `stable`, `deprecated`, with any other value read as not current). People already write `status` with their own values (`note-conventions` suggests draft, decided, done), and OKF would read those as not current. Rejected.
- **OKF links.** OKF counts only `[text](target)` links, and `[[wikilinks]]` are not links in OKF, while wikilinks are how notes link here. Rejected.
- **OKF's `index.md` and `log.md` names.** OKF reserves them in every folder, with a format of its own. A folder's MOC keeps the names `start_session` already looks for, the folder's name first, and the skills do not ask for an `index.md` or a `log.md`. Rejected.
- **The note's first paragraph for a hit without a description.** It repeats much of the excerpt, costs a parse of every hit, and reads like a summary the person never wrote. Rejected.
