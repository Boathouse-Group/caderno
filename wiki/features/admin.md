---
status: done
phase: v1
updated: 2026-12-13
---

# Admin tab

## Summary

The admins of an installation, on the hosted service and on a self-hosted install alike, run it from one tab, `/settings/admin` ("Admin", "Administração"): accounts, sign-ups, admins, limits, status and a log of every change. It replaces the self-hosted Instance tab, whose email server and sign-in provider settings are one more section here. An admin never sees what people write: an account shows only counts.

Built 2026-11-28 ([decision 0088](../decisions/0088-admins-in-a-table-and-the-configured-admin.md), [decision 0089](../decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md), [decision 0090](../decisions/0090-a-suspended-account-signs-in-and-only-exports.md), [decision 0091](../decisions/0091-sign-ups-held-in-the-database.md), [decision 0092](../decisions/0092-admins-without-limits-no-limits-and-plans-by-hand.md), [decision 0093](../decisions/0093-a-recent-sign-in-in-a-window-with-an-email-code.md), [decision 0094](../decisions/0094-the-status-section-and-email-send-failures.md)); reviewed 2026-11-29 ([decision 0098](../decisions/0098-new-access-needs-a-recent-sign-in.md), [decision 0099](../decisions/0099-only-the-configured-and-first-setup-admins-change-the-installation-settings.md)). Code in `src/lib/server/admin/` and `src/routes/settings/admin/`; proved by `src/lib/server/admin/admin.spec.ts`, `src/lib/server/admin/review-fixes.spec.ts`, `src/lib/server/admin/recent-sign-in.spec.ts`, `src/lib/server/admin/plans.spec.ts`, `src/lib/server/instance/instance.spec.ts`, `src/routes/settings/admin/log.spec.ts` and `tests/e2e/admin.e2e.ts`.

## Behaviour

### Who sees it

- **Admins only.** Admins live in the `admin` table (who, how, added by, when). Everyone else gets 404 at `/settings/admin`, and the tab is not in the settings. `/settings/instance` has no page any more: the request hook answers it with a 308 to `/settings/admin` (`MOVED` in `src/hooks.server.ts`).
- **The first admin.** `ADMIN_EMAIL` names an account that is always an admin: it becomes one when the app starts and whenever it signs in (for an account created after the start), and the tab cannot remove it while the variable names it. It matches only an account whose stored email is ASCII and, in lower case, equals the configured address in lower case (a look-alike with the Kelvin sign does not match); a non-ASCII value stops the start. A suspended account is not made an admin this way either (checked under the admins lock, with a warning in the log that names the account's id). Removing it from the variable does not remove the admin; the tab can then. On a self-hosted install the setup wizard's account is an admin too (migration `0016` copied `instance.admin_user_id` into the table).
- **Admins have no limits** on the hosted service ([plans and limits](plans-and-limits.md)).

### Every change needs a recent sign-in

- Viewing needs the admin role; every action (every post of the tab, the email server and provider settings included) needs a session created in the last 10 minutes (`FRESH_SIGN_IN_MINUTES`). A line under the tab's intro says so: "Changes here need a sign-in from the last 10 minutes."
- When an admin starts an action and the sign-in is older, a window opens on the page ("Confirm it is you"). With a passkey on the account it offers the passkey first and a code by email as the other choice; without one, the code. The code is the sign-in page's ([sign-in](sign-in.md)): 6 digits, 10 minutes, once, 3 tries, the same limits per address and per client, the same answer for a wrong, used or expired code. Its email ("Your code to confirm it is you on {app}") has the code and no link or button.
- A right code or passkey is a new session; the window closes and the action goes on with what was typed or chosen (a plan, an end date, an email). Nothing opens a new tab or leaves the page. When the server still finds the sign-in old (the page was open past the 10 minutes), the window opens and the same form posts again.
- **Without JavaScript** the action answers with the code's steps on the page itself ("Confirm it is you", the code by email, the code field); after the code the page says "Confirmed. Make the change again." and the admin posts the action again. The choices typed into the action are not kept on that path.

### Accounts

- **Search by email**, part of it in any case, up to 20 results; team spaces' own accounts are never listed. Choosing one opens its card (`?account=<id>`).
- **The card** shows the email, the join date, active or "Suspended since …", whether it is an admin, the counts of live notes, storage (bytes of every note it owns), connections and API tokens not revoked, and live sessions, and the plan with its end date ("Personal until 30 December 2026", "…, from a team", and a line when no limit applies). Never a note's text or title, a path, a folder name or a tree.
- **Change the plan** (with plans): any configured plan, with an optional end date (00:00 UTC of that day). From that day the account is on the default plan again; `getPlan` reads the date, no job runs. A person cannot cancel a plan an admin set; any checkout or other plan change ends the hand-set one.
- **Suspend and reactivate.** A suspended person still signs in, but sees only the suspension notice with the export of the whole notebook and "Sign out" ([decision 0090](../decisions/0090-a-suspended-account-signs-in-and-only-exports.md)). Nothing is deleted; reactivating restores everything. An admin cannot be suspended, and a suspended account cannot be made an admin; both checks run under the admins lock, so the two changes at once never leave an account both. Every other page, its data and every form post (enhanced or not) of a suspended person lead to the notice (the hook throws a 303, which SvelteKit turns into the form each request expects); Better Auth's routes and the connector answer 403. A change of a note or a folder that waits for another one when the account is suspended changes nothing. On the site it leads to the notice. In the connector the tool call answers with an error, in the words of the 403 ([decision 0158](../decisions/0158-a-change-reads-the-access-after-its-last-wait.md)). Unsubscribe links from emails (`/email/unsubscribe/`) still work.
- **End all sessions** deletes every session of the account (signed out on the next request). **Revoke all connections** revokes every connection and API token, as the person can one by one. Both ask first.
- **Delete the account on request**, with two confirmations: the account's email typed, then "Delete … for good?". It runs the operator script's deletion (`scripts/account-deletion.ts`, [decision 0081](../decisions/0081-account-deletion-by-an-operator-script.md)) in one transaction with the log row, and shows its refusals as an error: a team space's own account, an admin of the installation (remove it from the admins first), the only admin of a team that has other members. When other people accepted folders of the account, the section shows how many, in the admin's language: "Shared folders that go with it: N. People who accepted them: P." Those folders, and a team where the account is the only member, go with it ([decision 0119](../decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md)). A person can also delete their own account in the settings, with the same deletion ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md), [export and import](export-import.md)).

### Sign-ups

- One switch, "Anyone can sign up", and the allow list (emails and `@domain`). The database holds them once an admin saves; until then `SIGNUPS` and `SIGNUP_ALLOW` give the first value and the section says so ([decision 0091](../decisions/0091-sign-ups-held-in-the-database.md)). Every sign-up rule and the sign-in page's notices read the value in force ([sign-in](sign-in.md)).
- **A save refuses a form that is out of date.** The form carries a hidden `version`, a hash of the mode and the allow list in force when the page loaded; the save compares it with the values in force inside its transaction and refuses, with nothing saved, when they changed since (an account deletion takes its address out of the list, for one). The section says to reload the page and save again.
- **Every save writes a log row** ("Sign-ups saved"), in the save's transaction, and the log shows it right after the save. The row compares the save with the values in force before it (the saved ones, or the configuration's before the first save) and says the mode, "Changed to: …" when the mode changed, and the allow list's changes in counts: "Addresses added: 1, removed: 0, in the list: 3". A save that changes nothing is logged too, as "Nothing changed". The row never names an address or a domain of the list, since the log keeps no emails ([decision 0089](../decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md)). Rows written before the counts existed show the mode only.
- The setup wizard also asks who may sign up, before any account exists. Its answer is a first value like `SIGNUPS` and `SIGNUP_ALLOW`, saved in the settings file, and writes no row; the installation settings section of the tab does not show those two fields and keeps their values.

### Admins

- The list, with how each became one (the configuration, the first setup, or "Added by … on …") and "you". Add an admin by the email of an existing account; remove one. The last admin cannot be removed, and the admin `ADMIN_EMAIL` names cannot be removed here. Changes take one PostgreSQL advisory lock, so two removals at once cannot leave none.
- **Every admin gets an email** when an admin is added or removed, the removed one too, in their own language ([emails](emails.md)). The setup wizard's first admin gets none.

### Limits

- With plans: when `NO_LIMITS=on` the section shows "No limits for everyone" as a checked switch that cannot be changed, with "Set in the server's configuration: no plan limit applies to anyone."; with it off the option is not shown. Then every plan of `PLANS_CONFIG`, read-only: its limits ("No limit" for none, the storage cap included) and its prices from `PRICING_CONFIG` when there are any. After them, read-only like them, the other two plans of the pricing page: **Team**, only when `PLANS_CONFIG` has a `teams` section, with the plan its members get, the seats (from the minimum, to the maximum when there is one), the free trial a team can start (its days and people, or "Not offered" when there is none or the team checkout is off, [decision 0080](../decisions/0080-no-team-trial-without-the-team-checkout.md)), whether the team plan can be bought, and one seat's prices when the pricing file has a `team` entry; and **Enterprise**, handled by contact, with no price or limits. Every value comes from the configuration (`adminPlans` in `src/lib/server/admin/plans.ts`). The plan menu of an account still offers only the plans of `plans`.
- On a self-hosted install: "This installation has no plans and no limits."

### Status

- The version (`APP_VERSION`, the image's commit; "dev" under `pnpm dev`; "Unknown" otherwise), the database (up and its size, or "Not answering"), the last daily database copy (time and size, from `operation_run`; "None recorded"), totals (accounts, accounts active in the last 7 days, live notes, storage, active connections) and the last 20 email send failures: kind, time, SMTP code or error class ([decision 0094](../decisions/0094-the-status-section-and-email-send-failures.md)). No backup line of the volumes in v1.

### Log

- Every action of the tab, newest first, 10 a page. "Newer entries" and "Older entries" are plain links (`?newer=<row id>`, `?older=<row id>`, read by the page's load), so paging works without scripts; the page is found by keyset on the row's time and id, and neither link shows past its end. Each row says what, about which account (its email, or "a deleted account"), counts or the plan where they apply, when and who: the actor's email, "a deleted account" when theirs is gone, or "the server's configuration" only when the configuration acted (`details.by` is `configuration`; `details.source` is only how an admin became one). Written in the action's transaction (`admin_action`), with an id and safe details only: no content, titles, folder names or allow-list addresses. A deletion clears the account's id from every row about it (`details.deletedAccount`), which then shows "a deleted account" with its action and counts; an "Account deleted" row shows "Notes: …, connections: …". Two kinds of row come from outside the tab ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md)): a person who deletes their own account in the settings writes "Account deleted" by "the account's owner, in the settings" (`details.by` is `owner`), with no id; and a deletion that takes the address out of the saved allow list writes "Sign-ups saved" in counts, by the admin who deleted, the owner or "the deletion script" (`details.by` is `script`). Saving the self-hosted settings writes its row right after the file is saved and before the restart, with the groups the save changed (address, name, sign-ups, teams, email server, sign-in provider; names only), or "Nothing changed"; a failed insert is logged as an error and does not undo the save. Every action of the tab that changes something has its kind of row, and a test (`src/routes/settings/admin/log.spec.ts`) fails when a new action has none; only the recent sign-in's steps and the test email write no row.

### The installation's settings (self-hosted)

- The name, public address, teams, email server and sign-in provider of the Instance tab, with the same behaviour (restart after a save, the address proof, the saved secrets), under the same recent sign-in. Who may sign up moved to the Sign-ups section ([self-hosting](self-hosting.md)).
- **Only the account `ADMIN_EMAIL` names and the setup wizard's first admin** see this section and may save it or send its test email; any other admin gets no section, and the actions answer 403 ([decision 0099](../decisions/0099-only-the-configured-and-first-setup-admins-change-the-installation-settings.md)).

## Open questions

- Not in v1: team views, extending a trial, previewing email templates, a site banner: [#37](https://github.com/Boathouse-Group/caderno/issues/37).
- Whether a suspended owner's shared folders should stop accepting their recipients' writes too.

## Related

- [Self-hosting](self-hosting.md)
- [Plans and limits](plans-and-limits.md)
- [Sign-in](sign-in.md)
- [Emails](emails.md)
- [Hosted service](../operations/hosted-service.md)
- [Architecture overview](../architecture/overview.md)
