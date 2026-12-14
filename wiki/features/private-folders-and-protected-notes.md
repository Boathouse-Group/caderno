---
status: done
phase: v1
updated: 2026-12-14
---

# Private folders and protected notes

## Summary

Two controls let a person keep some content out of an assistant's reach. A private folder is visible in the web app and invisible to every agent. A protected note can be read by agents and never changed by them.

Progress (2026-11-26): the notes service enforces both flags for agents (covered by tests). Since 2026-11-27 the marks change on the folder page and on the note page, and the settings tab "Private and protected" only lists them, proved by `tests/e2e/private-protected.e2e.ts`.

## Behaviour

### Where the marks change

- **On the folder page** (`/folder/<path>`), for one's own folders: two toggles, "Private" and "Protected", among the folder's actions. Each is a submit button with `aria-pressed` in a form that posts to `?/flag`, so it works without JavaScript; it has its visible name, a 44 px target on a phone, and a ui-sdk Tooltip that describes it (`type="description"`) with the same short text as the settings ("Private: you see it here, no assistant ever does. Its sub-folders are private too.", "Protected: assistants can read it but never change it. Good for rules and skills."), shown on hover, on keyboard focus and by a long press on a touch screen. A mark that comes from a folder above shows as a badge ("Private through a folder above", "Protected through a folder above") instead of a toggle, since it is removed on that folder. Folders of a share or of the team space have no toggles.
- **On the note page**, for one's own notes: the Protect toggle of the action row (`aria-pressed`, a form post to `?/protect`), whose tooltip gives its name and the line "Assistants can read this note but not change it." A note whose folder is protected shows the badge "Protected by its folder" instead; notes of a share have no toggle.
- **The settings tab** (`/settings/folders`, "Private and protected") keeps the two explanations and lists everything marked: the folders with their own mark (with a badge for each mark) and the notes protected one by one (name and folder). Each row is a link to the folder or the note, where the mark is changed. Folders and notes that only take a mark from a folder above are not listed. With nothing marked it says so and where to go.
- None of the toggles asks for a confirmation, as before.
- **A folder that is shared, or that holds a shared folder, cannot become private.** The folder page says "A shared folder cannot go inside a private folder. Stop sharing it first.", and the mark stays off. Declined shares do not count. A shared folder that was private before this rule (2026-12-14) keeps its mark, and stays hidden from the people it is shared with until the mark is removed ([folder sharing](folder-sharing.md), [decision 0156](../decisions/0156-one-lock-on-the-folders-of-an-owner.md)).
- A note page open in another tab, the owner's or a recipient's, shows a new mark at the view's next check: the toggle's state, and for a recipient whether the note can still be changed ([notes and folders](notes-and-folders.md), the view refreshes while it is open).

### Private folders

- A person marks a folder as private. The folder and everything under it stay visible and editable in the web app.
- No connection and no API token can see a private folder, whatever its scope says. `list_folders`, `list_notes`, `search_notes`, `read_note` and every other tool behave as if the content did not exist. A write, move, folder creation or folder rename into it answers `not_found` with the same message as a read of a missing note or folder, so a write agent or a write recipient cannot tell that it exists ([decision 0044](../decisions/0044-hidden-folders-answer-writes-as-not-found.md)).
- Backlinks returned to agents leave out notes in private folders. A wikilink to a note in a private folder behaves for an agent exactly like a link to a missing note ([decision 0115](../decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md)): `get_note_metadata` puts its target, as written, in `links.unresolved` together with the targets that match no note, and never in `links.resolved`; a bare name resolves to a note the agent can open, or to none. `read_note` returns the note's text as it is, link included. On the site the person sees their own private notes, so their links resolve there.

### Protected notes

- A person marks a note as protected. Agents can read it through the tools their scope allows.
- `write_note`, `edit_note`, `move_note` and `delete_note` refuse to touch a protected note and return a clear error.
- The person can still edit a protected note in the web app.

### Renaming, moving and deleting folders

Renaming or moving a folder on the site keeps its marks, and those of its sub-folders. A folder moved into a private folder becomes private through it; a folder moved out of one, unless it is private itself, is seen by assistants again, and the move dialog says so first ("This folder leaves a private folder: your assistants will see it."). A folder that other people shared with the person can go into a private or a protected folder, and the dialog says first what changes for the assistants, on the way in and on the way out ([folder sharing](folder-sharing.md), [decision 0167](../decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md)). A folder that the person shares, or one that holds such a folder, never goes inside a private folder ([decision 0117](../decisions/0117-folders-move-on-the-site.md)). A folder that is or holds a private or protected folder cannot be deleted until the mark is removed, because a note restored from the recycle bin could not bring the mark back ([decision 0035](../decisions/0035-notes-and-folders-on-the-site.md)).

The connector's `delete_folder` refuses the same folders, and a folder that holds a protected note ([decision 0153](../decisions/0153-the-connector-deletes-folders.md)). A private folder itself answers `not_found`. A folder that holds a private, protected or shared folder, or a protected note, gets one `read_only` text whatever the cause, with no count and no name, so the text never says that a private folder is there. The refusal itself still tells an assistant that something in the folder cannot be deleted.

### Interaction with sharing

Private folders are invisible to agents of every user, so a share never exposes one to a recipient's connector. Whether an owner can share a private folder with another person for the web app only is an open question.

## Open questions

- Whether private is a folder property that children inherit, or a flag that can be set per child.
- Whether protection can apply to a whole folder.

## Related

- [Connections and OAuth](connections-and-oauth.md)
- [API tokens](api-tokens.md)
- [Folder sharing](folder-sharing.md)
- [MCP connector](mcp-connector.md)
