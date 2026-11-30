---
status: done
phase: v1
updated: 2026-11-30
---

# Plans and limits

## Summary

This page records behaviour only. The limits of the hosted service are configuration, and the numbers and prices are not part of this repository. A self-hosted instance has no limits.

Built 2026-11-26 for the free and personal plans (`src/lib/server/plans/`, `/settings/plan`), proved by `tests/e2e/plans.e2e.ts` and `src/lib/server/plans/plans.spec.ts`. The team plan is built on the same configuration ([teams](teams.md)).

## Behaviour

### Configuration

- `PLANS_CONFIG` points at a JSON file outside the public repository with the hosted service's plans; `config/plans.example.json` shows the format with placeholder numbers, and `config/plans.e2e.json` holds test numbers used by the dev server, the tests and CI. Without `PLANS_CONFIG` (self-hosted) nothing is limited and the plan page says so.
- Per plan: `notes`, `notesPerAcceptedInvite`, `notesMax`, `assistants`, `historyDays`, `sharedFolders`, `warnAtNotes` (thresholds for the connector warning), `checkout` (offered on the plan page) and the optional `storageBytes` (the reasonable-use storage cap, below). `null` means no limit.
- A person without a plan row is on `defaultPlan`.
- An optional `teams` section enables the team plan: `memberPlan` (the plan whose limits members' personal notebooks and the team space have while the team is live), `minSeats` (the fewest seats a team may buy, 1 when absent), `maxSeats` (null for no maximum), `trial` (`days` and `seats`; absent, no trial) and `checkout` (whether the team plan can be bought: a paid team, the purchase after a trial or a lapse, seat changes; absent or `false`, no team can be started, not even a trial, [decision 0077](../decisions/0077-team-checkout-by-configuration.md), [decision 0080](../decisions/0080-no-team-trial-without-the-team-checkout.md)). The hosted values of the minimum and the trial live only in the hosted configuration ([decision 0079](../decisions/0079-team-numbers-in-configuration.md), [teams](teams.md)).
- A member of a live team who is on `defaultPlan` gets `memberPlan`; the plan page says the plan comes from the team. Leaving the team, or a trial that ends, puts them back on their own plan, and nothing is deleted.

### No limits, and plans by hand (decided 2026-11-28, owner)

[Decision 0092](../decisions/0092-admins-without-limits-no-limits-and-plans-by-hand.md); every limit check reads `getPlan` in `src/lib/server/plans/plans.ts`, which applies these.

- **Admins of the installation never have limits** ([admin tab](admin.md)): every limit is off for them, the storage cap included; their plan id stays.
- **`NO_LIMITS=on`** (an environment variable, optional) removes every limit for everyone. The Admin tab shows it read-only while it is on and does not offer it otherwise.
- **An admin sets a plan by hand** in the Admin tab, any configured plan, with an optional end date (`user_plan.plan_ends_at`, 00:00 UTC of that day). From then on the person is on `defaultPlan`; nothing runs to change the row. A checkout or any other plan change ends the hand-set plan, and the person cannot cancel it.

### Enforcement (decided 2026-11-26, engineering)

- **Notes:** creating a note (by an assistant, the site, an import, or restoring from the recycle bin) fails with a `limit` error once the owner has as many live notes as the limit. Editing, moving, reading and exporting never stop. Notes from a starter vault or a new account's Demo folder (`is_template`, [decision 0107](../decisions/0107-a-demo-folder-for-every-new-account.md)) and the recycle bin do not count; deleting frees a place; notes written by a recipient in a shared folder count for the owner.
- **On the site:** "New note" at the limit shows the limit message in its dialog (for a share or team space, that the notebook the folder belongs to is full). New folders, renames, moves and deletes, of notes and of folders, never stop ([decision 0035](../decisions/0035-notes-and-folders-on-the-site.md)).
- **Connector warning:** from the first threshold on, `write_note` results carry one factual line: "Notebook usage: N of M notes."
- **Assistants:** active connections and API tokens; a new one beyond the limit is refused on the connect page and the token form (replacing one does not count). Manual OAuth clients do not count; each connection made through one counts for the person who connects ([decision 0056](../decisions/0056-manual-oauth-clients-per-person.md)).
- **Shared folders:** distinct folders the owner shares; sharing the same folder with more people is free.
- **History:** versions older than the plan's window are kept but not listed or restorable.
- **Invitations:** each new account that arrives through the person's invite link (`/convite/<code>`, a 30-day cookie) or through a folder they shared counts once and adds notes up to the ceiling.
- **Plan page** (`/settings/plan`): one plan card with the plan, usage bars, history window and the billing of a paid plan, then the person's team, then the ways up in the same card: "Move to Personal" with the simulated checkout (monthly or yearly, name, two-letter country, optional VAT number) for plans with `checkout`, and "Move to Team", whose button opens the team's trial and purchase in a window (`?team` shows them on the page without JavaScript). A member of a team sees the team in the card and can leave it there; an admin gets a link to the Team tab ([teams](teams.md), [decision 0067](../decisions/0067-team-offer-on-the-plan-page-and-a-team-tab-for-admins.md)). The invite link has its card below. On a self-hosted install the card says there are no limits and holds the team, or "Create a team" where the instance allows it. Going back to the default plan goes through the cancellation page and deletes nothing.
- Prices are not in the repository. The hosted pricing file (`PRICING_CONFIG`) holds a `currency` and, per plan id, `month` and `year` amounts as numbers (for `team`, of one person), an optional `vatIncluded` and, for payments through Stripe, an optional `stripeProduct` ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)). The pricing page and the seat adjustment of the team checkout read the same entry ([decision 0053](../decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md)); the team minimum and trial are not repeated there. An optional `comparison` key in the same file holds the other products' public prices for the comparison page and is validated on its own: when it is malformed only the comparison's prices section is hidden, and the plans' prices stay ([decision 0127](../decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md)). Inside it, Basic Memory's entry (`products.basicmemory`, with an optional `year` and `free.trialDays`) is optional, so a file without it keeps the other products' prices (same decision).
- **Shared folders** count every share the owner keeps, a declined one included, until the owner stops it ([decision 0050](../decisions/0050-share-acceptance-as-built.md)).

### Reasonable-use storage cap (decided 2026-11-27, product owner; built by engineering)

[Decision 0068](../decisions/0068-a-reasonable-use-storage-cap-per-account.md). A guard against abuse that a normal account never meets. It is not a plan limit: the product never shows it, and the terms only say that every plan is for reasonable use.

- **Configuration.** `storageBytes` on a plan, in bytes. Absent or `null` (the default) it is off; self-hosted installs have no `PLANS_CONFIG`, so it never applies there. The value is only in the hosted configuration.
- **What counts.** The UTF-8 bytes of every note the account owns: live notes, the recycle bin, starter-vault notes and the Demo folder's notes, never versions. A share's notes count for its owner; the team space for its own account. The total is a sum over `note.size_bytes`, read from an index.
- **What is refused.** A write that adds bytes and would take the total above the cap, and any new note once the total has reached it: new notes from the connector, the site, a share, the team space, a skill or a starter vault, edits that make a note longer, restoring a longer version, imports (they stop at the first file that does not fit and keep what came in) and moves whose link rewrites make a note longer.
- **What keeps working.** Reading, search, export, edits that keep or reduce a note's size, deleting, moving, restoring from the recycle bin, and deleting for good from the recycle bin, the only action that frees space.
- **Messages.** The connector answers `storage_full` with what still works and to ask the person to delete notes and remove them from the recycle bin for good. The site says the notebook is full and how to free space, or in a share or the team space that the notebook the folder belongs to is full. No message names the cap.

### Where limits come from

- Limits are configuration of the hosted service. The code reads them from configuration and enforces them. It does not hard-code values.
- A self-hosted instance runs with no limits ([self-hosting](self-hosting.md)).

### What can be limited

- The number of notes.
- The number of connected assistants (connections and API tokens).
- The window of version history that stays available.
- The number of shared folders.
- The total bytes of note text an account stores, as a reasonable-use cap that the product never shows (above).

### At the note limit

- Reading, editing and exporting keep working.
- Only the creation of new notes is blocked, with a clear message.
- The recycle bin does not count toward the limit ([versions and activity](versions-and-activity.md)); deleting a note frees its place.
- Notes in folders shared with someone count for the folder's owner, not for the recipient.
- Notes from a starter vault, the notes of the Demo folder a new account starts with, and the product's base skills do not count. A person's copy of a base skill is a note and counts ([decision 0124](../decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)).
- Each accepted invitation raises the limit, up to a ceiling.
- The connector warns the assistant in one factual line when the person reaches two configured thresholds before the limit.
- The plans defined so far: a free plan (limits on notes, assistants, history window and shared folders), a personal plan (unlimited, longer history) and the team plan ([teams](teams.md)). Their sizes live in the hosted configuration (decided 2026-11-26, PM).
- Notes in a team space count for the team, which has the member plan's limits while it is live.

### Team plan and its trial

- See [teams](teams.md).

- Where `teams.checkout` is on, a team starts with the configured trial (`teams.trial`: its days and seats), once per account, or with the simulated checkout for at least `teams.minSeats` seats. With it off, neither.
- When the trial ends without payment, or a paid team's payment has failed for 14 days, the team space becomes read-only and members' personal notebooks go back to each person's own plan. Everything can still be read, and admins export the team space ([export and import](export-import.md)). A checkout makes the space writable again.

### Payments

- **Stripe, in test mode** ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)). With `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, checkouts go to Stripe Checkout and Stripe Billing runs the subscriptions: renewals, payment retries, the bank's confirmation (SCA) and the proration of seat changes. Stripe's webhooks write the same `subscription` states, and flow D sends the same emails. The amounts come from `PRICING_CONFIG` inline, with the Stripe product of each plan (`stripeProduct`) from the same file. A live key stops the start; live payments and open sign-ups are the rest of [#14](https://github.com/Boathouse-Group/caderno/issues/14).
- **Without the keys** (self-hosted, CI, the end-to-end tests) payments are simulated as described below, with the development tools.
- **Checkout off (the hosted service before payments).** Every simulated charge is off by configuration alone, and the pricing page still shows the amounts of `PRICING_CONFIG` ([decision 0077](../decisions/0077-team-checkout-by-configuration.md)): `checkout` absent or `false` on every plan (the plan page then offers no "Move to Personal" and the pricing page's button opens the notebook) and under `teams` (no team can be started, not even a trial; the pricing page's team card and `/equipas` lead to the business contact, [decision 0080](../decisions/0080-no-team-trial-without-the-team-checkout.md)), and `DEV_TOOLS` unset or `off`. Renewals, "Try the payment again" and "Resume now" need a subscription, which only a checkout starts, and a failed payment comes only from the development tools. With all of them off, nothing in the app collects billing data.
- Checkout collects the name, the country and an optional VAT number, and monthly or yearly billing. With Stripe they go on the Stripe customer (the country as its address, the VAT number as an `eu_vat` tax ID), automatic tax stays off, and the card is entered on Stripe's page. One running Stripe subscription per account or team.

### Paid plans through Stripe (decided 2026-11-30, owner; built by engineering)

[Decision 0129](../decisions/0129-payments-through-stripe-billing.md); code in `src/lib/server/billing/stripe.ts` and `stripe-sync.ts`, webhooks at `/stripe/webhook`.

- **Period and renewal.** Stripe's period end is the plan's; Stripe renews, and the billing clock leaves the row alone.
- **Failed payment.** Stripe retries the charge. The plan is `past_due` from the first failure, with D3, D4 and D5 on days 0, 3 and 7, whose button opens Stripe's page for the open invoice. A payment that waits for the bank's confirmation (SCA) gets D3's `confirm` variant, and the plan page says that the bank asks for a confirmation. "Try the payment again" opens Stripe's page. A payment made there brings the plan back. On day 14 the clock cancels the subscription in Stripe, voids its open invoice and moves the notebook to the free plan with D6.
- **Cancellation** sets the cancellation at the period's end in Stripe ("Keep my plan" takes it back); Stripe ends the subscription then, and its webhook moves the notebook to the free plan. A past-due plan is cancelled at once and ends as cancelled, with D7 only. The reason given is kept whatever moment Stripe's webhook about the change arrives. **Yearly billing instead** charges the year now, less the unused part of the month, and starts a yearly period; it takes back a cancellation at the period's end, in Stripe as in the plan's row.
- **No pause** for a Stripe subscription: the cancellation page offers it only for simulated billing.
- **Account deletion** (the settings, the Admin tab or the operator script) cancels the account's Stripe subscription and that of a team of one that goes with it; the script's dry run lists them.
- **Cards only**, set by the app on Checkout and on each subscription's invoices, whatever the Stripe dashboard enables.
- **A payment the app cannot apply** (the account was deleted, or the person joined a team, between Checkout and Stripe's confirmation; or another Stripe subscription already runs the plan, after a checkout in two tabs or by two admins of a lapsed team) is refunded and the subscription cancelled, once, whatever Stripe's retries (a team whose members outgrew the seats bought while Checkout was open is refused the same way). A payment already refunded in part gets the rest. The first subscription stays. The person is told on return: "We could not apply this payment, so we refunded it." (the same text for every cause) If the return from Checkout fails, the page says "The payment went through. The plan becomes active in a few minutes." and the webhook finishes the work.

### Paid plans and their simulated billing (engineering, 2026-11-26)

Without Stripe keys. With them, see "Paid plans through Stripe" above.

[Decision 0031](../decisions/0031-simulated-billing-state.md); code in `src/lib/server/billing/subscription.ts`, emails in flow D ([emails](emails.md)).

- **Period.** The checkout starts a paid period of a month or a year. At its end the plan renews; a simulated renewal always succeeds. The plan page shows the billing and the next renewal date. Yearly plans get a notice 30 and 7 days before.
- **Failed payment.** Only through the development tool on the plan page ("Simulate a failed payment", with `DEV_TOOLS`). The plan stays on for 14 days, with reminders on days 0, 3 and 7 and a "Try the payment again" button that starts a new period. On day 14 the notebook moves to the free plan and nothing is deleted.
- **Cancellation** (`/settings/plan/cancel`): one question (the main reason: it costs too much, not used enough, something missing, another tool, another reason; answering is optional), a pause of one to three months instead, yearly billing instead for monthly plans, and the export of every note. Cancelling keeps the plan until the end of the paid period, then the free plan; "Keep my plan" takes it back until then. A plan with a failed payment or in a pause ends at once; both can be cancelled from the plan page, which shows the cancel link for any active, past-due or paused subscription. Someone on the default plan, or whose plan comes from a team, has nothing to cancel: the page sends them back to the plan page and the actions do nothing. Repeating a cancellation changes nothing.
- **Pause.** From the end of the paid period the notebook is on the free plan for the months chosen, then the plan and its billing come back on their own; "Resume now" brings them back early.
- **Pause.** Seven days before a pause ends, a service email (D10) says that the plan and its billing come back.
- **After the end.** Win-back emails 30 and 90 days later (marketing), until the person has a paid plan again.

### Billing of paid teams (decided 2026-11-26, PM; built by engineering)

[Decision 0033](../decisions/0033-email-review-and-team-billing.md) for the rules, [decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md) for how it is built. A paid team's billing is simulated like the personal plan's, on the account that owns its space.

- **Period.** The team checkout asks for monthly or yearly billing and starts a paid period. At its end the plan renews.
- **Changing the seats** of a paid team whose payment is up to date keeps the current period and its billing, with a proportional adjustment ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md), [decision 0051](../decisions/0051-seat-changes-and-lapsed-team-emails.md)): the seats added or removed count for the whole days left in the period. The simulated checkout shows it before and after the change, as an amount when the hosted pricing file (`PRICING_CONFIG`) has a `team` entry (the amount of one seat per month and per year, in the file's currency), and otherwise in words: "for the remaining 12 of 30 days of this period". Added seats are charged now, removed ones credited at the next renewal; nothing is charged while payments are simulated. A checkout after a trial, a failed payment or a lapse starts a new period. Admins see the billing on the team page, and yearly teams get notices 30 and 7 days before (D1T, D2T, to admins).
- **Failed payment.** Only through the development tool on the team page (admins of a paid team, with `DEV_TOOLS`). The space stays writable for 14 days, with reminders to admins on days 0, 3 and 7 (D3T to D5T) and a "Try the payment again" button for admins. On day 14 the team space becomes read-only with export, members' personal notebooks return to their own plan, and the admins get D6T (how to export, how to choose the plan again), then D8T 30 days later if the team is still read-only, and nothing else ([decision 0051](../decisions/0051-seat-changes-and-lapsed-team-emails.md)). Nothing is deleted.
- **Coming back.** Before day 14, "Try the payment again" keeps the team. After it, the checkout on the team page makes the space writable again and brings back the member plan.
- A paid team has no cancellation, pause or win-back.

## Open questions

Answered in the behaviour above: notes in a shared folder count for its owner, versions older than the window are kept but cannot be restored, and the connector and flow C warn before the limit. Still open:

- Live payments and open sign-ups, the second half of [#14](https://github.com/Boathouse-Group/caderno/issues/14). Payments through Stripe work in test mode ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)).

## Related

- [Admin tab](admin.md)
- [Self-hosting](self-hosting.md)
- [Teams](teams.md)
- [Versions and activity](versions-and-activity.md)
- [Connections and OAuth](connections-and-oauth.md)
- [API tokens](api-tokens.md)
