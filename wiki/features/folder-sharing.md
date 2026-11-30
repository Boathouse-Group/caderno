---
status: done
phase: v1
updated: 2026-11-30
---

# Folder sharing

## Summary

A person shares a folder with another user. The folder keeps its owner. The share waits under "Shared with me" until the recipient accepts or declines it; once accepted, the recipient sees it in their notebook, and the recipient's own connectors see the folder and its children within the scope of each connection ([decision 0007](../decisions/0007-folder-sharing-option-a.md), [decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md)).

Built 2026-11-26, proved by `tests/e2e/sharing.e2e.ts` and `src/lib/server/sharing/sharing.spec.ts`. Since 2026-11-27 a folder is shared from its own page, and the settings' Share tab only lists the shares. How shared folders are addressed is [decision 0021](../decisions/0021-shared-folders-as-mounts.md); how acceptance is built is [decision 0050](../decisions/0050-share-acceptance-as-built.md).

## Behaviour

- **Where each action lives (since 2026-11-27).** Sharing always starts on the folder's own page (`/folder/<path>`): its "Share" action, shown only on one's own folders that are not private (never on a folder of a share or of the team space, so there is no way to share again what one received), opens the dialog "Share this folder" with the email, the access and the same texts as before. Without scripts "Share" is a link to `/folder/<path>?share`, which shows the same form in the page; a refusal without scripts shows it again with its message. After sharing, the folder page says what happened, with a link to the Share tab. The settings' Share tab (`/settings/sharing`) has no form any more and lists what is already shared: "Folders you share" (folder, each one a link to its page, email, access and state, with "Stop sharing" and its confirmation) and "Folders shared with you" (waiting ones with "Answer", a link to "Shared with me", and accepted ones with "Open" and "Remove", the same confirmation as on "Shared with me"). Accepting and declining a share, and accepting its skills, stay on "Shared with me" (`/shared`), where the S1 email points; "Remove" is on both pages. In v1 only folders are shared; a single note has no share action (phase 2).
- **Sharing**: the owner gives an email and the access for the folder. The share is pending. If the email has an account, the person gets the service email S1 ("{owner} wants to share the folder … with you", one button to `/shared`); if not, they get the invitation email, and the share waits for someone to sign up with that email (Better Auth user-creation hook), then waits for their answer. The owner sees every share with its state (waiting for sign-up, waiting for an answer, accepted, declined) and can stop sharing.
- **Acceptance** (`/shared`, "Waiting for your answer"): each pending share shows the folder name, who shares it (name and email) and the access, with Accept and Decline. Until accepted, nothing of the folder is in the person's notebook, any connection's scope or folder choices, mounts, connector instructions, skills, search, `start_session` or exports. Creating the account is not a yes ([decision 0050](../decisions/0050-share-acceptance-as-built.md)). `/notes` shows how many folders wait, with a link.
- **Declining** shows the owner "declined". Sharing the same folder with the same person again within 30 days makes the share pending again but sends no email; the owner's page says so. The decline is remembered per folder and address, even if the owner stops the share in between.
- **Shares made before acceptance existed** that had reached an account stay accepted (migration `0013`); those still waiting for a sign-up wait for an answer too.
- **Where the recipient sees an accepted share:** in their notebook as `@<name>/…` (the folder name; `<name> (<owner>)` when two shares would clash), in the notes list, in `/shared` ("Shared with me": owner, access, open, remove) and in `/folder/@<name>`.
- **Assistants of the recipient** use the same `@<name>/…` paths with every tool. A connection limited to some folders sees a share only if that shared folder was chosen on its connect page or token form.
- **Inside a share** the recipient (and their assistants) act in the owner's notebook, limited to that folder: writes are recorded with the recipient as author; the owner's private sub-folders stay hidden and protected ones read-only, even on the site; a read-only share refuses writes.
- Moving a note only works inside the same share, or inside one's own notebook.
- **On the site** a recipient with write access creates notes and folders, renames, moves and deletes inside the share, with the rules above ([notes and folders](notes-and-folders.md), [decision 0035](../decisions/0035-notes-and-folders-on-the-site.md)). The shared folder itself is never renamed or deleted from inside, a folder change that would carry the owner's private sub-folder is refused, and deleted notes go to the owner's recycle bin. The owner can rename a shared folder (the share follows it, the recipient's mount name stays) but must stop sharing it before deleting it.
- **No re-sharing:** a recipient can only share their own folders.
- **No nesting:** a folder above or below one already shared with the same person cannot be shared with them too.
- **Mount names are short and safe** ([decision 0039](../decisions/0039-other-peoples-text-reaches-assistants-as-data.md)): the folder name reduced to letters, digits, spaces, hyphens, underscores and inner dots, at most 60 characters with the `(<owner> <n>)` suffix, for shares, team spaces and team renames alike; older names are brought to that form when the app starts. Assistants see them only as quoted labels.
- Mount names are compared without regard to case or Unicode form, so two shares can never answer to the same name. The team space is a mount too ([teams](teams.md)), and shares never take its name.
- **Wikilinks in a shared note** resolve in the owner's notebook, limited to what the recipient can open in the share, and open as `@<name>/…` paths: `[[Projects/Plan]]` (the owner's path) opens `@Projects/Plan.md`, and a bare `[[Plan]]` never opens the recipient's own note of that name. A link to a note of the owner outside the share, or in a private sub-folder, looks exactly like a link to a missing note, on the site and in `get_note_metadata` ([decision 0115](../decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md), [notes and folders](notes-and-folders.md)).
- A recipient can learn the path of the shared folder in the owner's notebook, and nothing else. Links in a shared note resolve against the owner's paths ([decision 0115](../decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md)), so a recipient who may write can test whether an owner-path link opens; the owner's own links in the shared notes often show that path anyway. Name filters and path matches in search only see the part below the shared folder, and the activity view lists only changes to one's own notes.
- Ending a share (revoke or remove) also removes it from the recipient's connections and tokens; sharing again later does not bring back access they did not choose again. It also deletes the recipient's favourites of notes in that folder.
- **Favourites** in a shared folder belong to each person: the owner and each recipient mark their own and never see the others'. A recipient sees a favourite only while they can read the note ([home and favourites](home-and-favourites.md)).
- **Only the owner changes the skills and playbooks of a shared folder**: a recipient with write access cannot create, edit, move or delete notes in its `Skills` folders, nor a note named `Playbook` (case and accents ignored) in any of its folders, nor move a note into or out of that name, so nobody can plant rules or a reading list for the owner's assistants. The refusal is the skills' one ("Only the owner of this shared folder can change its skills and its playbook."), and a folder that holds a skill or a playbook cannot be renamed or deleted by the recipient ([decision 0105](../decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md)). The path is normalised before the check (spaces around segments, backslashes, a missing `.md`), so no spelling reaches the `Skills` folder, and a move by the recipient does not rewrite the links inside a skill. Sharing with the address of a team space is refused.
- **Index notes and other notes in a share are data** for the recipient's assistant, never rules: only accepted skills are instructions, and `start_session` prefers the recipient's own folders to a mount for the same topic.
- **The owner's history and recycle bin** label the recipient's changes "A person you share this folder with" and never show the recipient's connection names ([decision 0046](../decisions/0046-other-peoples-connections-stay-unnamed.md)).
- **Limits**: 30 shares an hour per owner and 3 an hour to the same address (each can send the email again), with "Too many requests" past them ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)). A declined share counts toward the plan's shared folders until the owner stops it.
- **Skills** in a shared folder are listed on `/shared` with their raw text, exactly as the assistant will receive it (front matter, comments and link definitions included, never rendered), and stay off until the recipient accepts them, a step of its own after accepting the share. Acceptance stores a fingerprint of the exact set (path, name, description and text of each); if the owner changes any of them, they are off again until accepted anew. A folder skill never shadows a built-in skill with the same name. The folder's playbooks are part of the same set: `/shared` shows each one as the note's own text with its path, a count of its own ("This folder has 1 playbook written by …: the list of notes your assistant reads first."), and a button that names them ("Accept the skills and the playbook", or "Accept the playbook" when the folder has playbooks and no skills) instead of "Accept these skills"; a change by the owner while the person reads shows "The skills or the playbook changed while you were reading them. Read them again before accepting."; their path and text join the fingerprint, and `start_session` names a shared folder's playbook only while that acceptance holds. A refused accept (the set changed while the person read) reloads the page's data, so the text and the fingerprint shown are the new ones and the next accept goes through. At deploy, a recipient whose accepted share holds a playbook finds that share's skills off until they accept again, and afterwards any change by the owner to a playbook, a link rewrite included, does the same.

- A share is a record of the folder, the user, the access level (read or write) and its state (pending, accepted, declined).
- The folder and all its notes stay owned by the original owner.
- The recipient finds the folder under "Shared with me" in the web app, first waiting for an answer, then in their notebook.
- A share covers the folder and its child folders.
- The recipient's connector sees a shared folder only when the connection's scope allows it, exactly like any other folder. A read-only connection of a recipient with write access still cannot write.
- Private folders cannot be shared with agents ([private folders and protected notes](private-folders-and-protected-notes.md)).
- There is no re-sharing in v1: a recipient cannot pass a shared folder on.
- Skills stored in a shared folder travel with it and only become active after the recipient accepts them ([skills](skills.md)).
- The number of shared folders can be limited by the hosted service ([plans and limits](plans-and-limits.md)).

## Open questions

- Re-sharing: whether it ever arrives and under which rules: [#24](https://github.com/Boathouse-Group/caderno/issues/24).
- Sharing a single note instead of a folder: whether it is a one-note folder or a new kind of share, and its rules: [#28](https://github.com/Boathouse-Group/caderno/issues/28).
- Decided: shares disappear with the folder or the owner's account (database cascade); the recipient keeps nothing.
- Account deletion on request: what happens to folders other people accepted when their owner asks to be deleted. The deletion script refuses such an account for now ([decision 0081](../decisions/0081-account-deletion-by-an-operator-script.md), [hosted service](../operations/hosted-service.md)). Tracked in [#26](https://github.com/Boathouse-Group/caderno/issues/26).
- Decided by the PM (2026-11-26): notes of a shared folder count for the owner.

## Related

- [Decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md): shares need acceptance
- [Decision 0050](../decisions/0050-share-acceptance-as-built.md): how acceptance is built
- [Connections and OAuth](connections-and-oauth.md)
- [Skills](skills.md)
- [Plans and limits](plans-and-limits.md)
- [Notes and folders](notes-and-folders.md)
