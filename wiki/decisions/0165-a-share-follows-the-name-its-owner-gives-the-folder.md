---
date: 2026-12-14
origin: product owner (answers to the design of issue #98), details by engineering
status: accepted
---

# 0165 A share follows the name its owner gives the folder

Extends [decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md) and changes one rule of [decision 0021](0021-shared-folders-as-mounts.md) and [decision 0035](0035-notes-and-folders-on-the-site.md): the recipient's name for a share no longer stays as it was at acceptance.

## Context

A share got its name when the recipient accepted it. When the owner gave the folder another name, the recipient went on with the first one, so the two people spoke of the same folder by two names ([#98](https://github.com/Boathouse-Group/caderno/issues/98)).

The name is a part of every path in the share. Links, saved addresses and the memory of an assistant hold such paths. It is also in the fingerprint of the skills that the recipient accepted.

## Decision

**The name and the path change for each recipient. The old path goes on opening. The recipient's notes do not change.**

- **What counts.** Only another name for the shared folder itself. A move by the owner, or a new name for a folder above it, changes nothing for the recipient.
- **The new name follows the rules of acceptance** (`freeMountName`): the safe form, free among the person's shares, their old names and the team space, else with the owner after it. For a share in one of the person's folders it must also be free there, among folders, notes and other shares, and it is never `Skills`. Where the path would get longer than a path can be, the share keeps its name.
- **Old names.** `share_former_name` keeps each name the share had. The paths with one open the share in the form `@<old name>/…`, and in the folder that holds the share now: notes, folders, links, every tool of the connector, and the page of the folder, which sends the browser to the new address. Answers give the new path, to an assistant always as `@<new name>/…`. A write by an old path goes to the share.
- **An old name is taken for every other share and for the team space**, as a present name is, while it opens the share: at acceptance, at a new name by an owner, when the person makes or joins a team, when the team gets another name, and in the folder that holds the share. The other one gets its usual suffix, so `@Obra/…` never goes from one person's folder to another's. A share can have its own old name again. The case of the letters does not count. A name past the limit below opens nothing, so it is free, and so are the old names of a share that waits for an answer again.
- **The person's own folders and notes come first.** The person can give a folder or a note of their own the old path in the folder that holds the share, and then it opens that one.
- **Two shares can still meet at one name**, when one of them had it while the other waited for an answer. A present name then wins over an old one, also when the asking assistant cannot see it, and of two old names the one that was in use last wins. A share cannot go in a folder where its name opens another share by an old name.
- **Old names belong to the share**, for its recipient only, and end with it. The latest 50 stay, because each read of the recipient loads them and the owner chooses them.
- **Links by an old path** stay as the person wrote them. When the share then leaves its place, or the folder that holds it gets another path, a link by an old name in that folder gets the form `@<present name>/…`, as a link by the present path does ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)). A link of the form `@<old name>/…` stays.

**Decided by the product manager on 2026-12-14**, on three questions that the build raised:

1. A share whose owner renamed the folder before this release keeps its name until the owner renames the folder again. The upgrade does not change it.
2. When the new name would make the recipient's path too long, the share keeps its old name, and nobody is told.
3. The recipient can make a folder or a note at an old path of a placed share. The old path then opens the recipient's own item.

**An acceptance of skills stays.** The fingerprint uses the name the share had before its first new name (`share.skills_mount_name`). So a rename turns nothing off and nothing on, and the acceptances from before this decision stay valid. Notes that become skills because the folder is now named `Skills` are a new set, and wait for a yes.

**Two transactions, and a mark between them** (`src/lib/server/sharing/owner-rename.ts`).

1. The rename marks the shares of the folder (`share.rename_pending`) in its own transaction, under the lock on the owner's folders ([decision 0156](0156-one-lock-on-the-folders-of-an-owner.md)).
2. After the commit, each marked share takes its name in a transaction of its own, under the exclusive lock on the recipient's folders. It reads the name that the folder has then, so the last of several renames wins.

Nothing holds the locks of two people at once, so two people who share with each other and rename at the same moment both end. A rename waits at most 5 seconds in all for the folders of the recipients, and at most half a second for those of one person, which also limits each wait for the row of a share while it holds them. A wait that ends this way changes nothing and leaves the other shares of that person for the next call. The order is random, so a person whose folders are always busy does not stop the others. What is left keeps its mark: it opens by the name it has, and the tick takes it up, as does the start of the app. An answer to an invitation reads the folder's name with the share's row locked, so it never takes a name that a rename just replaced.

## Consequences

- Migration `0035` adds the table, a nullable column and a column with a constant default. 1.9.0 runs on the schema and reads none of them. There a share shows its present name, and the old names do not open. Accepted skills of a share whose name changed are off there, and an acceptance given there for such a share must be given again after the next upgrade. Nothing turns on by itself.
- **A share whose owner renamed the folder before this release keeps its name**, until the owner gives the folder another one. Then it follows, and the name it had goes on opening. Nothing changes in bulk at the upgrade.
- The owner's activity has the rename, as before ([decision 0157](0157-folder-changes-are-recorded.md)). The recipient's has no line, because the change is not in their notebook.
- The stamp of the recipient's notebook changes with the name, so an open page refreshes ([decision 0118](0118-the-notes-view-refreshes-itself.md)).
- `src/lib/server/sharing/owner-rename.spec.ts` proves the rules on the site and through the connector, and `folder-lock.spec.ts` the two processes, in both orders.

## Alternatives considered

- **Give the new name at the upgrade to the shares renamed before it.** The names would agree at once, but paths would change for many people in one moment, without an action of the owner. Rejected.
- **Tell the owner when the share keeps its old name.** The message would tell the owner how long the recipient's own folder names are. Rejected.
- **Let another share take an old name.** This was the first rule. The links of the person and the writes of their assistant then went to a folder of somebody else, and the assistant said that all went well. Corrected before the release.
- **Refuse a folder or a note at an old path.** The recipient could not use a name in their own notebook because of a name the owner gave up. Rejected.
- **The recipient keeps the first name.** Nothing to build, and no path ever changes. Rejected by the product owner: the two people name the folder in two ways.
- **Rewrite the links in the recipient's notes.** The notes would name the new path at once. But a change by one person would write versions into another person's notes. Rejected.
- **Everything in the owner's transaction.** No mark and no second step. But it needs the locks of the owner and of every recipient together, and two people who share with each other could wait in a circle. Rejected.
- **A new fingerprint at each rename, in place of the first name.** The text of the skills can change between the two steps, so a rename could accept a text that nobody read. Rejected.
