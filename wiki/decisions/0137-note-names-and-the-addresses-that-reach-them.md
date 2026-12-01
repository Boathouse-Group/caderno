---
date: 2026-12-01
origin: engineering (issue 68, 2026-12-01)
status: accepted
---

# 0137 Note names, and the addresses that reach them

## Context

The address of a note is its path (`/notes/<path>`), and the same path reaches the note from a link, the connector, a share, an export and an import. Issue [#68](https://github.com/Boathouse-Group/caderno/issues/68) asked for proof that every name the app accepts reaches the right note everywhere, and that every other name is refused with a reason. A test of every special character, Unicode form, length, route-like name and encoding (`src/lib/server/notes/note-names.spec.ts`, `tests/e2e/note-names.e2e.ts`) found these gaps:

- A name in NFD (accents as separate marks, as zips made on macOS hold them) and the same name in NFC were two notes that look the same, and `[[café]]` typed in one form did not open a note named in the other.
- `Plan.MD` was stored as typed, so `Plan` did not open it, and `Plan` and `Plan.MD` could both exist with the same name.
- The 512 cap counted `.md` when the path was given with it and not without, counted UTF-16 units (an emoji counted twice), and inside a share counted `.md` always, so a recipient could create a note it could not open.
- A broken Unicode string (a lone surrogate) was accepted, stored as another character, and made the note's link throw.
- Zero-width spaces, direction marks and overrides, controls above U+001F, variation selectors, fillers and tag characters were accepted, so two names that look the same could be two notes, and a name could carry text an assistant reads but a person does not see.
- A name that starts with a dot was accepted, but Obsidian hides such files and the import left them out without a word, so an export and an import lost them.
- A folder named `__data.json` or `__route.js` answered with SvelteKit's own data instead of its page.
- The emails' note links used `encodeURI`, so a `?` in a name started a query string.
- The single-note download did not encode `'`, `(`, `)` and `*` in its `filename*` value.

## Decision

- **Kept exactly.** Every other character a name may hold is kept as typed and round-trips through every operation: `? % & + : ; < > " '`, `~ $ =`, spaces inside a name (many in a row too), accents, emoji (sequences with joiners, variation selectors and tag flags too), right-to-left scripts, and names such as `edit`, `history`, `api`, `%2e%2e` or `%252F`. Each segment of an address is encoded with `encodeURIComponent` (`encodeNotePath`), and the server decodes it once, so `%2e%2e` and `%252F` are names and never a step up or a slash.
- **Normalised.** Every path that reaches the notes service (the site, the connector, a share, the import, a link) is turned into Unicode NFC, loses the spaces at the start and end of each segment, has `\` as a folder separator, and ends in `.md` in lower case. NFC also writes a few compatibility characters as their usual letter (the Kelvin sign as `K`, the ohm sign as `Ω`). A wikilink matches in NFC and ignoring case.
- **Refused everywhere:** an empty segment, `.` and `..`, the characters `# [ ] | ^`, controls up to U+001F, a broken Unicode string, and a first segment that starts with `@` (it names a shared folder, [decision 0021](0021-shared-folders-as-mounts.md)). On the site a name also may not hold `/` or `\`.
- **Refused for a new name** (create, move, rename, import), each with its own message:
  - a name that starts with a dot ("A name cannot start with a dot.");
  - a name that hides text: a control, a line or paragraph separator, a noncharacter, a format character, any other character Unicode lets a renderer hide (zero-width space, the left-to-right and right-to-left marks, direction overrides, the byte order mark, the soft hyphen, variation selectors, fillers, tag characters), or a name of blank characters only. Three uses stay allowed: the emoji or text presentation selector (VS15, VS16) right after a visible character that is not ASCII, or in a keycap; one zero-width joiner or non-joiner between two visible characters that are not ASCII (emoji sequences, Persian and Indic scripts); and the three subdivision flags of emoji keyboards (England, Scotland, Wales). Ideographic variation sequences (a Han character with a selector from U+E0100) are refused too.
  - The check covers the name being given and the folders the change creates. Folders that exist keep their names, so a path stored before these rules still opens, takes new notes, renames inside its folder, moves to a valid name and is deleted.
- **The cap** is 512 characters (Unicode code points) for a new folder path and for a new note path without `.md`, however the path is written, in one's own notebook and inside a share. There is no depth limit below it ([decision 0117](0117-folders-move-on-the-site.md)). A longer path stored before the rule still opens and is deleted, and moves to a path within the cap.
- **Case.** Two names that differ only in case are two notes, each at its own address; a link ignores case and opens the first path in order ([decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)).
- **The import** lists a markdown file whose name or folder starts with a dot among the files it left out; `__MACOSX/` and macOS `._` files stay out without a word. The folder that wraps every file is found from the visible files only.
- **SvelteKit's own requests.** A segment that ends in `__data.json` or `__route.js` gets its underscores percent-encoded in every address the app writes, mount links included, so a folder with that name opens its page.
- **Every address of a note is built by `encodeNotePath`**, the emails' links included, and the single-note download encodes its file name as RFC 8187 asks.
- **Stored paths take the new form** in migration `0025_note_paths_nfc`: folders and notes in NFC and `.md` in lower case, the versions and the first-note milestone too. It works from the first folder of a path in another form, whether a folder row or only the folder part of notes (a note in the recycle bin of a deleted folder, a folder row whose parent row is missing): that folder takes its new name and carries everything below it, and when its new form is already a folder, or holds a folder or a note, of the same owner it takes " (2)", " (3)"… after its name. No note or folder moves into another folder, so no private or shared folder gains one. A live note whose new path another live note has takes the same suffix. The migration writes no version for these renames, and it changes no text, so no note needs a new parse. When it changed a path it raises one notice with two numbers and nothing else: `caderno-migration: note and folder paths: N changed, M renamed to a free name`. The migration connection writes a notice that starts with `caderno-migration: ` to the log at info level, as that line, and drops every other notice, so the log never holds a path, an owner or an id.

## Consequences

- A name reaches its note from the address bar, a link, the sidebar, search, the connector, a share, an email, an export and an import, which the two tests check name by name.
- Notes imported from a macOS zip and notes typed on the site share one form, and links between them resolve.
- An assistant cannot give a new note or folder a name that hides text; one that tries gets an error that says why. The allowed uses leave a narrow channel (a joiner or a presentation selector after a visible non-ASCII character), and a note's text can carry any character, as before.
- A move into a folder the caller cannot see answers that the note is missing before the name is judged, as a write does.
- Right-to-left names keep their letters, but not the invisible direction marks some keyboards add.
- A note named `.NET` can no longer be created; it would be hidden in Obsidian and left out of an import.
- A skill or playbook of a shared folder whose path the migration changes asks its recipients to accept the folder's skills again, because the fingerprint holds the paths.
- Markdown reads some names as formatting inside `[[…]]`: a name with an HTML tag (`x<y>z`), an entity (`a&amp;b`), `*…*` or backticks, or a `~` when another `~` is in the same paragraph. Such a note opens, moves and exports like any other, but a link to it by name does not resolve.
- A zip of names that differ only in case, or that hold `: < > " ? *`, unpacks badly on Windows or a case-insensitive disk; the notes keep their names in the notebook.

## Alternatives considered

- **Refuse `: < > " ? *` as Obsidian and Windows do.** Names such as "Meeting: Q3" are common and work everywhere in the app. Rejected.
- **Refuse names that differ only in case.** An agent writing `projects/x` next to `Projects` would fail, and the resolver already decides between them. Rejected.
- **Import files whose names start with a dot.** It would bring back `.trash/` and other tool folders as notes. Rejected; they are listed instead.
- **Compare paths in NFC in every query instead of storing them in NFC.** Every lookup by path would need an expression per row. Rejected for one migration.
- **NFKC instead of NFC.** It would also fold full-width letters, ligatures and superscripts, changing names people typed on purpose. Rejected.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Export and import](../features/export-import.md)
- [MCP connector](../features/mcp-connector.md)
