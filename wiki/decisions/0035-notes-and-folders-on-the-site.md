---
date: 2026-11-26
origin: engineering (fourth-milestone brief, letter b, 2026-11-26)
status: accepted
---

# 0035 Creating, renaming and deleting notes and folders on the site

## Context

Until now only the assistant created, moved and deleted notes, through the connector tools. The fourth-milestone brief asks for the same on the site, so a person can manage their notebook without an assistant, with the rules the tools follow: protected notes and folders, private folders, plan limits, shared folders and team spaces, skills folders, version history and path normalisation. Folders raise questions the tools never had to answer: what a rename does to the folder's marks, shares and connection scopes, and what a delete does to the folder's notes when "nothing is lost" must hold.

## Decision

- **One path for every caller.** The site calls the workspace module and the notes service, the same functions the connector uses (`writeNote` with version 0 to create, `moveNote`, `deleteNote`), plus three new ones: `createFolder`, `renameFolder` and `deleteFolder`. The site's scope is `siteScope`, so every version records the person and no connection ("you, on the site"). Inside a share or a team space the derived scope of the mount applies, as for the connector.
- **A new note** starts empty, so its title follows its name, and opens in the editor. It is refused at the plan limit with the plan page's message; folders are not notes and never count.
- **Renaming a note** asks for a name and a folder, and moves it exactly as `move_note` does, links included ([decision 0020](0020-move-rewrites-only-writable-notes.md)).
- **Renaming a folder** changes the folder rows in place. Their ids stay, so private and protected marks, shares and the folders chosen by connections follow the folder. (A share's name follows too since [decision 0165](0165-a-share-follows-the-name-its-owner-gives-the-folder.md).) Each live note in it moves like `move_note` (one version each); links that name it by path are rewritten, links by bare name stay, because the name does not change. Notes of the folder in the recycle bin take the new path too, so restoring one brings it back inside the renamed folder and never re-creates the old one without its marks. All or nothing.
- **Deleting a folder** sends every live note in it, sub-folders included, to the recycle bin with a version each, as `delete_note` does, and then removes the folder rows. A restored note re-creates its folders. Deleting is refused for a folder that is or holds a private, protected or shared folder: a restored note could not bring back those marks or shares, so the person removes them first.
- **Inside a mount** (a share or a team space) the person may create, rename, move and delete only with write access, outside protected notes and folders, and outside skills folders they may not change (only the owner of a share, only admins of a team). A folder change that would carry a private sub-folder of the owner, which the person cannot see, is refused without naming it. The root of a mount is never renamed or deleted from inside it: a share is left on `/shared`, a team space is renamed by its admins. A note or folder never moves between two notebooks. Notes deleted inside a mount go to its owner's recycle bin (the team's, for a team space).
- **Read-only places** (a read share, a team after its trial ended or lapsed) show no buttons to change anything, and the service refuses anyway.
- **Refusals carry a reason** (`NoteError.reason`), which the site turns into a short message. The connector keeps its English error text.

## Consequences

- No rule exists twice: a later change to the service applies to the site and the connector alike.
- Deleting a folder is never a hard delete. "Delete for good" stays one note at a time in the recycle bin.
- People with marked or shared folders take one more step before deleting them.
- A folder rename writes one version per note, and one per note whose links change, which the history and the team audit log show.

## Alternatives considered

- **Delete only empty folders.** Safe, but forces the person to delete notes one by one. Rejected.
- **Keep deleted folders as hidden rows to restore their marks.** Touches every folder query and the unique paths. Rejected for v1.
- **Rename a folder by moving each note and creating new folder rows.** Would drop marks, shares and connection scopes. Rejected.
- **Let the recipient of a share rename the shared folder itself.** It is the owner's folder. Rejected.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Versions and activity](../features/versions-and-activity.md)
- [Folder sharing](../features/folder-sharing.md)
- [Teams](../features/teams.md)
- [Private folders and protected notes](../features/private-folders-and-protected-notes.md)
