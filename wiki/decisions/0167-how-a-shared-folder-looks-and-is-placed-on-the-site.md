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
- **The dialog that deletes a folder names the shared folders in it**, and says that they go back to the top of the notebook. A delete takes a share out of the private or the protected folder around it, so the dialog has the same warnings as a move to the top, under the name of each share.

**Five answers of the product manager, 2026-12-14**, after two reviews of this work:

1. **"Move" is always there on a shared folder.** When no folder can take it, the dialog says that the person must create a folder of their own first. For a share with the name "Skills", which stays at the top, it says why. There is nothing to save in either case, so the dialog has no form.
2. **The move dialog names the connections that start or stop to see the folder.** A connection that is limited to some folders sees a share through the folder that holds it. The dialog uses the names of Settings, Connections, which the person gave or accepted there, and has one sentence for each direction. It does not name a connection that was given the share itself or all folders, because nothing changes for it. When the old or the new place is private, the sentence about the private folder covers every assistant, and the dialog names none. The delete dialog uses the same function, so it has the same sentences. As for the other warnings, the server asks for a confirmation when they are not the ones that the person saw.
3. **The person's own folders get no warning of this kind yet.** A move of an own folder can also change what a limited connection sees. Issue [#165](https://github.com/Boathouse-Group/caderno/issues/165) has it.
4. **Shared folders and the team space stay in name order among the other folders**, in the tree and in the list of a folder's page.
5. **The message after an acceptance gives the second name only when it is another one**, such as "Projects (Ana)", and says where the folder is: at the top, or in the folder that it has a place in.

**The sidebar follows the note on screen, whatever its address.** `/notes/@Garden/Plan.md` opens the note at every place. The tree opens the folders of the path that the page loaded and marks the note there, and "New note" and "New folder" start in its folder. When the shared folder gets another place while the person edits, the sidebar takes the new path from the next check, and the page does not load again, so the text stays. The address of a folder page by `@<name>` goes on to the one with its place.

**A form changes only what its page showed.** A placement can put another person's folder at a path where the person had their own, while a page of the old one is still open. So the forms that delete, rename, move or place a note or a folder post the id of what the page showed, and "New note" and "New folder" post the id of the chosen folder. The service compares the id in the transaction that makes the change (`Shown` in `service.ts`), and another id, or none, answers "gone, reload" and changes nothing. A save of a note already did this with the note's id. The other forms need no id, because they reach no one else's notes: the private and protected marks and a new share name the folder by its id; the protect mark of a note, a new skill, "Back to the default" and a restored version work only in the person's own notebook; "Fix the links" works there and in the team space, which has one fixed path; the recycle bin names the note by its id; a favourite is the person's own.

**A delete asks again, as a move does** (the product manager, 2026-12-14, after a last review). The form posts a hash of the warnings that the dialog showed for the shared folders in the folder. The server makes it, for a move too, so that its length is the same however many connections the warnings name (`src/lib/server/notes/warning-key.ts`). When the ones of now are different, nothing is deleted, the dialog stays open and shows the present names and warnings, and the next delete confirms them. So a page that is older than the place of a shared folder never sends it out of a private or a protected folder without a word. It does not ask for a shared folder with no warning, because assistants see and do the same after the delete. Without scripts "Delete folder" opens the form in the page, as "Rename or move" does, and the answer shows there.

**Two limits that the product manager accepted, 2026-12-14:**

1. **The warning about the protected or the private folder speaks of "your assistants" in all cases.** It also shows when the person has only connections limited to some folders, and none of them sees the new place.
2. **A connection keeps a shared folder that was chosen for it, also when the folder is now in a private folder.** A folder of the person's own that becomes private leaves the connection at its next edit. The connection sees neither of them while it is private. The shared folder is visible to it again when it leaves the private folder, and the move dialog says so.

**The product owner approved all the texts of this change on 2026-12-14**, in two steps. The first was the full list: the app texts in English and Portuguese, the connector guide, the sentence in the privacy policy, and the descriptions, replies and refusals of `move_folder` and `delete_folder`. The second was the nine texts that changed after it: the sentence of the move dialog about links, the line about shared folders in the instructions of the connector, the description and the folder line of `list_folders`, the description, the parameter and the two replies of `move_folder`, and the refusal for the place of a shared folder. A text that changes later needs a new approval before the release.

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
- **No "Move" when there is no place for the share.** The person read on "Shared with me" that "Move" puts a shared folder in one of theirs, and did not find it. Rejected in answer 1.
- **The owner's name in the tree.** It takes the width that the names of the folders need. The icon is enough there, and its row has the owner in the link that opens the folder.
