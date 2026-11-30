---
status: done
phase: v1
updated: 2026-11-30
---

# Emails

## Summary

The app sends its own emails over SMTP: transactional emails that always go, and lifecycle emails that help a person get started and come back. Flows are identified by short IDs; their texts live in the repository under those IDs.

Built 2026-11-26: the engine and flows A, B, C, D, E, F and H, with the sign-up consent, the opt-in list of versions and security notices, preferences and unsubscribe; then the PM's answers of [decision 0033](../decisions/0033-email-review-and-team-billing.md): the flow F categories, the pause notice (D10), the billing emails of paid teams (D1T to D6T) and the marketing pause after E3 ([decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md)). G (the "Talk to us" form for companies) is part of the [public site](public-site.md). Proved by the specs in `src/lib/server/emails/`, `src/lib/server/billing/subscription.spec.ts`, `src/lib/server/billing/team-billing.spec.ts` and `scripts/issue-file.spec.ts`, and by real emails read from MailPit in the end-to-end tests (A1, C2, C3, E4 and unsubscribe in the earlier tests; one email of each of B, D, D10, E, F and H in `tests/e2e/lifecycle-emails.e2e.ts`; D3T and D6T in `tests/e2e/teams.e2e.ts`; S1 in `tests/e2e/sharing.e2e.ts`). Decision 0049 added S1 for shares that wait for an answer and D8T for a lapsed team, and moved D6T to admins only.

### How it works (engineering, 2026-11-26)

- `src/lib/server/emails/flows.ts` lists every email with its category and delay; `EMAIL_FLOWS_CONFIG` (optional JSON) overrides categories, delays, turns emails off and sets the tick. The categories of H1 and H2 cannot be overridden: a config that tries is refused when it is loaded, because they decide who gets an issue. Texts are `email_<id>_subject|title|body|action` in `messages/*.json` (ids in lower case), signed `email_signature` ("Equipa {app}"), as every other email: sign-in, the team and share invitations, the Admin tab's two emails and the deletion of an account.
- `sendFlowEmail` (`send.ts`) sends one email at most once per key (`email_log`), in the person's language (`email_preference.locale`, set at sign-up), only with consent when it is marketing and the person is not in the marketing pause after E3, and only with the list's opt-in when it is `releases`. Marketing and list emails carry an unsubscribe link and the RFC 8058 one-click headers. A failed send frees its key for the next try. An email can add plain links under its text (notes to pick up again) and keeps one button.
- Event emails: A5 at the assistant's first note, C1–C3 after a note creation that passes a threshold or the limit, C5 on upgrade, D7 on cancellation, E4 when the person revokes an active connection (a security notice), P1 when a passkey is added to the account (a security notice), and the confirmation of an account its owner deleted (outside the flows).
- Timed emails: a scheduler in each app process ticks every minute (default) under a PostgreSQL transaction-level advisory lock, so one instance sends (`runEmailTick` in `engine.ts`). Each tick runs flow A, C4, closes ended team trials, flow F (`team-trial.ts`), the billing clock and flow D (`src/lib/server/billing/subscription.ts`), flow E (`inactivity.ts`), flow B (`weekly.ts`), the queued issues of flow H (`issues.ts`) and the `retention` step, which deletes expired sessions, verification rows and request counters (`src/lib/server/retention.ts`, [decision 0076](../decisions/0076-expired-personal-data-deleted-by-the-tick.md)), a connection's activity rows older than 30 days ([decision 0096](../decisions/0096-connection-activity-kept-30-days.md)) the hashes of deleted accounts older than 30 days ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md)) and the ids of handled Stripe events older than 90 days ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)); the issues and `retention` never run in the development tool's tick for one person. Each step runs on its own: a step that throws is logged (`email tick step failed`) and the others still run. `EMAIL_SCHEDULER=off` stops the scheduler in a process.
- The welcome email (A1) goes from the tick, never from the sign-up request ([decision 0128](../decisions/0128-the-welcome-email-goes-from-the-email-tick.md)). The sign-up's `user.create.after` hook sets `user_milestone.welcome_due_at`, after the email preferences, and sends nothing; the first tick after it (within about a minute by default) sends A1 once, in the language of the sign-up. The mark is in the database, so a restart before the tick changes nothing, and the claim of the key `A1` in `email_log` keeps two instances from sending it twice. A refused send is recorded as a send failure, frees its key and is tried again by the next tick, like every lifecycle email; a slow or silent SMTP server holds up only the tick. An account created before this change (migration `0021`) has no mark and never gets A1 from the tick. The review account gets none. Proved by `src/lib/server/emails/welcome.spec.ts`; `scripts/welcome-email-timing.spec.ts` measures the sign-up with each kind of SMTP server.
- Timed emails of D, E and F go at most 48 hours after they are due, so a scheduler that was down never sends a burst of stale emails; the state changes (day 14 of a failed payment, the end of a period) always happen ([decision 0030](../decisions/0030-categories-of-the-remaining-emails.md)).
- Consent: a separate box on the sign-in page (off by default), `/settings/data` to change it and to join the list of versions and security notices (the first card of the page, each box with one sentence on what it sends; a person who signed up with a provider, who was never asked, reads that they can give it there), `/email/unsubscribe/<token>` to leave marketing without signing in, and `/email/unsubscribe/<token>?list=releases` to leave that list.
- Notes in private folders never appear in an email (B and E list notes).
- Development tools (`DEV_TOOLS`, `on` or `off`, on under `pnpm dev` when unset; any other value stops the start): `POST /dev/email-tick` with an optional JSON `{ "at": "<ISO time>" }` runs the timed emails at that moment, and the plan page (for the personal plan) and the team page (for admins of a paid team) can simulate a failed payment ([decision 0031](../decisions/0031-simulated-billing-state.md)). With `at`, the tick only acts on the signed-in person's own account (their emails, their subscription, the trials and the billing of teams they administer, and only they get the emails of those teams) and leaves issues alone, so nobody can move other accounts through time. A request waits up to 15 seconds for a tick that is already running, polling for the lock without holding a database connection, and answers 503 when it stays busy.

## Behaviour

### Principles (decided 2026-11-26, PM)

- Every email has a send condition and a stop condition: whoever already did the step does not get the request.
- One email, one button, short text, signed by the team of the product (the name comes from configuration).
- pt-PT by default, English for people who chose it.
- **Transactional** emails always go: sign-in code and link, expired or revoked connection, limits, payments, invitations, security.
- **Marketing** emails (tips, weekly summary, news, re-activation) need a separate consent given at sign-up, off by default, and every one carries an unsubscribe link.
- Notes are never deleted for lack of payment or inactivity.
- Delays and conditions are configuration. Texts live in the repository with their ID.
- Emails leave the app through an SMTP server given by configuration. In development all emails go to a dedicated MailPit that never delivers outside ([development](../operations/development.md)).
- The SMTP login never goes over an unencrypted connection: with `SMTP_USER` set and `SMTP_SECURE` not `true`, the transport requires STARTTLS and a send fails when the server does not offer it. `SMTP_SECURE=true` is TLS from the start. Without `SMTP_USER` nothing is required ([decision 0084](../decisions/0084-smtp-credentials-only-over-tls.md)).

### The layout (decided 2026-11-30, owner)

From the review of the language and design of every email ([#20](https://github.com/Boathouse-Group/caderno/issues/20)). One `layout()` in `src/lib/server/emails.ts` draws every email, with the colours and sizes of the [design system](design-system.md) written out:

- **Head:** `<html lang="pt-PT">` or `lang="en"` (the email's language), `meta charset`, the viewport, `<title>` with the email's title, and `color-scheme` and `supported-color-schemes` set to `light only`, because the app is light only. Some clients respect it (Apple Mail); the Gmail apps and Outlook ignore it and may invert the colours of an email in dark mode.
- **Preheader:** a hidden line right after `<body>` with the first line of the body (for an issue of flow H, the first line of its text without markdown), so inboxes show it next to the subject. A code to type is never the preheader; the line that introduces it is.
- **Tables for Outlook for Windows:** a full-width table with `bgcolor="#FFFFFF"` holds a table of at most 520 px (a 520 px table inside an Outlook-only comment, since Outlook ignores `max-width`), with the text at 16 px and a line height of 1.5. The button is a table cell with `bgcolor="#89CDFC"`, 8 px corners and 12 / 18 px padding around a link in ink at the `text-button` size (14 / 20 px, 600), 44 px tall as the app's buttons.
- **Logo:** the PNG mark with `alt=""`, since the name sits next to it as text.
- **Plain text:** the button is written as "Label: url" in every email that has one (flows, team and share invitations, the admin change email); the sign-in email keeps "Or sign in on this device with the link:" over its address. Every plain-text part ends with the signature.
- **Reply-To:** with `SUPPORT_EMAIL` set, every email the app sends to people has `Reply-To: SUPPORT_EMAIL` (`sendMail` in `src/lib/server/mail.ts`), so a reply reaches people and never a no-reply `MAIL_FROM`. A3 and A9 ask for a reply, and anyone may reply to a payment, security or deletion email. The "Talk to us" message to `CONTACT_EMAIL` keeps the sender as its Reply-To. Without `SUPPORT_EMAIL` replies go to `MAIL_FROM`, so an install whose sender takes no mail should set it.

### The sign-in email (decided 2026-11-28, owner)

One transactional email per request ([sign-in](sign-in.md), [decision 0085](../decisions/0085-sign-in-by-a-code-in-the-email.md)), `sendSignInEmail` in `src/lib/server/emails.ts`: subject "Your sign-in code for {app}", then "Type this code on the sign-in page:", the 6-digit code shown large, "The code and the link work once and expire in 10 minutes.", "Or sign in on this device with the link:" with the "Sign in" button, and "If you did not ask for this, you can ignore this email." under it, then the signature. The plain-text part has the code alone on its line and the link's address. The earlier email with only the link is gone; its title, button and closing line (`email_magic_link_*`) are the ones this email uses. It is not sent to an address that may not sign up. It goes out in the background, so the answer to the request is the same for every address and an SMTP failure is only logged.

### Milestones the flows react to

- **Activation:** the first note written by the assistant has been opened in the browser.
- **Habit:** the assistant reads the notebook for the first time in a later conversation.

### Categories

Transactional: A1–A4 ([decision 0022](../decisions/0022-first-steps-emails-are-service.md)), C1–C5, D1–D7, D10, D1T–D6T, D8T, E4, F0, F1, F23, F28, F30, F37, P1, S1. Marketing: A5–A9, B1, D8, D9, E1–E3, F3, F7, F14, H1. Their own opt-in list: H2. The choices the brief did not settle are [decision 0030](../decisions/0030-categories-of-the-remaining-emails.md); the PM's review of flow F is [decision 0033](../decisions/0033-email-review-and-team-billing.md).

### The marketing pause after E3 (decided 2026-11-26, PM)

After E3, every marketing email stops for that person until their assistant is active again; service emails and the list of versions and security notices go on (the list has its own opt-in and does not stop after E3, confirmed by the PM in [decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md) and proved by `inactivity.spec.ts`, which sends a releases issue to a person in the pause). The person is in the pause while an E3 of theirs was sent after the last use of any of their connections. A news issue leaves them out of its audience meanwhile, and reaches them if it is still open when the assistant is back ([decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md)).

### Flow A: getting started

| ID  | When                                               | Subject idea                                                                                                                | Stops when                 |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| A0  | Sign-up                                            | Sign-in code and link                                                                                                       | (transactional)            |
| A1  | The first tick after sign-up                       | "Your notebook is ready", button to connect the assistant                                                                   |                            |
| A2  | +24 h without a connected assistant                | "One step left", with the guide for the client                                                                              | an assistant is connected  |
| A3  | +3 days without a connection                       | "Need help connecting your assistant?", replies reach people                                                                | an assistant is connected  |
| A4  | +24 h after connecting, no note from the assistant | "Three things to ask today", three sentences to paste (save this conversation's decisions, plan a project, compare options) | the assistant wrote a note |
| A5  | The assistant's first note                         | "Your first note is in the notebook": open it and fix a line                                                                |                            |
| A6  | +5 days after A5, no read in another conversation  | "Ask your assistant what you decided"                                                                                       | habit reached              |
| A7  | +10 days, activated                                | "Teach your assistant your rules" (first skill)                                                                             | the person has a skill     |
| A8  | +14 days, activated, nothing shared                | "Share a folder" (bonus notes if they accept)                                                                               | the person shared a folder |
| A9  | +21 days, not activated                            | "Anything left halfway?", the last one; afterwards only transactional emails                                                | activated                  |

### Flow B: weekly summary

B1, Monday at 08:30 Lisbon time (summer time included; the email still goes until 20:30 that Monday), only after a week in which the person's assistant created or edited notes of their own notebook (versions written through one of their connections, in the seven days before the slot). It says how many notes the assistant created and edited, how many open tasks (`- [ ]` items) the notebook has, gives links to the three notes the assistant touched last, and one sentence to paste. Once per week (key `B1:<Monday>`).

### Flow C: free plan limits

C1 at the first threshold (what happens at the limit, and how to keep creating notes: the personal plan, inviting someone, tidying up); C2 at the second threshold; C3 at the limit (reading, editing and exporting keep working); C4 seven days after C3 without an upgrade, only if writes were refused, with the real count (`user_plan.refused_creates`); C5 on upgrade. Thresholds come from [plans and limits](plans-and-limits.md).

### Flow D: paid plans

Reads the billing of the personal plan and of paid teams, simulated or written by Stripe's webhooks ([plans and limits](plans-and-limits.md), [decision 0031](../decisions/0031-simulated-billing-state.md), [decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md), [decision 0129](../decisions/0129-payments-through-stripe-billing.md)).

**With Stripe** (decided 2026-11-30, owner; [decision 0129](../decisions/0129-payments-through-stripe-billing.md)). Stripe sends no email: its customer and invoice emails are off. The ids, delays and categories stay. The button of D3, D4 and D5 (and D3T, D4T and D5T) leads straight to Stripe's page for the open invoice, where the person pays with another card or confirms the payment with the bank. When the payment waits for the bank's confirmation (SCA), day 0 sends the `confirm` variant of D3 or D3T (`email_d3_confirm_*`, `email_d3t_confirm_*`: "Confirm your payment", with the button "Confirm the payment"). D6 and D6T go on day 14, when the billing clock cancels the Stripe subscription. Proved on the development server with test clocks: the plain D3 of a declined renewal and the `confirm` variant of one that waits for the bank, both in MailPit with Stripe's invoice page as their button.

| ID  | When                                                                                      | Stops when                                |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| D1  | 30 days before a yearly renewal                                                           | cancelled, a pause is planned, or monthly |
| D2  | 7 days before a yearly renewal                                                            | same as D1                                |
| D3  | The renewal payment failed (day 0)                                                        | the payment went through                  |
| D4  | Day 3 after the failure                                                                   | the payment went through                  |
| D5  | Day 7 after the failure                                                                   | the payment went through                  |
| D6  | Day 14: the notebook moved to the free plan, nothing deleted                              | (sent with the change)                    |
| D7  | On cancellation: the plan stays until the end of the period; the button exports the notes | (event)                                   |
| D8  | 30 days after a paid plan ended (cancelled or after a failed payment)                     | the person has a paid plan again          |
| D9  | 90 days after it ended, the last one                                                      | the person has a paid plan again          |
| D10 | 7 days before a pause ends: the plan and its billing come back (service)                  | the pause was ended or cancelled          |

A paid team gets its own variants, all service emails to the team's admins ([decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md), [decision 0051](../decisions/0051-seat-changes-and-lapsed-team-emails.md)): D1T and D2T (yearly renewal, 30 and 7 days before), D3T, D4T and D5T (failed payment, days 0, 3 and 7), D6T (day 14: the team space is read-only; how to export it from the team page and how to write again by choosing the team plan under "Plan and seats") and D8T (30 days after D6T, while the team is still read-only: the same two ways, and that it is the last email). They name the team and lead to `/settings/team`. Members get none of them. A team has no cancellation, pause, win-back or marketing emails.

The cancellation page (`/settings/plan/cancel`) asks one question (the main reason), offers a pause of one to three months and, for monthly billing, switching to yearly billing, and links to the export. Only a paid personal subscription that is active, past due or paused can be cancelled, from the plan page and by every action of the cancellation page; for anyone else (the default plan, a plan from a team, a plan that already ended) nothing is written and nothing is sent. D7 goes once per cancellation: repeating the request, or a double click, sends nothing more.

### Flow E: inactivity and connections

Activity is the last use of any of the person's connections. E1 after 14 days without assistant activity, with links to the three most recently changed notes; E2 at 30 days, "Pick up where you left off"; E3 at 60 days, the last marketing email of the episode: after it, every marketing email waits until the assistant is active again (see the marketing pause above). When the assistant is back the sequence stops, and a later quiet spell starts it again. E4 when the person revokes a connection (transactional).

### Flow F: team trial

The trial's length is configuration (`teams.trial.days`, [decision 0079](../decisions/0079-team-numbers-in-configuration.md)). The IDs name the days of the trial they were first written for; F0 to F14 count from its start, F23 and F28 back from its end, F30 and F37 on from its end. The delays below are for a 30-day trial: in a shorter one (the length is read from the trial's start and end on the team) those from the start and back from the end shrink in proportion, so every email still goes once, in this order and before the end; a longer trial keeps them as they are ([decision 0082](../decisions/0082-the-trial-emails-follow-the-trial-length.md)). F23's subject states the days left, in the singular for one ("1 day left in {team}'s trial", "Falta 1 dia da experiência da equipa {team}"). The texts that named a length a shorter trial makes false were reworded by the owner (2026-11-30): F7 offers help without naming the week, F14 is "How the team {team} is doing" and F28 names the end date ("On {date} the team space becomes read-only."). F37's "A week has passed" counts on from the end and stays true. An email due during the trial never goes after its end.

Only for teams with a trial, on the hosted service; a team on a self-hosted install never gets these emails ([teams](teams.md)). Every email stops once the team is paid.

| ID  | When                           | To                  | Content                                                           | Stops when             |
| --- | ------------------------------ | ------------------- | ----------------------------------------------------------------- | ---------------------- |
| -   | Day 0, per invitation          | the invited address | the team invitation email, with the inviter's name (teams module) |                        |
| F0  | Day 0 (service)                | admins              | three steps: invite, write a team skill, connect the assistants   |                        |
| F1  | Day 1                          | admins              | invitations not accepted yet, with the count                      | no pending invitations |
| F3  | Day 3                          | admins              | guide to the team skill                                           | the team has a skill   |
| F7  | Day 7                          | admins              | human contact from the company ("Talk to us")                     |                        |
| F14 | Day 14                         | admins              | usage: members, changes to notes and skills, team skills          |                        |
| F23 | 7 days before the end          | admins              | the space becomes read-only with export; choose the plan          |                        |
| F28 | 2 days before the end          | admins              | same, two days left                                               |                        |
| F30 | The end                        | every member        | the space is read-only, nothing deleted, own plans back           |                        |
| F37 | 7 days after the end (service) | admins              | the last one                                                      |                        |

F0, F1, F23, F28, F30 and F37 are service emails; F3, F7 and F14 are marketing. F1 goes only to admins: invitees get the one invitation email ([decision 0033](../decisions/0033-email-review-and-team-billing.md)).

### The Admin tab's emails (decided 2026-11-28, owner)

Transactional, in `src/lib/server/admin/emails.ts` ([admin tab](admin.md)):

- **The code to confirm it is you**, when an action of the tab needs a recent sign-in ([decision 0093](../decisions/0093-a-recent-sign-in-in-a-window-with-an-email-code.md)): subject "Your code to confirm it is you on {app}", title "Confirm it is you", "Type this code in the Admin tab to confirm it is you:", the code shown large, "The code works once and expires in 10 minutes." and "If you did not ask for this, you can ignore this email." No link and no button. In the language of the page that asked. The same email serves every recent sign-in, and its intro names where the code is typed: the Admin tab, the Assistants and tokens tab, the Sign-in tab, or "on the page where you are connecting the assistant" for "Allow" at `/connect` ([decision 0101](../decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md)).
- **An admin added or removed**, to every admin, the removed one too, each in their own language ([decision 0088](../decisions/0088-admins-in-a-table-and-the-configured-admin.md)): subject "{app}: {email} is now an admin" or "{app}: {email} is no longer an admin"; who did it ("{actor} made {email} an admin of {app}. …", "{actor} removed {email} from the admins of {app}.", or "as the server's configuration says" for `ADMIN_EMAIL`), "Every admin gets this email. If you did not expect this change, look at the admin log in the Admin tab." and the button "Open the Admin tab". The setup wizard's first admin sends none.

### Send failures (decided 2026-11-28, owner)

Every `sendMail` names its kind (`sign-in`, a flow id, `team-invitation`, `share-invitation`, `contact`, `admin-change`, `admin-code`). A send the SMTP server refuses is recorded in `email_failure` with the kind, the time and the SMTP reply code or the error's class, never the recipient, subject, body or message; the Admin tab shows the last 20 and the tick deletes them after 30 days ([decision 0094](../decisions/0094-the-status-section-and-email-send-failures.md)).

### Folder shares (S1)

S1, a service email, when someone shares a folder with a person who has an account ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md), [decision 0050](../decisions/0050-share-acceptance-as-built.md)): "{owner} wants to share the folder … with you", what the access allows, that the folder stays out of the notebook and away from the assistant until accepted, and that a decline keeps this folder quiet for 30 days. One button, "Accept or decline", to `/shared`. Once per share (key `S1:<share>:<moment it was made>`). Not sent when the person declined the same folder in the last 30 days. An address without an account gets the share invitation email instead (`sendShareInvitationEmail`): the same subject and title as S1, S1's line on what the access allows, "Sign in to {app} with this email, then accept or decline it under "Shared with me". No password needed." and the button "Sign in to {app}", to the sign-in page.

### A new passkey (P1)

P1, a service email, when a passkey is added to the account ([decision 0101](../decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md), [sign-in](sign-in.md)): subject "A passkey was added to your {app} account", title "A new passkey on your account", "The passkey "{name}" was added to your account on {when} (Lisbon time).", "If it was you, there is nothing to do.", "If it was not you, remove it now in the Sign-in tab of the settings: it signs in to your account without an email." and, on a line of its own, "Then, in the same tab, choose "End other sessions". Also look in the Assistants and tokens tab for any you do not know, and check that nobody else has access to your email." (the order since [decision 0120](../decisions/0120-end-other-sessions-in-the-sign-in-tab.md): ending sessions keeps connections and tokens). One button, "Open the Sign-in tab", to `/settings/sign-in`; no link or code that signs anyone in. A passkey without a name reads "Passkey without a name". The name is cleaned first (`passkeyNameForEmail`): control characters and line or paragraph separators become spaces, runs of whitespace one space, at most 60 characters with an ellipsis, so a name never makes a paragraph of its own; the time is Lisbon time in summer too (14 July 2026 14:05 UTC reads 15:05). Signed with the shared `email_signature`, as every email. Sent from the `hooks.after` of Better Auth's `/passkey/verify-registration`, after the passkey is stored, in the background (`src/lib/server/sign-in/passkey-email.ts`), once per passkey (key `P1:<passkey id>`), in the person's language. It goes without the marketing consent. A failed send is logged and recorded as a send failure (kind `P1`), and the passkey stays.

### The account was deleted

A service email to the address of an account its owner deleted in the settings ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md), [export and import](export-import.md)): subject "Your {app} account was deleted", title "Your account was deleted", "Your account on {app} and everything in it were deleted on {when} (Lisbon time), from the settings.", "Your assistants and tokens no longer have access, and this is the last email we send to this address about the account." and, when `SUPPORT_EMAIL` is set, "If it was not you, write to {email} now." No button. It is not a flow email: the account and its email log are gone, so it is sent once with `sendMail` right after the deletion (`src/lib/server/account/deletion.ts`), in the language of the page. A failed send is logged and recorded as a send failure (kind `account-deleted`), and the deletion stands. A deletion by an admin or by the script sends none.

### Flow G: companies

The "Talk to us" form for companies ([public site](public-site.md)).

### Flow H: opt-in lists

H1 news (the marketing consent) and H2 versions and security notices (their own opt-in in `/settings/data`, off by default). Their issues are written by people ([decision 0032](../decisions/0032-issues-queued-by-a-script.md)):

1. Write the issue in two markdown files, one per language, each starting with front matter: `subject`, and optionally `button` with `url` (an `https://` address or a path of the app such as `/notes`; a path counts only when it resolves to the app's own address, so `//host` and `/\host` are refused; without them the button opens the notebook).
2. Check it: `node --env-file-if-exists=.env scripts/send-issue.ts --list news --pt issue.pt.md --en issue.en.md` prints the subjects and how many people are on the list, and queues nothing.
3. Queue it by adding `--send`. The app sends it on its next scheduler ticks, in each person's language, once per person, with that list's unsubscribe link.

The audience comes from the issue's list: news goes to people with the marketing consent, releases to people with the releases opt-in. Each tick serves the five oldest unfinished issues of lists that are turned on; an issue of a disabled list waits without taking a slot. A recipient whose send fails is tried again after 10 minutes, and given up after 5 failed attempts (each recorded in `email_log` with a key `<H1 or H2>:<issue>:failed:<n>`, and logged), so one address that keeps failing cannot keep an issue open. The scheduler closes the issue on the pass that finds nobody left.

## Open questions

- Which flows a self-hosted instance runs by default.
- The video guides for A2 (the space is prepared, the videos come later): [#22](https://github.com/Boathouse-Group/caderno/issues/22).

## Related

- [Decision 0033](../decisions/0033-email-review-and-team-billing.md): the PM's answers on flow F, the pause notice, team billing and the stop after E3
- [Decision 0034](../decisions/0034-team-billing-and-the-marketing-pause.md): how team billing and the marketing pause are built
- [Decision 0051](../decisions/0051-seat-changes-and-lapsed-team-emails.md): the emails of a lapsed team
- [Folder sharing](folder-sharing.md): S1
- [Admin tab](admin.md): the code to confirm it is you, the admin change email, send failures
- [Sign-in](sign-in.md) and [decision 0085](../decisions/0085-sign-in-by-a-code-in-the-email.md): the sign-in email
- [i18n](i18n.md)
- [Plans and limits](plans-and-limits.md)
- [Teams](teams.md)
- [Self-hosting](self-hosting.md)
