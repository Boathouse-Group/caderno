---
date: 2026-12-14
origin: product owner (answers to the design of issue #98), details by engineering
status: accepted
---

# 0164 A shared folder has a place in the recipient's folders

Extends [decision 0021](0021-shared-folders-as-mounts.md).

## Context

Every shared folder was at the top of the recipient's notebook, as `@<name>/…`. A person who keeps a project in `Projects` could not put the folder someone shared for it there ([#98](https://github.com/Boathouse-Group/caderno/issues/98)).

Many parts of the app read the `@` at the start of a path to know that a note was someone else's. Some of them were checks of access or trust. A share inside one of the person's own folders has a path without `@`, so each of these must ask the record of the share.

## Decision

**What is built here is the core.** The connector places a share with `move_folder` ([decision 0166](0166-the-connector-places-shared-folders.md)), and the site with the dialog of the folder's page ([decision 0167](0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md)). A share that nobody moves stays at the default place.

- **The place is in the record of the share.** `share.parent_folder_id` is the recipient's own folder that holds it, or null for the default place. The place belongs to the recipient: the owner and the other people with the share see nothing of it, and a share that the person only reads can have one.
- **Links and assistants always use `@<name>/…`, and the site shows the place** (the product owner, 2026-12-14). At the default place both are the same. In a folder the site has `<folder>/<name>/…`, for example `Projects/Garden/…`, in the tree, the addresses and the lists. This replaces the first answer of the same day, which gave the path of the place everywhere.
- **Why assistants keep one path.** An assistant remembers paths. With the path of the place, a share that ended or moved left the assistant with a path of the person's own notebook: the next write made a new note there and said that it worked. `@<name>/…` is refused when the share is gone, and opens the share wherever it is.
- **An assistant still learns the place, as data.** `list_folders` says it beside the path of the share, `@Garden/ (3) [in Projects/]`, and `shared.place` in the structured result has it. `start_session` on a folder names the shares in it.
- **A connection that does not see the folder that holds the share gets no place.** The connection can have the share because the person chose it on its own. Then the share is at the top for it: `list_notes` and `start_session` on that folder answer as for a folder that does not exist, and so does every tool for a path through it, also by an earlier name. `move_folder` by that connection rewrites no link by the place that the share leaves (`atSeenPlaces`). Another answer, or a link that changes, would tell the connection that the folder is there.
- **Both forms open the share, for every other reader.** A person can tell an assistant a path from the site, and an old note can have one. The answer gives `@<name>/…`, a refusal too. The path of a place that no share has any more is a path of the person's own notebook, as any other.
- **The form of the path is in one module**, `src/lib/notes/mount-path.ts`, with one function for each reader: `fixedMountPath` for links and assistants, `siteMountPath` for the site. `mountPath` in the sharing module chooses by the scope of the caller, so no tool and no page does. No other module reads or writes the `@`. What is a share, and whose it is, comes from the records (`listMounts`, `mountsForScope`, `mountOf`). The browser gets it in the data of the page.

**Where a share can go** (`placeShare` in the notes service, `placeSharedFolder` in the workspace module):

- Only into a folder of the person's own. Not into another share or the team space. The team space itself does not move.
- The person can share the folder that holds it. The people who get that folder see nothing of the share inside it: for them its path is a folder they cannot see, and they cannot rename or delete a folder around it. The refusal, "Part of this folder cannot be changed", tells them that something hidden is there, and not what it is. A private sub-folder already answers the same.
- Not into a `Skills` folder or a folder in one, because everything there is a rule of the person's own. A share named `Skills` stays at the default place. A folder that holds a placed share, at any depth, cannot become a `Skills` folder or move into one.
- Not where a folder, a note or another placed share has the name. Case and Unicode form do not count, as for the names of mounts, and a note counts with and without `.md`: the note `Projects/Garden.md` keeps the share `Garden` out of `Projects`.
- An assistant needs write access, must see the folder and must be able to change it. It cannot take a share out of a protected folder either, because that would lift the protection.

**The path stays the share's.** No folder or note of the person takes the path of a placed share or a path under it: not a new note or folder, a move, a rename, an import or the starter notes. With the share at `Projects/Garden`, a new note `Projects/Garden.md` is refused too. The site refuses a new note or folder in a folder that is gone since the page loaded, so an old page does not make a folder of the person's own with the name of a share that ended or moved. An import lists such a file with the ones it did not take. A note of the recycle bin whose folder is now the place of a share comes back in the folder that holds the share. The rule holds also while the owner keeps the shared folder private.

**The folder that holds it:**

- A rename or a move takes the share along. It is refused when the path of the share gets too long, as a placement is.
- A delete sends the share back to the default place, and nothing of it is deleted. `delete_folder` without `recursive` refuses a folder that holds a share, because it is not empty. The reply names the shares that went back to the top.
- A connection that sees the share only in that folder cannot delete the folder, because the share would leave its reach. `move_folder` refuses the same change ([decision 0166](0166-the-connector-places-shared-folders.md)).
- A private folder, by its own mark or one above, hides the share from every assistant: notes, search, lists, skills, playbooks and the instructions of the connector.
- In a protected folder assistants only read the share.
- A connection limited to some folders sees a share placed in one of them. A share that was chosen on its own stays in the connection wherever it is, without its place when the connection does not see that folder.

**The app never writes the path of a place into a link.** Each link that it writes to something in a shared folder has the form `@<name>/…`, at every place, because that form opens at every place.

- A placement changes no link of the form `@<name>/…`, and neither does a new name, a new place or a delete of the folder that holds the share.
- A link that the person or an assistant wrote with the path of the place, such as `[[Projects/Garden/Plan]]`, opens while the share is there. When the share leaves that place, in any of those ways, the link gets the form `@<name>/…`. Links by an old name of the share in that folder do too ([decision 0165](0165-a-share-follows-the-name-its-owner-gives-the-folder.md)).
- The rewrite reads a link as a click on it does (`targetLeaving`), also with a slash before the path or spaces around a name. Two folders of the person can differ only in the case of the letters. A link that opens a note of the person's own there stays as it is.
- **Known limits.** Only wikilinks are rewritten. A markdown link by the path of the place, `[plan](Projects/Garden/Plan.md)`, opens nothing after the share leaves, as after a move of a note or a folder of the person's own. When an assistant makes the change, a note that it may not see does not keep its link: a link that stays would tell the assistant that the note is there. When a connection that does not see the folder around a share gives it another place, no link by the old place is rewritten, and these links open nothing until the share is there again. When the person makes that change on the site, the links in all their notes are rewritten, also in a note where such a connection wrote a guess of the place.
- This holds in the person's own notes. Bare names stay as they are, and so do the shared notes. An assistant rewrites only the notes that it can change. Older versions, and notes that were already in the recycle bin, keep a link by the path of a place, and it opens again only when the share is there.

The first build wrote the path of the place into the links. The last review of the work found the defects, and the product owner decided this form on 2026-12-14. Another person who read such a note and had the same share could not open the link. They read in it the name of a folder that nobody shared with them. The link also died when the share ended and started again, and when an older version or a deleted note came back.

**Trust does not follow the path.** The skills and the playbook of a share need the acceptance they needed before, and a placement does not take it away: the fingerprint uses the same `@` path at every place. In `start_session` the person's own folders still come first. The rules of a folder of the person's do not apply in a share inside it, and the rules of the share do not apply outside it. `start_session` on a folder names the shares in it, as data, and says that each one has its own rules.

**Accepted by the product owner on 2026-12-14.** These six rules came from the build, and the product owner accepted each one as it is:

1. `@<name>/…` also opens a placed share, because the links in the shared notes do not change.
2. An assistant cannot take a share out of a protected folder.
3. A share named `Skills` cannot be placed, and a folder that holds a placed share cannot become a `Skills` folder or move into one.
4. A note with the name of the share blocks the placement, and a placed share blocks a new note with its name.
5. A restored note whose folder is now the place of a share comes back in the parent folder.
6. A person who gets the parent folder does not see the placed share, and cannot rename or delete a folder that contains it. The refusal tells them that something hidden is there.

**A placement takes the exclusive lock on the recipient's folders** ([decision 0156](0156-one-lock-on-the-folders-of-an-owner.md)), and reads what it decides on, with the caller's access, after the lock ([decision 0158](0158-a-change-reads-the-access-after-its-last-wait.md)). Every operation that puts something at a new path holds the shared lock and looks for placed shares after it. So the second of the two sees the first one and is refused.

## Consequences

- Migration `0034` adds a nullable column with a foreign key (set to null when the folder goes) and an index. The previous release runs on the schema and does not read the column: it shows every share at `@<name>`. The links that the app writes open there too. A link by the path of a place opens no note there until the next upgrade.
- A release that does not know places can let the person make a folder at the path of a placed share. Then the person's folder keeps the path, and the share shows at the default place until that folder is gone.
- A note page reads the mounts of the reader once, also for a note of their own, because the path alone no longer tells (`PageReads`). A read of one note looks for a note of the person's own first, and reads the mounts only when there is none: no note of their own has a path in a share.
- The owners choose the names of the shares, and each read of the recipient's compares them with the recipient's folders. One query does it for all the names, so its cost does not grow with the names times the folders.
- A placement is in the record of folder changes ([decision 0157](0157-folder-changes-are-recorded.md)) as a move.
- A place ends with the share, also with a declined one. A share that ended and is accepted again starts at the default place. The one exception is the invitation that a rollback makes ([decision 0168](0168-a-rollback-turns-hidden-shares-into-invitations.md)).
- `src/lib/server/sharing/place.spec.ts` and `held-shares.spec.ts` prove the rules through the workspace functions and the connector, `folder-lock.spec.ts` each pair of operations in both orders, and `mount-path.spec.ts` the form of the path. `src/lib/server/mcp/mount-paths.spec.ts` calls every tool with both paths of a placed share and refuses the path of the place in every answer.
- The site shows names without the `@` ([decision 0167](0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md)). A share follows a rename by its owner since [decision 0165](0165-a-share-follows-the-name-its-owner-gives-the-folder.md).

## Alternatives considered

- **Keep the `@` in the name inside a folder** (`Projects/@Garden/…`). Each path would say that it is a share, and the checks could stay as they were. But the person would see a mark in the middle of their own tree, and a check on the form of a path is weaker than one on the record. Rejected.
- **The path of the place for assistants too.** The assistant and the person would say the same path. But a write by a remembered path could reach another notebook than the one meant, and a link that the assistant wrote in a shared note opened for nobody. Rejected by the product owner on 2026-12-14.
- **Links that follow the place**, so that the text of a link is the path that the person sees. The place belongs to one person, and the note can have other readers. Rejected after the review.
- **A path as text in the share, in place of the folder's id.** Each rename of a folder would have to change it, and a delete would leave it behind. Rejected.
- **A folder row in the recipient's notebook for the share.** Every query on folders would have to know that this row is not a folder of the person's. Rejected.
- **Delete of the parent refused while it holds a share.** The person would have to move the share first to delete a folder of their own. Rejected, because the share loses only its place.
