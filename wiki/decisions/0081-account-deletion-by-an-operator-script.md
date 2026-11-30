---
date: 2026-11-28
origin: engineering (2026-11-28)
status: accepted
---

# 0081 Account deletion on request, by an operator script

Partly superseded on 2026-11-29 by [decision 0104](0104-a-person-deletes-their-own-account-in-the-settings.md): a person deletes their own account in the settings with this deletion, which now also clears the sign-in code, the saved allow list's entry, the setup address and the account's id in the admin log. The rest stands as decided here.

Partly superseded on 2026-11-30 by [decision 0119](0119-account-deletion-takes-shared-folders-and-a-team-of-one.md): folders other people accepted go with the account, a team where the person is the only member goes with it, the only admin of a team is refused only while the team has other members, and each team the person leaves logs a `member_left` row.

## Context

The privacy policy of the hosted service tells people to ask for the deletion of their account by email and promises to delete the account and everything in it within 30 days. The app has no self-service deletion. Almost every table references the account with `on delete cascade`, so a bare `delete from "user"` removes most of it, but some rows hold the email without a reference (shares and team invitations addressed to it, remembered declines, pending sign-in links, request counters), and some deletions reach other people: the folders they accepted, the team the person is the only admin of, the connections made through the person's manual OAuth clients.

## Decision

- `scripts/delete-account.ts --email <address>` shows what deleting the account would remove, what stays and what needs a decision, and changes nothing. With `--delete` it deletes, in one transaction. The logic is in `scripts/account-deletion.ts`: plain SQL on postgres.js and erasable TypeScript, so it runs inside the image, whose `Dockerfile` copies both files next to `scripts/send-issue.ts`.
- The transaction locks the account's row, its team and its shares, checks again and then deletes: other people's connections through the person's manual clients are revoked ([decision 0056](0056-manual-oauth-clients-per-person.md)), the rows that hold the email or the account's id without a reference are deleted (request counters by any whole `:`-separated part of their key, compared in lower case, since the limiter lowercases every subject and Better Auth's ids are mixed case), and deleting the account's row cascades to the rest.
- It refuses, with nothing changed, a team space's own account, the instance admin of a self-hosted install, the only admin of a team, and an account that owns folders other people accepted. These need a product decision; until there is one, the operator asks the person to make another member admin or to stop sharing.
- Versions the person wrote in other people's notes keep their rows without the author, and the team audit log keeps its rows with the copied name and email, as [decision 0028](0028-team-audit-log-and-revocation.md) decided; the dry run counts both. Its "folder shares made" row counts the pending and declined ones; accepted shares are the refusal above.

## Consequences

- The procedure is on the [hosted service](../operations/hosted-service.md) page; a self-hosted admin runs the same command.
- A person who is the only admin of their team, or whose folders others accepted, cannot be deleted until they or the product owner settle that case. The open questions are listed on the hosted service page.
- A new table that references the account needs `on delete cascade`, or a step in the script, and a row in its test (`scripts/account-deletion.spec.ts`).
- Backups and server logs are outside the script.

## Alternatives considered

- **Self-service deletion in the settings.** More work (confirmation, a recent sign-in, the team and sharing cases as screens) for a request that is rare before the service opens. Left as an open question.
- **A bare delete of the account row.** It leaves the email in rows without a reference and silently takes other people's accepted folders and the team's last admin with it. Rejected.
- **Calling the app's own functions (`leaveTeam`, `deleteManualClient`).** They need the app's environment and Better Auth's request context, which a script inside the image does not have. Rejected; the script follows their rules in SQL.
