---
status: done
phase: v1
updated: 2026-12-14
---

# Versions and activity

## Summary

Every write creates a version tagged with whoever made it. Deleted notes go to a recycle bin. A person can restore any version or any deleted note in one click and can see what each connection has done, to notes and to folders.

Built 2026-11-26 and proved by `tests/e2e/history.e2e.ts` and `src/lib/server/notes/history.spec.ts`. Code: `src/lib/server/notes/history.ts`; pages `/history/<note path>`, `/trash` and `/settings/activity`.

## Behaviour

- Every write (create, edit, move, delete) creates a version. The version records the connection or the person that made the change.
- Versions also give `edit_note` its optimistic concurrency: each write increases the note's version number ([MCP connector](mcp-connector.md)).
- Deleting moves the note to the recycle bin. Restoring puts it back with its history.
- **Deleted notes with a wrong path from before this release stay as they are** ([#147](https://github.com/Boathouse-Group/caderno/issues/147)). It concerns notes that were in the recycle bin, in a folder with an emoji in its path, when that folder got a new name or a new place: the recycle bin shows them with the first characters after the folder missing from the path (`PlansNotes.md` or `Plansotes.md`, not `Plans/Notes.md`), and a restore puts them there, outside the folder. The note and its history are complete, so a restore works, and the person can then move the note to the right place.
- Restoring a version takes one click in the web app. It creates a new version and keeps the old ones.
- Every create, rename, move and delete of a folder is recorded with who made it ([decision 0157](../decisions/0157-folder-changes-are-recorded.md)).
- The activity view lists changes to notes and folders grouped by connection, so a person can answer "what did my assistant change today?".
- **History page** (`/history/<note path>`, "History" button on the note): every version with its kind (created, edited, moved, deleted, restored), who made it (the name of one of the person's own connections, "you, on the site", or "A person you share this folder with" for a change by someone else, whose connection names stay theirs, [decision 0046](../decisions/0046-other-peoples-connections-stay-unnamed.md)) and when; any version opens rendered in the reader's browser, at the text size chosen on the note page ([decision 0126](../decisions/0126-the-reader-chooses-the-size-of-a-notes-text.md)), under the version's own title, shown once (the note's file name until the render is done, in a heading whose line height does not change, so the page does not shift; the body leaves out the heading that holds the title, as on the note page; a render that fails or runs out of time keeps the title it read; a reload, an uncached Back or Forward and a heading in the address reach their place once the version is in), with a link back to the note under its title now (the front matter title or the file name for a note whose parse is not stored yet), the loading state past 300 ms and the plain-text fallback of the note page ([decision 0151](../decisions/0151-history-and-skill-pages-render-in-the-browser.md)), and "Restore this version" makes it the current content as a new version. A version larger than the note cap (saved before it existed) is refused with the plain "too long" message ([decision 0042](../decisions/0042-a-byte-cap-per-note.md)).
- **Recycle bin** (`/trash`, linked under the notes list): deleted notes with when and by whom, with the same labels as the history.
- The team space's history and recycle bin, for its admins, keep the member's name and the connection's name ([teams](teams.md)). Restore puts the note back at its path, or at `<name> (restored).md` when that path is taken again. "Delete for good" removes the note and its history.
- **Activity** (`/settings/activity`): per connection, reads and changes in the last 30 days and its 10 latest changes to the notes and folders of the person's own notebook, by date: a note with a link to the version, a folder with its path, and `old → new` for a rename or a move (a screen reader gets "to" in place of the arrow). Every successful tool call of a connection counts once per day in `connection_usage` (reads: the read tools; changes: the write tools). Under "Changes to its access" each card lists the person's edits of the connection's scope in the period, newest first, up to 10: "Access: Read and write", "Folders: All folders", "Folders added: …", "Folders removed: …" ([decision 0095](../decisions/0095-editing-a-connection-in-place.md)). The table `connection_change` keeps folders by id; the page shows the person's own name for each (an own path, or a shared folder's name with its owner's after it), or "a folder no longer available". The pt-PT title of that list is "Mudanças no acesso". The email tick deletes `connection_usage`, `connection_change` and `folder_change` rows older than the view's 30 days (`ACTIVITY_DAYS`, [decision 0096](../decisions/0096-connection-activity-kept-30-days.md)).
- **"Other changes to folders"** (pt-PT "Outras mudanças nas pastas"), the last card of the activity page: the 10 newest changes to folders of the person's own notebook in the 30 days that none of their connections made. Each reads "You, on the site" or "A person you share this folder with", with no name and no connection name. The card shows only when it has entries, also with no connection. A person who changes a folder in someone else's notebook sees nothing of it in their own activity: the owner does. The page says "No activity yet" only when there is no connection and no such change.
- A folder that a note write, a note move or a restore makes is not listed, and neither is an operation that fails. The private and protected marks and the shares of a folder are not listed either.
- Changes made on the site ([notes and folders](notes-and-folders.md)) are versions like any other, made by "you, on the site". Renaming a folder writes a move version for each of its notes and moves its notes in the recycle bin with it; deleting a folder sends each of its notes to the recycle bin with a delete version ([decision 0035](../decisions/0035-notes-and-folders-on-the-site.md)).
- The recycle bin does not count toward the note limit ([plans and limits](plans-and-limits.md)).
- A note in the recycle bin leaves every person's favourites and comes back to them when restored; "Delete for good" deletes its favourites ([home and favourites](home-and-favourites.md)).
- The hosted service can limit how far back history reaches ([plans and limits](plans-and-limits.md)). A self-hosted instance has no such limit.

## Open questions

- How long the recycle bin keeps items before purging them.
- Whether versions of very frequent small edits are merged.
- What the activity view shows for note changes made by the person in the web app (today: only in each note's history; their folder changes are listed).
- A visual diff between versions (phase 2): [#30](https://github.com/Boathouse-Group/caderno/issues/30).

## Related

- [Connections and OAuth](connections-and-oauth.md)
- [API tokens](api-tokens.md)
- [Notes and folders](notes-and-folders.md)
- [Export and import](export-import.md)
