---
date: 2026-11-29
origin: product (owner approval of issue #10 and answers on what the deletion keeps, 2026-11-29)
status: accepted
---

# 0104 A person deletes their own account in the settings

Follows [decision 0081](0081-account-deletion-by-an-operator-script.md), whose open question "self-service deletion in the settings" it answers. Supersedes in part [decision 0081](0081-account-deletion-by-an-operator-script.md) and [decision 0089](0089-the-admin-tab-shows-counts-and-logs-every-action.md): the admin log no longer keeps the account's id after a deletion. Everything else in both stands.

## Context

The privacy policy promised deletion on request by email within 30 days, and only an admin (the Admin tab) or an operator (`scripts/delete-account.ts`) could do it. A person should not have to write to anyone to leave. The deletion's logic and its refusals were already decided and tested in `scripts/account-deletion.ts`. Checking that logic against the policy's "What stays" found rows that kept the email or the account's id after a deletion: an unused sign-in code (`verification`, identified by `sign-in-otp-<email>`), the admin log's rows about the account (by `target_user_id`, and the account id can be linked to the PostHog identifier, an HMAC of it), the sign-up allow list saved in the Admin tab, and the setup wizard's address in `instance.admin_email`.

## Decision

- **Where.** "Your data" (`/settings/data`) ends with a "Delete your account" card that leads to `/settings/data/delete`, a page of the same tab. The page offers the export first, says what is deleted (with the counts of notes, folders and connections) and what stays, and then asks.
- **The same deletion.** The page calls `deleteOwnAccount` (`src/lib/server/account/deletion.ts`), which runs `deleteAccount` of `scripts/account-deletion.ts` by the account's email, in one transaction, with the same refusals. The record step checks that the account found is the one signed in. The logic stays in `scripts/`, which the app already imports, so the image's script keeps working unchanged.
- **Two confirmations and a recent sign-in.** The post needs a sign-in from the last 10 minutes (the window of [decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md): a passkey first when the account has one, or the code by email, whose email names this page), the account's email typed (case ignored), and the second question ("Delete … for good?"). With scripts the question is the page's alert dialog; without them the first post answers with the question as a step of the page, and its button posts again with `confirmed=yes`. Without scripts the recent sign-in's steps show on the page, as in the Admin tab.
- **Refusals as advice.** The page computes the deletion's plan when it loads. While something stops the deletion it shows what to do instead of the form: the only admin of a team (make another member an admin, with a link to the Team tab), folders other people accepted (stop sharing them, with a link to the Sharing tab), an admin of the installation (leave the admins or ask another admin, with a link to the Admin tab), and anything else (a team space's own account, two accounts with the email in different case: ask the admins of the install). A refusal found only at the post shows the same. The cases decided later in [#26](https://github.com/Boathouse-Group/caderno/issues/26) stay refusals.
- **After the deletion.** Every session, connection, API token and OAuth token goes with the account, so they stop at the next request; the session cookie is cleared (`auth.api.signOut`), and the person lands on `/account-deleted`, which says the account and everything in it were deleted. A service email confirms it to the address (`account-deleted`, sent with `sendMail` since the account and its email log are gone): when, that assistants and tokens lost access, and, with `SUPPORT_EMAIL`, whom to write to if it was not them. A failed send is logged and recorded as a send failure, the deletion stands, and the page leaves out its email line.
- **What stays, on the page.** The page lists the policy's "What stays" for what the install runs: the changes in other people's notes without the name (always), the team's activity log with the name and email (with teams), the PostHog data under the pseudonymous identifier until its retention ends (with `PUBLIC_POSTHOG_KEY`), and the email provider's sending logs for 30 days, the backups and the one-way identifier kept 30 days for restores (on the hosted service, where the privacy policy applies). No text of the page links to the privacy policy, so a self-hosted install has the same page without it ([decision 0083](0083-privacy-policy-and-terms-only-on-the-hosted-service.md)).
- **The deletion also clears, for every caller** (the settings, the Admin tab and the script):
  - the sign-in code of the address (`verification` with the identifier `sign-in-otp-<email>`), as it did the sign-in links;
  - the address from the sign-up allow list the Admin tab saved (`instance.signup_allow`), with the `signups_changed` row any change of the list writes (counts only); an address that only `SIGNUP_ALLOW` names stays, as configuration;
  - `instance.admin_email` when it is the address;
  - the account's id from every admin log row about it: `target_user_id` becomes null and `details.deletedAccount` true, and the log shows "a deleted account" with the action and its counts.
- **Deleting again after a backup restore.** A restore brings back the accounts deleted since the backup. Every deletion (settings, Admin tab, script) writes, in its transaction, a one-way hash of the account's id into `deleted_account` (migration `0018`: the hash and the time), and the email tick's `retention` step deletes rows older than 30 days (`DELETED_ACCOUNT_DAYS`, as in [decision 0076](0076-expired-personal-data-deleted-by-the-tick.md)). The hash is SHA-256 over a fixed label and the id (`deletedAccountHash`, label `caderno deleted account v1:`), in hex. Account ids are random, so a plain labelled digest is enough, and it shares no key or label with the analytics id, an HMAC of the id keyed from `BETTER_AUTH_SECRET` ([decision 0097](0097-product-analytics-and-session-replay-in-posthog.md)); a test checks that the two differ. The restored database holds the table as of the backup, so the operators export the live table before a restore and load it back after, then run `scripts/delete-account.ts --redelete-from-hashes`: a dry run by default, and with `--delete` the same deletion and refusals for every account whose hash is in the table, in one transaction ([hosted service](../operations/hosted-service.md)).
- **The admin log.** A deletion in the settings writes an `account_deleted` row with no actor and no account id, `details` `{ by: 'owner', deletedAccount: true, notes, connections }`; the log names the actor "the account's owner, in the settings". A row the script writes (the allow-list change) says `by: 'script'`, "the deletion script". Every `account_deleted` row shows its counts ("Notes: 3, connections: 1").

## Consequences

- The privacy policy's deletion bullet names the settings (at once) and keeps the email address (within 30 days), and its "What stays" adds the email provider's sending logs (1 month, and no previews are stored) and the one-way identifier kept 30 days for restores. The delete page lists both on the hosted service.
- A restore of a backup is a procedure now: export `deleted_account`, restore, load it back, re-delete, before people use the service again.
- A new place that holds an address or an account id without a foreign key needs a step in `scripts/account-deletion.ts` and a row in its test, as [decision 0081](0081-account-deletion-by-an-operator-script.md) says for tables.
- A suspended person sees only the suspension notice and cannot reach the page ([decision 0090](0090-a-suspended-account-signs-in-and-only-exports.md)); they ask by email.
- `scripts/allow-list.ts` holds the allow list's parsing for the app and the script, and the image copies it next to the deletion.

## Alternatives considered

- **Move the deletion into `src/lib/server`.** The script inside the image cannot import the app's modules, and the app already imports the script's module. Not needed.
- **Keep the admin log's account id.** It outlives the account, and it links to the PostHog identifier. The owner chose to clear it.
- **A deletion that waits (a grace period, an email link to confirm).** The recent sign-in and two confirmations already prove it is the person, and the export comes first. Not now.
- **Log the owner's deletion with the account's id.** The row would keep what the deletion removes everywhere else. Rejected: counts only.
- **Keep a list of deleted emails for restores.** It would keep the very address the person asked to remove. Rejected for the one-way hash of the id.
- **The analytics id as the restore key.** It is already derivable by the server and links to PostHog's data. Rejected for a hash with its own label.
