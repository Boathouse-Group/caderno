---
status: done
phase: v1
updated: 2026-11-30
---

# Notes and folders

## Summary

Notes are markdown documents with YAML front matter and `[[wikilinks]]`, organised in folders and labelled with tags. The same notes are visible to the person in the web app and to assistants through the connector.

Built 2026-11-26: storage, folders created on write, tags and wikilinks extracted on every write, the reader with resolved wikilinks and the editor, and creating, renaming, moving and deleting notes and folders on the site ([decision 0035](../decisions/0035-notes-and-folders-on-the-site.md)), proved by `src/lib/server/notes/site-changes.spec.ts` and `tests/e2e/notes-manage.e2e.ts`.

## Behaviour

- A note is markdown text plus optional YAML front matter. The front matter is stored as structured data so it can be queried and returned by `get_note_metadata`.
- **A description** is the front matter's `description`, the Open Knowledge Format's key: one sentence that says what the note holds ([decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)). Only a text value counts, on one line. `search_notes` returns it with each hit, and the site shows it in muted text under the note's title, on the note page (where Properties leaves it out, as it leaves out the title) and in the site's search results, with no label. A note without one shows nothing in its place. The built-in skill `note-conventions` asks the assistant to write one ([skills](skills.md)).
- Notes link to each other with `[[wikilinks]]`. The server records outgoing links and derives backlinks, and `get_note_metadata` returns both.
- `move_note` rewrites the wikilinks that pointed at the old location, so renaming and moving never leaves dead links.
- Folders form a tree and each folder has one owner. Notes live in exactly one folder.
- Tags come from the note front matter and are listed by `list_tags`. `list_notes` can filter by tag.
- Headings give a note its outline. Reading and editing can address a section by its heading (see [MCP connector](mcp-connector.md)).
- Deleting a note moves it to the recycle bin ([versions and activity](versions-and-activity.md)).
- Notes are stored in PostgreSQL, not on disk ([decision 0012](../decisions/0012-postgresql-only-store.md)). Obsidian is an inspiration for the format and nothing else ([decision 0002](../decisions/0002-own-storage-no-obsidian.md)).
- One markdown pipeline parses headings, wikilinks, tags and front matter on the server and renders the reader ([decision 0017](../decisions/0017-unified-remark-markdown-pipeline.md)).
- The reader renders Mermaid blocks ([visuals](visuals.md)). There are no attachments, and an image in a note is shown as a placeholder with its alt text, never loaded, with a small link that opens an http(s) image in a new tab ([decision 0041](../decisions/0041-security-headers-and-content-security-policy.md), [visuals](visuals.md)).
- **A note holds at most 256 KB of text** ([decision 0042](../decisions/0042-a-byte-cap-per-note.md)), on every write path: the connector, the editor ("This note is too long to save …"), the import and restoring a version.

### Managing notes and folders on the site

The rules are [decision 0035](../decisions/0035-notes-and-folders-on-the-site.md). Every action goes through the workspace module and the notes service, like the connector tools, and is recorded as made by the person on the site.

- **One view.** A note, the notebook's start page, a folder, search, the recycle bin and "Shared with me" are pages of one view with the notes sidebar on each, at the addresses they always had (`/notes`, `/notes/<path>`, `/folder/<path>`, `/search?q=`, `/trash`, `/shared`), with and without scripts; the sidebar stays in place when moving between them, opens the tree down to the folder on screen and marks the folder, "Shared with me" or the recycle bin on screen. A note's history keeps its own page ([decision 0063](../decisions/0063-the-notebook-view-and-its-sidebar.md)).
- **Collapsing the sidebar.** From 1024 px a button at the top of the sidebar ("Hide the sidebar", "Show the sidebar") collapses it to that one button and opens it again; so does Ctrl+\ (⌘\ on Apple platforms), except while typing in a field or the editor or with a dialog open, and the focus then goes to the button. The browser keeps the choice (a cookie the server reads, so the page never jumps, and localStorage); without scripts the button still works, as a form post. From 1024 px every block of a note (text, lists, headings, quotes, tables, code blocks, Mermaid diagrams and the Properties block) takes the whole note column and ends at the same right edge, open or collapsed, so collapsing gives the note all the width the sidebar frees: at 1418 px and wider the column is 880 px open and 1128 px collapsed, within the page's 1280 px limit (the PM's assumption, pending the owner). The title, the actions, the tags and the "Updated" line stay left-aligned. A table's rows run the full width of the column, however few its columns; a table wider than the column scrolls sideways inside its own box, which takes keyboard focus and has a line below it ("Esta tabela não cabe na página: desliza para o lado para a veres toda."). A diagram that fits the column does not scroll and shows no "does not fit" line (that line, for diagrams and tables, follows the real overflow and comes back when the window or the sidebar leaves the block too narrow). The first HTML already has the right widths, with or without scripts. Below 1024 px the text keeps its 715 px cap. On a phone the panel behind "Notes, search, new note" is unchanged.
- **Where.** The notes sidebar has "New note" and "New folder" (the folder on screen is chosen by default), each on one line at every width, and below them the folders card: a search field at its top (it opens `/search?q=…`, as in Obsidian), then "Home" (the start page, `/notes`, with the favourites and the recent notes, [home and favourites](home-and-favourites.md)), then the tree, then "Shared with me" and "Recycle bin", always last and drawn like folders. The whole list is at the scale of a note's text (15 px, icons and chevrons scaled with it) so it never outweighs the note, with 44 px rows on a phone ([design system](design-system.md)). The header has no search. On a phone (below 1024 px) all of it sits behind the "Notes, search, new note" button, with the search at the top of that panel, so nothing to create ever sits above the note ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md)). Each folder of the tree has a link to its folder page (`/folder/<path>`), and so does each part of a note's breadcrumb. A folder of the tree is a native `<details>` whose summary opens and closes it, with or without scripts; its arrow turns only when that folder is open (a selector on the folder's own summary, never on an open ancestor), and the summary tells screen readers whether it is expanded, the same way at every level (`tests/e2e/note-tree.e2e.ts`). The folder page has "New note here", "New folder here", "Share" for one's own folders that are not private ([folder sharing](folder-sharing.md)), the "Private" and "Protected" toggles of one's own folders ([private folders and protected notes](private-folders-and-protected-notes.md)), "Rename" and "Delete folder". The note page has one row of icon buttons at every width, phones included, always on its own line under the title, whatever the title's length: "Edit" first, drawn as the primary action, then the favourite star (a toggle, `aria-pressed`, [home and favourites](home-and-favourites.md)), protect (a toggle, `aria-pressed`), history, download, print, "Rename or move" and "Delete"; on a phone the buttons sit edge to edge so the eight fit 390 px, with a gap from 640 px. Each has an accessible name from the first HTML and a ui-sdk Tooltip with the same words, shown on hover and on keyboard focus (protect's tooltip adds the line "Assistants can read this note but not change it." and describes the button); on a touch screen a long press shows it without running the action, and a tap runs it. Proved by `tests/e2e/note-layout.e2e.ts`, with screenshots at 390 and 1440 px, and by `tests/e2e/notebook-view.e2e.ts` for the view, the collapsing sidebar and the actions under short and long titles. Creating and renaming open a dialog (Escape, Cancel, the close button or a tap outside close it, the name field gets the focus); deleting opens an alert dialog that a tap outside leaves open, with the focus on Cancel ([design system](design-system.md)).
- **New note:** a name and a folder (the top of the notebook, an own folder, or a folder of a share or team space where the person may write). The note starts empty and opens in the editor. A taken name, a name with `/ \ [ ] | # ^` or starting with `@`, and the plan limit each give a short message in the dialog. A **new folder** is a name and the folder it goes in; folders never count toward the limit.
- **Rename or move a note:** a new name and a folder of the same notebook (or of the same share or team space). Links to it are rewritten as `move_note` rewrites them, and the page says in how many notes.
- **Rename a folder:** a new name in the same parent. Its notes and sub-folders go with it, links that name them by path are rewritten, and the folder keeps its private and protected marks, its shares and the connections limited to it. Notes of the folder in the recycle bin follow it.
- **Delete a note:** it goes to the recycle bin. **Delete a folder:** every note in it, sub-folders included, goes to the recycle bin and the folders go; a restored note re-creates its folders. A folder that is or holds a private, protected or shared folder cannot be deleted until those marks or shares are removed.
- **In a share or team space:** only with write access, never on protected notes or folders, never in skills folders the person may not change, and never on the root of the mount. Deleted notes go to the owner's recycle bin (the team's, for a team space). Read-only places show no buttons to change anything.
- Buttons appear only where the person may act ("Edit" included); the service refuses anyway.

### Links broken by a limited agent's move (planned)

A move rewrites links only in the notes the caller may change ([decision 0020](../decisions/0020-move-rewrites-only-writable-notes.md)). When an agent limited to some folders moves a note, links to it from notes outside its scope, or from private or protected notes, keep the old target and show as "missing" in the reader. The site will suggest repairing them to the person, without telling the agent anything about notes it cannot see. Who gets the suggestion and whether the repair is one action are still open. Tracked in [#36](https://github.com/Boathouse-Group/caderno/issues/36).

## Open questions

- How a wikilink resolves when two folders hold notes with the same name.
- Whether inline `#tags` in the body count as tags, or only the front matter list.
- Limits on folder depth. Decided: note size, 256 KB ([decision 0042](../decisions/0042-a-byte-cap-per-note.md)).
- Moving a folder to another parent: the service supports it, the site only renames in place. Tracked in [#27](https://github.com/Boathouse-Group/caderno/issues/27).

## Related

- [MCP connector](mcp-connector.md)
- [Home and favourites](home-and-favourites.md)
- [Versions and activity](versions-and-activity.md)
- [Export and import](export-import.md)
- [Private folders and protected notes](private-folders-and-protected-notes.md)
- [Glossary](../product/glossary.md)
