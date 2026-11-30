---
date: 2026-11-30
origin: product owner (issue #27, 2026-11-30), details by engineering
status: accepted
---

# 0117 Folders move into other folders on the site

## Context

The notes service could already move a folder to another parent (`renameFolder` takes any new path), but the site only renamed a folder in place ([decision 0035](0035-notes-and-folders-on-the-site.md)). The connector has no folder tool, so nobody could move a folder; issue [#27](https://github.com/Boathouse-Group/caderno/issues/27) said the connector could, which was wrong. A move to another parent raises questions a rename never did: a shared folder that ends up under a private folder, two shares with the same person that end up nested, a folder that leaves a private folder or enters a shared one, and paths that grow.

## Decision

- **The interaction.** The folder page's "Rename or move" opens the dialog "Rename or move this folder", with the name and an "Inside" select, like a note's. It is a form post: without JavaScript "Rename or move" is a link to `/folder/<path>?move`, which shows the same form in the page with a native select. No drag and drop, and no new connector tool. The select offers the folders of the same notebook (with the top) or of the same share or team space, never the folder itself or one inside it.
- **Two refusals, in the notes service**, so every caller gets them: a shared folder, or a folder that holds one, never goes under a private folder ("A shared folder cannot go inside a private folder. Stop sharing it first."), and a move never nests two shares with the same person, the overlap rule of `createShare` ("This folder and the folder you chose are shared with the same person. Stop one of the shares first."). Declined shares count for neither, as for the overlap rule. Inside a share or a team space the refusal is the one for content the caller cannot change, so the owner's other shares stay unknown.
- **Two warnings, before the person confirms.** The server works them out for each place in the select (`folderMoveWarnings`): the folder leaves a private folder, so assistants will see it (not when the folder is private itself), and the folder enters a shared folder it was not in, named by the innermost one ("The people you share "{folder}" with will see this folder."). The dialog shows them as soon as the place is chosen. The form posts the warnings it showed (`moveWarningKey`), and the server moves the folder only when they match what it finds; otherwise it gives the form back with the warnings for that place. Without JavaScript that is the confirm step: the first post shows the warnings, the second moves the folder. One's own folders only: inside a mount nothing is warned.
- **No depth limit.** The path cap stays the bound: every folder path, and every note path without its `.md` (notes in the recycle bin included), stays within 512 characters, or the move is refused with "In that place the path gets too long. Choose a folder higher up."
- **The rest is decision 0035 and decision 0020.** A move stays inside one notebook or one mount, the folder rows keep their ids, marks, shares and connection choices, every note moves as `move_note` moves it, links that name the folder by path are rewritten in every note the caller may change, and each moved folder row gets a new `updated_at`. After the move the page says "Folder moved."; after a rename in place, "Folder renamed." as before.

## Consequences

- People reorganise their notebook on the site without an assistant, by keyboard, on touch and without JavaScript.
- A shared folder never becomes private by a move, so its recipients never see content no assistant may see.
- Moving a folder with many notes writes one version per note, as a rename does.
- The new folder dialog shows the path text too when a new folder's path is over the cap.

## Alternatives considered

- **Drag and drop in the tree.** Needs scripts, a keyboard and touch alternative anyway, and a confirm step for the warnings. Left out by the owner.
- **A `move_folder` connector tool.** Not asked for; an assistant can move notes one by one.
- **Warnings that block.** The person may want assistants or the share's people to see the folder; a warning is enough.
- **A depth limit.** The path cap already bounds a tree; a second limit adds nothing.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Private folders and protected notes](../features/private-folders-and-protected-notes.md)
- [Decision 0035](0035-notes-and-folders-on-the-site.md)
- [Decision 0020](0020-move-rewrites-only-writable-notes.md)
