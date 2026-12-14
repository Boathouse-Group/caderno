---
date: 2026-12-14
origin: product (decision 3 of the product owner on issue 98, 2026-12-14) and engineering (2026-12-14)
status: accepted
---

# 0167 How a shared folder looks and is placed on the site

## Context

A shared folder can have a place in the recipient's own folders ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)), and an assistant can give it one ([decision 0166](0166-the-connector-places-shared-folders.md)). The site showed every shared folder and the team space with the "@" of their path, and it had no way to place one.

Issue [#98](https://github.com/Boathouse-Group/caderno/issues/98) asked for an icon in place of the "@". For the place, it asked for drag and drop in the tree and a "Move to" menu for the keyboard.

## Decision

**The existing dialog of the folder page places a shared folder.** The product owner's decision 3 of 2026-12-14 replaces the drag and drop and the "Move to" menu of #98 with that dialog. Issue [#163](https://github.com/Boathouse-Group/caderno/issues/163) holds drag and drop.

- **For a shared folder the dialog changes only the place.** The name belongs to the owner of the folder ([decision 0165](0165-a-share-follows-the-name-its-owner-gives-the-folder.md)), so there is no name field, and the button and the title say "Move". The top of the notebook, in the same list, is the way back to the default place.
- **The list offers the person's own folders.** Private, protected and shared ones are in it. `Skills` folders, the folders of other shares and the team space are not. The server refuses the rest, and the dialog gives the reason.
- **The dialog warns before it changes what assistants can see or do**: into or out of a private folder, into or out of a protected one. Without scripts, the first save shows the warning and the second one moves the folder. For a share that the person only reads there is no warning about a protected folder, because assistants could not change it before either.
- **The team space does not move**, and its page has no control for it.
- **The dialog that deletes a folder names the shared folders in it**, and says that they go back to the top of the notebook.

**A person never reads the "@".** The site shows the name of a shared folder and of the team space without it, everywhere. The "@" stays where it is an address: in the browser's address bar, in the text of links in notes and for assistants.

- **An icon marks them**: the folder icon with three joined nodes inside, in the style of the puzzle piece of a `Skills` folder. One component draws it (`SharedFolderIcon.svelte`), with the accessible name "Shared with you" or "Team space". Where the text beside it already says whose folder it is, the icon is decorative.
- **The centre of the mark is at y 13.0.** At 13.55, the first drawing of the issue, the mark sits visibly low in the folder at 16, 24 and 40 px. At 13.0 it is 1.75 units from the folder's top line and from its bottom line.
- **Where a list has only text**, the name of the owner goes after the folder: "Projects (shared by Ana)", "Acme (team space)". A folder of the person's own can have the same name, and the list must tell them apart.
- **Only `src/lib/notes/mount-path.ts` knows the "@"**, as before: `folderName` and `readablePath` take it away.

## Consequences

- In the tree, a shared folder at the top and the team space sort by their name, among the person's own folders. With the "@" they came first.
- A page that shows a path gets it from `readablePath` or `FolderPath.svelte`, and every link and form keeps the real path. `src/routes/shared-names.spec.ts` renders the pages and refuses an "@" before a shared folder's name.
- The specs of the pages that have more than one shared folder in view prove that each one can be told from a folder of the person's own with the same name.

## Alternatives considered

- **Drag and drop and a "Move to" menu now**, as #98 asked. Two new ways to move one kind of folder, while the dialog for the other kind is already there with its form for a page without scripts. Left to #163.
- **Keep the "@" and add the icon.** Two marks for one idea, and the "@" reads as a part of the name. Rejected in #98.
- **The owner's name in the tree.** It takes the width that the names of the folders need. The icon is enough there, and its row has the owner in the link that opens the folder.
