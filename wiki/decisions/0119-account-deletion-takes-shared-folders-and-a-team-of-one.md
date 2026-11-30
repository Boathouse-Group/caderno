---
date: 2026-11-30
origin: product owner (issue #26, 2026-11-30), details by engineering
status: accepted
---

# 0119 Account deletion takes shared folders and a team of one

Answers the open questions of [#26](https://github.com/Boathouse-Group/caderno/issues/26). Supersedes in part [decision 0081](0081-account-deletion-by-an-operator-script.md) and [decision 0104](0104-a-person-deletes-their-own-account-in-the-settings.md): the refusal for folders other people accepted goes, and the refusal for the only admin of a team holds only while the team has other members. Everything else in both stands.

## Context

Deleting an account (in the settings, in the Admin tab or with `scripts/delete-account.ts`) refused four cases with nothing changed: a team space's own account, an admin of the installation, the only admin of a team, and an account that owns folders other people accepted. The last two waited for a product decision, so some people could not leave without first doing something else. The issue also asked whether the team audit log keeps the name and email of a person who deleted their account, given the privacy policy's "everything in it", and whether the log records that they left.

## Decision

- **Folders other people accepted go with the owner's account**, as "Stop sharing" does: the shares, the folder choices of the recipients' connections and tokens (`connection_folder`), their favourites there, and the notes in those folders, whatever the recipients wrote there. Recipients get no email; their own notebooks are untouched. All of it follows from the database cascade of the owner's folders and notes.
- **The count is shown before.** The delete page says "1 folder you share goes for the people who accepted it." or "{count} folders you share go for the people who accepted them.", and its "What is deleted" sentence says that shared folders go for the people who accepted them and that a team where the person is the only member goes with its space. The script's dry run counts the folders, the people and the folder choices of their connections. The Admin tab's delete section shows the script's own line, in English like the script: "Deleting it also deletes N folders that P other people accepted, with what they wrote there." (`sharedFoldersLine`). The approved page texts have no place for the people count, so it shows only to admins and operators.
- **A team where the person is the only member goes with the account.** The deletion deletes the team space's own account in the same transaction, which takes the team, its space and its notes (recycle bin and versions included), its invitations, its audit log, and the simulated subscription, billing profile and email log of that account. Payments are simulated ([decision 0031](0031-simulated-billing-state.md)), so a paid team's subscription is a row of the team account and goes with it; there is no payment provider to call. When payments become real, deleting a paid team of one needs a cancellation at the provider in this step.
- **With other members, the only admin is still refused**: "You are the only admin of your team, and it has other members. Make one of them an admin first." The other refusals (a team space's own account, an admin of the installation) stay as they were.
- **The team audit log keeps the person's name and email**, as [decision 0028](0028-team-audit-log-and-revocation.md) copies them, and the deletion writes a `member_left` row with the detail `{"reason":"account deleted"}` for each team the person leaves, in the same transaction, before the account's row goes: the actor and subject are the person, copied as "Name <email>" (or the email without a name) and the email. The team page shows it as "Left (account deleted)", and the CSV keeps the detail. A team that goes with the person keeps nothing, so its log is not counted as kept.
- **The privacy policy** says in the deletion bullet that folders you share go for the people who accepted them too, and that the team's log keeps your name and email, and that you left. Its date is 30 November 2026.
- **One transaction**, as before: the checks, the team of one, the "left" rows and the account go together or not at all. The team's row is locked first, and joining a team or changing its members locks the same row, so nobody joins between the check and the delete.

## Consequences

- Every account can be deleted except a team space's own account, an admin of the installation and the only admin of a team that has other members.
- The plan of a deletion has new counts: `sharedFolders`, `sharedPeople`, `othersFolderChoices`, `soloTeam`, `soloTeamNotes`, `soloTeamInvitations`, `soloTeamSubscription`, and `teamsLeft` among what stays. The kept team events and versions in other people's notes leave out those of a team that goes.
- A recipient loses a shared folder without warning when its owner deletes their account. The page tells the owner how many folders, before they confirm.
- Real payments need a step here before a paid team of one can go.

## Alternatives considered

- **Move the accepted folders to a recipient.** It hands one person's notes to another without the owner choosing who. Rejected by the owner.
- **Make another member admin automatically.** The team's members did not choose it. Rejected; the only admin of a team with members still picks the next admin.
- **Email the recipients.** The deletion is the person's choice and "Stop sharing" sends no email either. Rejected.
- **Drop the name and email from the team log.** The log is the admins' record of who did what in their space ([decision 0028](0028-team-audit-log-and-revocation.md)). The owner chose to keep them, with the policy saying so.
- **Show the people count on the delete page.** The approved texts count folders; a new text would need approval. Kept for the Admin tab and the script.
