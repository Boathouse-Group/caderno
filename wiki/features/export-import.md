---
status: done
phase: v1
updated: 2026-12-13
---

# Export and import

## Summary

A person can take their notes out and bring notes in without leaving markdown, and delete their account and everything in it from the same tab ("Your data"), after the export is offered. Export keeps working even when an account has reached its limits.

Deleting the account was built 2026-11-29 ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md); `/settings/data/delete`, `/account-deleted`, `src/lib/server/account/deletion.ts`), proved by `src/routes/settings/data/delete/delete-account.spec.ts`, `scripts/account-deletion.spec.ts` and `tests/e2e/delete-account.e2e.ts`.

Built 2026-11-26 (`src/lib/server/notes/transfer.ts`, `/settings/data`, `/export/notebook.zip`, `/export/note/<path>`), proved by `tests/e2e/data.e2e.ts` and `src/lib/server/notes/transfer.spec.ts`. Site search (`/search`, magnifier in the header) was built in the same change; it uses the same index as `search_notes` and covers shared folders the person accepted. It searches for the first 200 characters of the search box, within the search text limit of 1000 characters that `search_notes` has. Its excerpts are plain text with the matches highlighted, as described for `search_notes` in the [MCP connector](mcp-connector.md), and a hit whose note has a `description` shows it in muted text under the note's name ([decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)).

## Behaviour

### Export

- **Full export**: a zip file with all live notes of the person as markdown files, in their folder structure, inside one folder named `notebook-<date>`. The recycle bin and folders shared by others are not included (they belong to their owner). The button posts a form: `/export/notebook.zip` answers only a POST from the site, never a link or an image elsewhere, and at most 10 exports an hour per person ([decision 0045](../decisions/0045-exports-are-form-posts.md)). The team space and its audit log export the same way.
- **Single note**: the markdown of one note ("Download" on the note page), its file name encoded as RFC 8187 asks, so any name the note may have arrives whole.
- **PDF**: "Print" on the note page; the header, the notes list and the buttons are hidden in print.

### Import

- A zip of markdown files, in their folder structure, becomes notes and folders. One folder wrapping everything (as exports and most zip tools make) is dropped.
- Existing notes are kept by default; with "Replace notes that already exist" they get the imported text as a new version.
- An imported note has the date of the import as its creation date and its last change; a note that is replaced keeps its creation date ([decision 0163](../decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md)).
- Other files (images, `.obsidian/`, names a note cannot have) are left out and listed after the import. A markdown file whose name or folder starts with a dot is listed too; `__MACOSX/` and macOS `._` files are left out without a word. File names follow the rules of note names: NFC, `.md` in lower case ([decision 0137](../decisions/0137-note-names-and-the-addresses-that-reach-them.md)).
- Limits against zip bombs: 50 MB unpacked in total and 5000 files; above them the import stops before writing anything. The page states the smaller of 50 MB and the server's request limit (`BODY_SIZE_LIMIT`, `52M` in every deployment, [decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).
- A note above the note cap (256 KB, [decision 0042](../decisions/0042-a-byte-cap-per-note.md)) is left out and named after the import; the rest is imported.
- A note whose turn took too long (another change held it for over 60 seconds, [decision 0142](../decisions/0142-turns-between-people-and-bounded-parse-work.md)) is not imported and is listed apart from the left-out files, with "{count} notes were busy with another change and were not imported. Import the zip again to bring them"; importing the zip again brings it. The import goes on with the next notes after a busy one, and each of them can wait up to 60 seconds for its turn, so a zip with many busy notes can take long.
- At most 10 imports an hour per person ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).

### Limits and states

- Export is always available. A read-only account (for example when a team trial has ended without payment, see [plans and limits](plans-and-limits.md)) can still export everything.
- An import stops when the account is suspended while it runs, and keeps what it imported. The site leads to the notice of the suspension ([decision 0158](../decisions/0158-a-change-reads-the-access-after-its-last-wait.md)).
- Import creates notes, so it follows the note limit of the hosted service, and its reasonable-use storage cap: the import stops at the first file that does not fit, keeps what it imported and says so ([decision 0068](../decisions/0068-a-reasonable-use-storage-cap-per-account.md)).
- Private folders and protected notes are included in the exports of their owner.
- Favourites are not exported, and an import creates none ([decision 0064](../decisions/0064-favourites-per-person-follow-the-note.md)). The order of the sidebar is not exported either ([decision 0163](../decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md)).

### Deleting the account

- **Where.** The last card of "Your data" ("Delete your account") leads to `/settings/data/delete`, which keeps the tab current. The page has three parts: "Delete your account" with "Download the zip" (the export comes first), "What is deleted" (one sentence and the counts of notes, folders and connections) with "What stays", and "Confirm the deletion".
- **What stays**, as the hosted privacy policy says it, each line only where the install has it: the changes made in other people's notes, without the name, and the record of changes to their folders for up to 30 days, also without it ([decision 0157](../decisions/0157-folder-changes-are-recorded.md)); the team's activity log with the name and email, and that the person left (teams on); the PostHog data under the pseudonymous identifier until its retention ends (`PUBLIC_POSTHOG_KEY`); the email provider's sending logs for 1 month (no previews stored), the copy of the server's logs for up to 15 days ([decision 0159](../decisions/0159-the-hosted-service-keeps-a-copy-of-its-logs.md)), the backups within 30 days and, for 30 days, a one-way identifier of the deleted account, only to delete it again after a backup restore (the hosted service). No line links to the privacy policy, so a self-hosted install shows the same page without it ([decision 0083](../decisions/0083-privacy-policy-and-terms-only-on-the-hosted-service.md)).
- **Asking twice, after a recent sign-in.** The person types the account's email (case ignored) and presses "Delete my account". A sign-in older than 10 minutes opens the recent sign-in's window first (a passkey first when there is one, or the code by email), then the action goes on ([decision 0093](../decisions/0093-a-recent-sign-in-in-a-window-with-an-email-code.md)). Then "Delete … for good?" with "Delete for good" and "Cancel". Without scripts the code's steps show on the page, and the second question is a step of the page whose button posts again.
- **Shared folders and a team of one** ([decision 0119](../decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md)). "What is deleted" also says: "Folders you share go for the people who accepted them too, with what they wrote there. A team where you are the only member goes with its space." When folders the person shares were accepted, a line below counts them: "1 folder you share goes for the people who accepted it." or "{count} folders you share go for the people who accepted them." Recipients get no email.
- **What it refuses**, shown instead of the form with what to do: the only admin of a team that has other members ("You are the only admin of your team, and it has other members. Make one of them an admin first."; "Open the Team tab"), an admin of the installation (leave the admins or ask another admin; "Open the Admin tab"), and any other case (a team space's own account, two accounts with the email in different case: ask the admins).
- **The deletion** is the operator script's, in one transaction ([decision 0081](../decisions/0081-account-deletion-by-an-operator-script.md), [hosted service](../operations/hosted-service.md)): what it deletes, keeps and clears is listed there. Sessions, connections, API tokens and OAuth tokens go with the account, so they stop at the next request.
- **After it** the session cookie is cleared and the person lands on "Your account was deleted" (`/account-deleted`, which sends a signed-in visitor to the notes), with "An email to the account's address confirms it." unless the email failed. The email is a service email (subject "Your {app} account was deleted"): when (Lisbon time), that assistants and tokens lost access and that it is the last email about the account, and, with `SUPPORT_EMAIL`, whom to write to if it was not the person. It has no button.
- **The admin log** gets an "Account deleted" row with "a deleted account", the counts and "the account's owner, in the settings" as the actor, never the email or the id ([admin tab](admin.md)).

## Open questions

- Exporting a folder as an Open Knowledge Format bundle, next to the markdown export, is not built ([#48](https://github.com/Boathouse-Group/caderno/issues/48), [decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)).
- How import handles name collisions and front matter that is not valid YAML.
- Whether the export includes version history or only the current text.
- Whether images referenced by markdown are left as plain links, given that the app hosts no images ([decision 0005](../decisions/0005-no-attachments-text-visuals.md)).

## Related

- [Notes and folders](notes-and-folders.md)
- [Versions and activity](versions-and-activity.md)
- [Plans and limits](plans-and-limits.md)
- [Self-hosting](self-hosting.md)
- [Admin tab](admin.md)
- [Hosted service](../operations/hosted-service.md)
