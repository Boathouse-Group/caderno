# Log

Append-only. Newest entry at the bottom. One entry per session or change, under a heading of the form `## [YYYY-MM-DD] kind | title`.

## [2026-11-25] ingest | Planning session handoff

Ingested `raw/2026-11-25-planning-handoff.md`, the brief from the end of the planning session. It was saved as an immutable raw source with the commercial passages redacted.

The brief fixed the product: a markdown notebook shared by a person and their assistant through a remote MCP connector and a web reader and editor. It also fixed the AGPL-3.0 license, own storage with permissions per folder, SvelteKit, no LLM inference, no attachments, the tool names, OAuth 2.1 connections with a scope, private folders and protected notes, folder sharing (option A), skills with three delivery layers, versions and a recycle bin, export and import, magic-link sign-in, pt-PT and English, the behaviour of plans and limits, SMTP emails with lifecycle flows still to be defined, the visual identity and the LLM Wiki.

Pages created from it: the [product overview](product/overview.md) and [glossary](product/glossary.md), every page under [features](index.md#features), decisions [0001](decisions/0001-agpl-3-open-source.md) to [0011](decisions/0011-brand-from-configuration.md), and the operations pages.

## [2026-11-26] setup | Repository and wiki created

Created the documentation layer of the repository: `LICENSE` (AGPL-3.0), `AGENTS.md` with the schema and the maintenance rules, `CLAUDE.md`, `README.md`, the wiki with its index and this log, and the wiki lint (`scripts/wiki-lint.ts` and its test).

Recorded the first engineering decisions, [0012](decisions/0012-postgresql-only-store.md) to [0018](decisions/0018-validated-env-sveltekit-3.md), and the [architecture overview](architecture/overview.md) derived from them. Everything except the project skeleton is marked as planned.

## [2026-11-26] build | First milestone: end-to-end proof of concept

Built the app skeleton and the first vertical slice, proved by `tests/e2e/poc.e2e.ts`: sign-up by magic link (email read from MailPit), an assistant connecting through OAuth 2.1 (dynamic registration, PKCE S256, refresh token) with a scope chosen on the connect page, `write_note` over MCP, the note in the web reader, and a second read-only connection limited to one folder.

Pages updated: [architecture overview](architecture/overview.md) (now describes the code), [MCP connector](features/mcp-connector.md) (exact tool parameters, error codes, link rewrite on move), [connections and OAuth](features/connections-and-oauth.md) (the flow step by step), [decision 0013](decisions/0013-better-auth-oauth-provider.md) (how the plugins are wired), [i18n](features/i18n.md) (locale never in the URL), [development](operations/development.md) and [testing](operations/testing.md) (real commands). Features with working parts moved to `in-progress`.

Engineering choices made while building, recorded on those pages: `@better-auth/mcp` and `@better-auth/cimd` on top of the oauth-provider plugin; every authorization creates a new connection; `move_note` rewrites links only in notes the caller can change (an independent review found the first version changed and revealed notes outside the scope); a hidden note answers `not_found`; fonts are self-hosted from fontsource rather than loaded from Google Fonts.

## [2026-11-26] review | Independent review of the first milestone

An independent review of the backend found, and this change fixes: `move_note` changing and naming notes outside the agent scope; an endless redirect when a client sends `prompt=login` or `max_age` through the magic-link round trip; a token being accepted for a connection created for another client; case-sensitive link matching in backlinks and moves; private folders reaching a connection scope; prepend corrupting front matter without a trailing newline; note names that inject wikilink syntax. Tests cover each one.

Known gaps kept for later: pending connections whose flow failed are never cleaned up; `move_note` also rewrites links written inside code blocks; the reader resolves wikilinks against the first 500 notes only; a magic link opened after the signed authorization request expired (10 minutes) lands on the notes page without explaining that the assistant must start again.

## [2026-11-26] ingest | Second-milestone brief

Ingested `raw/2026-11-26-second-milestone-brief.md` (plan sizes redacted). It answers the first-milestone questions and sets the order of the second milestone (settings, skills, versions, sharing, search and export, plans, onboarding, emails, public site, directory readiness).

Recorded: [decision 0019](decisions/0019-pt-pt-voice-tu.md) (the "tu" voice), [decision 0020](decisions/0020-move-rewrites-only-writable-notes.md) (links on move), "replace the previous connection" on the connect page ([connections and OAuth](features/connections-and-oauth.md)), the log-only sign-in mode for self-hosting without SMTP ([self-hosting](features/self-hosting.md)), the lifecycle flows and email principles ([emails](features/emails.md)), more limit rules ([plans and limits](features/plans-and-limits.md)), and the credit to Andrej Karpathy for the LLM Wiki pattern in `AGENTS.md`.

## [2026-11-26] build | Settings: connections, API tokens, private and protected

Built `/settings/connections` (connected assistants and API tokens, revoke, recently revoked) and `/settings/folders` (private and protected per folder), the Protect toggle on notes, and "replace the previous connection" on the connect page. API tokens (`nbk_` prefix, stored as a SHA-256 hash) reach `/mcp` with the same scope enforcement as OAuth connections. Revoking also revokes the refresh tokens of the connection. Proved by `tests/e2e/settings.e2e.ts` and `src/lib/server/connections.spec.ts`.

Pages updated: [API tokens](features/api-tokens.md), [connections and OAuth](features/connections-and-oauth.md), [private folders and protected notes](features/private-folders-and-protected-notes.md).

## [2026-11-26] build | Skills and start_session

Built skills as notes in `Skills` folders (top level: everywhere; inside a folder: that folder's rules), three base skills shipped in code, `start_session`, `list_skills` and `get_skill`, the skill index in the connector instructions, the official Skills over MCP extension from the MCP SDK v2, and `/settings/skills` on the site. Proved by `tests/e2e/skills.e2e.ts` (including a client of the extension verifying digests) and `src/lib/server/skills/skills.spec.ts`.

Pages updated: [skills](features/skills.md), [MCP connector](features/mcp-connector.md) (now done).

## [2026-11-26] build | Versions, recycle bin and activity

Built the history page with one-click restore, the recycle bin (restore, delete for good, restore under a new name when the path is taken) and the activity view per connection, backed by a new daily usage table (`connection_usage`, migration `0001`). Proved by `tests/e2e/history.e2e.ts` and `src/lib/server/notes/history.spec.ts`.

Page updated: [versions and activity](features/versions-and-activity.md) (now done).

## [2026-11-26] build | Folder sharing

Built folder sharing (option A): shares by email with read or write access, pending until sign-up, invitation email, `/settings/sharing` for owners, `/shared` and `/folder/@<name>` for recipients, shared folders as `@<name>` mounts for people and assistants ([decision 0021](decisions/0021-shared-folders-as-mounts.md)), skills of shared folders off until accepted (by fingerprint), connections and tokens limited to chosen shares. Migration `0002` adds the `share` table. Proved by `tests/e2e/sharing.e2e.ts` and `src/lib/server/sharing/sharing.spec.ts`.

Pages updated: [folder sharing](features/folder-sharing.md) (now done), [decision 0021](decisions/0021-shared-folders-as-mounts.md).

## [2026-11-26] build | Search, export and import

Built site search (`/search`), the notebook export as a zip, single-note download, print to PDF from the note page, and import of a zip of markdown files (`/settings/data`). Proved by `tests/e2e/data.e2e.ts` and `src/lib/server/notes/transfer.spec.ts`.

Page updated: [export and import](features/export-import.md) (now done).

## [2026-11-26] review | Independent review of sharing and settings

An independent review found, and this change fixes with tests: mount names that differed only in case could send a write to the wrong owner's folder (now compared by NFC and lower case, also in the database index, migration `0003`); the skill fingerprint ignored front matter, so an owner could rename an accepted skill to shadow a built-in one (now covered, and folder skills never shadow built-in ones); a recipient with write access could plant skills active for the owner (skills of a shared folder are now owner-only); name filters and path search could reveal the owner's folders above a share; the activity view showed owners' paths; ending a share left it in the recipient's connection scopes; and smaller issues (instructions for share-only connections, search merging, UTC days for usage, a race when naming mounts, a 500 on a hand-made protect request).

Page updated: [folder sharing](features/folder-sharing.md).

## [2026-11-26] fix | OAuth token requests in production builds

Running the end-to-end tests against the production build showed that SvelteKit's CSRF check refused the OAuth token request (a form post without an `Origin` header, sent server to server), so assistants could not have finished connecting in production. The check now lives in a hook that exempts Better Auth's routes and `/mcp` ([architecture overview](architecture/overview.md)), and CI tests the production build.

## [2026-11-26] build | Plans as configuration

Built plan limits read from `PLANS_CONFIG` (none on self-hosted installs): note limit with invitation bonus, connector warning line, assistant and shared-folder limits, history window, the plan page with invite link and simulated checkout. Migration `0004` adds `user_plan`, `invite_redemption`, `billing_profile` and `note.is_template`. Proved by `tests/e2e/plans.e2e.ts` and `src/lib/server/plans/plans.spec.ts`.

Page updated: [plans and limits](features/plans-and-limits.md).

## [2026-11-26] build | Onboarding

Built person milestones (`user_milestone`, migration `0005`: first sign-in, first call, first assistant note, activation, habit), the three live steps on the empty notebook, guides per assistant at `/ligar/<client>`, two starter templates in both languages that never count toward the plan, and the `welcome-interview` base skill. Proved by `tests/e2e/onboarding.e2e.ts` and `src/lib/server/onboarding/onboarding.spec.ts`.

Pages: [onboarding](features/onboarding.md) (new), [public site](features/public-site.md) (new, planned), [skills](features/skills.md).

## [2026-11-26] build | Email engine, flows A, C and E4

Built the lifecycle email engine (`src/lib/server/emails/`, migration `0006`: `email_preference`, `email_log`, `user_plan.refused_creates`), flows A1–A9, C1–C5 and E4, the marketing consent at sign-in, preferences in `/settings/data` and unsubscribe links. A1–A9 are treated as marketing until the PM decides (question asked). All unit tests now run with a mocked mail transport (`tests/setup/mail.ts`).

Page updated: [emails](features/emails.md).

## [2026-11-26] build | Directory readiness, legal drafts, personal-use mail mode

Prepared the connector for the Claude and ChatGPT directories without submitting anything ([directory listing](operations/directory-listing.md)): titles and full annotations on every tool, a proof that a 2025-era client (MCP SDK v1) works (`tests/e2e/legacy-client.e2e.ts`), long reads cut with a pointer to sections, server icons and website, the OpenAI domain challenge, public connector documentation (`/ajuda/conector`), and drafts of the privacy policy (`/privacidade`) and terms (`/termos`) for legal review. Also built the personal-use mode without SMTP approved by the PM ([self-hosting](features/self-hosting.md)) and replaced the placeholder favicon with the product icon.

## [2026-11-26] feature | Public site

Built the homepage and the landing pages of the second-milestone brief, with the company footer and band, pricing from configuration (prices outside the repository), the contact form for companies, the invite landing and the template previews. Pages touched: [public site](features/public-site.md) (now done). Tests: `tests/e2e/site.e2e.ts`.

## [2026-11-26] decision | PM answers: review account, source link, first-steps emails

Recorded the PM's answers. [Decision 0022](decisions/0022-first-steps-emails-are-service.md): A1 to A4 are service emails and A5 to A9 marketing ([emails](features/emails.md)). Built the password sign-in for the directory reviewers' account, off by default ([sign-in](features/sign-in.md)). The source-code link now comes from `PUBLIC_SOURCE_URL`. Listed every fact the owner must fill in the legal drafts ([directory listing](operations/directory-listing.md)).

## [2026-11-26] feature | Self-hosted setup wizard, one-command install, Kubernetes chart

Third milestone, letter (a). Fixed the image (pnpm 12 through npm, build-time placeholders for the validated environment) and made `docker compose up -d` work with no configuration. Built the first-run setup wizard (setup code from the log, settings, first account signed in as the instance admin), the admin's instance settings page, sign-ups by invitation, `/healthz`, and `scripts/start.ts`, which loads the settings file and restarts the server after a save. Migration `0007` adds the `instance` table. Found that the MCP authorization server refuses a plain-http public address other than localhost, so the wizard refuses it. Added the clean-install test `pnpm test:selfhost` and a Helm chart checked offline only.

Decisions: [0023](decisions/0023-settings-file-and-restart.md) (settings file and restart), [0024](decisions/0024-setup-code-and-first-admin.md) (setup code and first admin), [0025](decisions/0025-self-hosted-signups-by-invitation.md) (sign-ups by invitation). Pages: [self-hosting](features/self-hosting.md) (now done), [sign-in](features/sign-in.md), [Kubernetes](operations/kubernetes.md) (new), [testing](operations/testing.md), [development](operations/development.md), [architecture overview](architecture/overview.md), [glossary](product/glossary.md).

## [2026-11-26] fix | Self-hosting review findings

Fixed the six findings of the review of the self-hosted install. (1) `compose.yaml` passes `BETTER_AUTH_SECRET`, `ORIGIN`, `PUBLIC_APP_NAME`, `SMTP_*` and `MAIL_FROM` through with empty defaults, an empty variable counts as not set (it no longer overwrites a generated secret and crash-loops the app), and the self-hosting page has an upgrade note. (2) The wizard's CSRF check accepts `X-Forwarded-Host`, as the wizard's own address does. (3) A changed public address is saved only with proof that it reaches this process: `/healthz` shows a boot id that the page reads at the new address and posts back. (4) The saved SMTP password is reused only for the same server, port and user. (5) The setup code no longer travels to the new address; the wizard asks for it again. (6) The Helm chart fails without `postgresql.password` when it cannot ask the cluster, and the database password is percent-encoded in `DATABASE_URL` (Compose builds it in `scripts/start.ts`). Pages touched: [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [testing](operations/testing.md), [architecture overview](architecture/overview.md). Decisions 0023 and 0024 are unchanged in substance (0024 mentions the `Host` header for the form check; the check now also reads `X-Forwarded-Host`).

## [2026-11-26] decision | Team rules, HTTPS with Caddy, published image

Recorded the PM's answers on the team plan as [decision 0026](decisions/0026-team-space-and-administration.md) ([teams](features/teams.md)). Added the optional Caddy profile to `compose.yaml` for HTTPS on a domain, and a CI job that publishes the image to this repository's GitHub Container Registry from `main` after the checks and the clean-install test ([self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md)). The admin declared in the environment stays an idea for later.

## [2026-11-26] feature | Team plan

Third milestone, letter (b). Built teams on the rules of decision 0026: the trial (once per account) and the simulated checkout (a minimum of seats, maximum from `PLANS_CONFIG`'s new `teams` section), invitations by email up to the seats with acceptance, the team space as a `team` mount for every member on the web and through the connector, team skills active for all and written only by admins, removal and leaving with the notes kept, roles with a last admin that always stays, "revoke all connections", the audit log with its CSV export, the team-space zip export, the read-only end of the trial and the member plan for personal notebooks. Migration `0008` adds the team tables. The trial emails (flow F) are not built; `closeEndedTrials` in the email tick is their hook. Ten product choices made conservatively are listed as open questions on [teams](features/teams.md). Redacted on 2026-11-28, before the repository became public: the trial's days and seats and the minimum of seats were removed from this entry, since they are commercial terms that now live only in the private deployment configuration ([decision 0079](decisions/0079-team-numbers-in-configuration.md)).

Decisions: [0027](decisions/0027-team-space-owned-by-its-own-account.md) (the space's own account), [0028](decisions/0028-team-audit-log-and-revocation.md) (audit log and revocation). Pages: [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [skills](features/skills.md), [folder sharing](features/folder-sharing.md), [emails](features/emails.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md). Tests: `src/lib/server/teams/teams.spec.ts`, `tests/e2e/teams.e2e.ts`.

## [2026-11-26] fix | Team plan review findings

Fixed the seven findings of the review of the team plan. (1) Team and folder skills could be planted with a path such as `@Team/ Skills/x.md` or `@Team/a\Skills\x.md`: the check looked at the raw path, the service stored the normalised one. The mount resolution now normalises the owner's path once, and the notes service refuses writes, deletes, moves and link rewrites in a skills folder through `Scope.skillsLocked` on the stored path. (2) "Revoke all connections" stamps the database clock, which `connection.createdAt` uses. (3) Admin actions lock the team row first and then read the actor's membership with its row locked, so a just-demoted admin reads the new role. (4) Cancelling an invitation and closing a trial write their audit event in the same transaction. (5) Sharing with the address of a team space is refused. (6) Members see "Team member" instead of a name made from an email. (7) Admins see the team space's recycle bin and each team note's history in the team settings, can restore from both with `note_restored` or `skill_restored` events, and cannot once the trial has ended. Also built the PM's changes of [decision 0029](decisions/0029-team-plan-choices.md): (A) teams on self-hosted installs, as plain teams with no trial, checkout or seat limit, created by the instance admin by default (`TEAM_CREATION`: `admin`, `everyone` or `off`, saved on the instance settings page and in the wizard); (B) admins rename the team, and the mount changes for every member with the usual suffix on a clash; (C) the revoke button explains that later connections see the space again and that removal shuts a person out for good; (D) members download notes one by one from the team space, now covered by a unit test and the e2e. Pages touched: [teams](features/teams.md), [folder sharing](features/folder-sharing.md), [self-hosting](features/self-hosting.md). Decisions 0027 and 0028 are unchanged. Tests: `src/lib/server/teams/teams.spec.ts`, `src/lib/server/sharing/sharing.spec.ts`, `src/routes/export/note/[...path]/note-export.spec.ts`, `tests/e2e/teams.e2e.ts`.

## [2026-11-26] feature | The remaining lifecycle emails: B, D, E1 to E3, F and H

Third milestone, letter (c). Built the weekly summary (B1, Monday 08:30 Lisbon time, only after a week with assistant activity), the paid-plan emails (D1 to D9) on a new simulated billing state with renewals, a failed payment and its 14 days, the cancellation page with one question, a pause or yearly billing and the export, and win-back; inactivity (E1 to E3); the team trial emails (F0 to F37, never for self-hosted teams); and the opt-in lists of news and of versions and security notices (H1, H2), whose issues `scripts/send-issue.ts` queues. Added development-only tools (`DEV_TOOLS`: a failed payment, `POST /dev/email-tick`). Migration `0009` adds `subscription`, `email_issue` and `email_preference.releases`. The engine's sending moved to `src/lib/server/emails/send.ts`.

Decisions: [0030](decisions/0030-categories-of-the-remaining-emails.md) (categories and timing), [0031](decisions/0031-simulated-billing-state.md) (simulated billing and development tools), [0032](decisions/0032-issues-queued-by-a-script.md) (issues queued by a script). Pages: [emails](features/emails.md) (now done), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [architecture overview](architecture/overview.md), [development](operations/development.md). Tests: the specs in `src/lib/server/emails/`, `src/lib/server/billing/subscription.spec.ts`, `scripts/issue-file.spec.ts`, `tests/e2e/lifecycle-emails.e2e.ts`.

## [2026-11-26] fix | Email review findings

Fixed the seven findings of the review of the lifecycle emails. (1) `POST /dev/email-tick` with `at` only acts on the caller's own account and the teams they administer, and leaves issues alone; waiting for the tick lock polls without holding a pooled connection, for at most 15 seconds, with at most three waiting callers, and answers 503 when busy; `DEV_TOOLS` accepts only `on` or `off`. (2) A paused subscription can be cancelled from the plan page, and the cancel page accepts it. (3) Every action of the cancel page checks for a paid personal subscription that is active, past due or paused (`cancellableSubscription`); nothing is written for anyone else, and D7's key is tied to the period, so a repeat or a double click sends nothing more. (4) The audience of an issue comes from its list, and a config that overrides the category of H1 or H2 is refused when it is loaded. (5) Issues of disabled lists do not take a slot, and a recipient whose send keeps failing is retried after 10 minutes and given up after five recorded attempts. (6) An issue button is an `https://` address or a path that resolves to the app's own origin; `//host` and `/\host` are refused when the file is read and again when the issue is sent. (7) Each step of the tick runs in its own try/catch; the weekly summary no longer uses `regexp_count` (PostgreSQL 15), so the PostgreSQL 16 requirement stands. Pages touched: [emails](features/emails.md), [plans and limits](features/plans-and-limits.md), [development](operations/development.md), [architecture overview](architecture/overview.md), and the development-tools and delivery paragraphs of [decision 0031](decisions/0031-simulated-billing-state.md) and [decision 0032](decisions/0032-issues-queued-by-a-script.md). Tests: the specs in `src/lib/server/emails/`, `src/lib/server/billing/subscription.spec.ts`, `src/env.spec.ts`, `scripts/issue-file.spec.ts`, `tests/e2e/lifecycle-emails.e2e.ts`.

## [2026-11-26] setup | Screenshots for the visual review

Took the screenshots of the third milestone (twelve screens at 1440 px and 390 px) and published them on the orphan branch `screenshots`, with an index and the script that retakes them ([testing](operations/testing.md)). Gaps seen: the phone header wraps to two lines when signed in, and the version history shows Mermaid diagrams as code.

## [2026-11-26] feature | Decision 0033 built: flow F categories, the pause notice, team billing, the stop after E3, and two visual fixes

Fourth milestone, letter (a). Built the PM's answers of [decision 0033](decisions/0033-email-review-and-team-billing.md): F0 and F37 are now service emails (with F1, F23, F28, F30), F3, F7 and F14 stay marketing, and F1 still goes only to admins; D10, a service email seven days before a pause ends; simulated billing for paid teams on the `subscription` row of the account that owns the space, with monthly or yearly billing at the team checkout, renewal notices and failed-payment reminders to admins (D1T to D5T), the read-only space on day 14 (a new team status `lapsed`, read as `ended` like a trial that ended; migration `0010`) with D6T to every member, "Try the payment again" and the development tool on the team page for admins, and the checkout to come back; and the marketing pause after E3, read from the email log, which also keeps people out of news issues until their assistant is back. Fixed the two gaps of the screenshots review: on a phone the signed-in header keeps one line, with Settings, Sign out and the language in a "Menu" panel, and the version histories draw Mermaid diagrams through the reader's component (`NoteHtml.svelte`).

Decision: [0034](decisions/0034-team-billing-and-the-marketing-pause.md). Pages: [emails](features/emails.md), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [visuals](features/visuals.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [development](operations/development.md). Tests: `src/lib/server/billing/team-billing.spec.ts`, `src/lib/server/billing/subscription.spec.ts`, `src/lib/server/emails/inactivity.spec.ts`, `src/lib/server/emails/team-trial.spec.ts`, `src/lib/server/emails/flows.spec.ts`, `tests/e2e/layout.e2e.ts`, `tests/e2e/lifecycle-emails.e2e.ts`, `tests/e2e/teams.e2e.ts`.

## [2026-11-26] feature | Notes and folders managed on the site

Fourth milestone, letter (b), the part on notes and folders. The site creates notes (empty, opened in the editor) and folders, renames and moves notes with their links rewritten as `move_note` does, renames folders in place (marks, shares, connection scopes and the folder's notes in the recycle bin follow) and deletes notes and folders to the recycle bin, through the same workspace and notes service as the connector. Folders that are or hold a private, protected or shared folder cannot be deleted; inside a share or team space the mount's rules apply (write access, protected content, locked skills folders, a hidden private sub-folder, never the root). New base components: Dialog and Select. Refusals now carry a `NoteError.reason`.

Decision: [0035](decisions/0035-notes-and-folders-on-the-site.md). Pages: [notes and folders](features/notes-and-folders.md) (now done), [versions and activity](features/versions-and-activity.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md). Tests: `src/lib/server/notes/site-changes.spec.ts`, `tests/e2e/notes-manage.e2e.ts`.

## [2026-11-26] feature | Sign-in with Google or another OpenID Connect provider, and passkeys

Fourth milestone, letter (b), the part on sign-in. Sign-in with one OpenID Connect provider, Google by default, is ready by configuration (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ISSUER`, `OIDC_NAME`, also editable in the setup wizard and on the instance settings page, with the redirect URI to register) and off when unset, through Better Auth's generic OAuth plugin with discovery and verified ID tokens. Every new account now needs a verified email, a provider identity joins a magic-link account only on verified emails, provider sign-ups follow the same rules as magic links (setup gate, invite-only, never a team space's address, the sign-up flows), refusals are explained on the sign-in page, and the sign-in resumes an assistant's authorization. Passkeys through `@better-auth/passkey` (migration `0011`): added, listed and removed on the new settings tab "Sign-in", used on `/login`, never creating accounts. No session is ever created for a team space's account. The `/design` page shows the Dialog and the Select. Two notes messages no longer put `@.` in the generated JSDoc, which broke `pnpm check`.

Decisions: [0036](decisions/0036-sign-in-with-an-openid-connect-provider.md) (the provider, verified emails, linking), [0037](decisions/0037-passkeys-added-by-signed-in-people.md) (passkeys). Pages: [sign-in](features/sign-in.md) (now done), [self-hosting](features/self-hosting.md), [connections and OAuth](features/connections-and-oauth.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [development](operations/development.md), [testing](operations/testing.md), [Kubernetes](operations/kubernetes.md). Tests: `src/lib/server/sign-in/sign-in.spec.ts`, `tests/e2e/sign-in-provider.e2e.ts` (a second app with a test OpenID Connect provider, `tests/e2e/helpers/oidc-provider.ts`), `tests/e2e/passkeys.e2e.ts` (Chrome's virtual WebAuthn authenticator). CI builds the app in its own step, and both end-to-end apps run that build.

## [2026-11-26] lint | Closing the v1 feature pages

Read the remaining in-progress v1 pages against the code and marked them done: [i18n](features/i18n.md) (the email language follows the header choice), [skills](features/skills.md) (acceptance of shared-folder skills is built), [design system](features/design-system.md) (icon and favicon done), [visuals](features/visuals.md) (Mermaid everywhere; Excalidraw is phase 2), [plans and limits](features/plans-and-limits.md) (only the payment provider remains, after v1) and [teams](features/teams.md). Removed open questions the built behaviour already answers.

## [2026-11-26] feature | Quality pass: accessibility, phone, keyboard, screen reader and copy

Fourth milestone, letter (c). Added `@axe-core/playwright` and an audit of every page a person reaches (WCAG 2.1 A and AA, pt-PT, 1440 and 390 px, signed out and signed in, dialogs and the editor open). The first run found 196 findings (one rule failing on one page) of four rules: colour contrast (98, paper text on coral buttons and badges), a visible label missing from the accessible name (93, the language switch), scrollable code blocks the keyboard could not reach (3) and a file input without a label (2). Fixed all of them: coral is now `#CA4A25` (paper on it 4.6:1), the language switch says "PT"/"EN" with the full name for screen readers, command blocks wrap, wide note tables, code and diagrams take focus when they overflow, the import field has a label. Then: a skip link, a focus ring on checkboxes and the file input (the forms plugin removed it), 44 px targets on a phone (header icons, language switch, footer, guide links, note tree, breadcrumbs, back links, checkbox rows), long words and tables in notes no longer widen the page, one polite live region for messages that appear after load, a persistent status for the search count and saved settings, `<html lang="pt-PT">`, search page titles with the query, error pages per status (404, 401, 403, server) with a way back and `src/error.html` for the worst case, empty states with one sentence and one action (recycle bin, activity, folder, shared with me). Copy: one word per concept (links between notes are "links", "administrador", "palavra-passe", "restaurar", "Instalação"), the tokens section explains what a token is, no OAuth or scope where people read, "com export" and "revêem" fixed.

Decision: [0038](decisions/0038-accessibility-and-plain-language-baseline.md). Pages: [design system](features/design-system.md), [i18n](features/i18n.md), [glossary](product/glossary.md), [testing](operations/testing.md). Tests: `tests/e2e/accessibility.e2e.ts`, `tests/e2e/keyboard.e2e.ts`, `tests/e2e/phone.e2e.ts`, `tests/e2e/helpers/axe.ts`, axe steps in `tests/e2e/sign-in-provider.e2e.ts` and `tests/selfhost/install.selfhost.ts`. `data.e2e.ts` and `plans.e2e.ts` read the import result inside `<main>` (the live region repeats it), and `passkeys.e2e.ts` waits for the consent page to hydrate before choosing.

## [2026-11-26] fix | End-to-end security review

Fixed the findings of an end-to-end security review of HEAD. Text from other people reaches an assistant as data: mount names have a short safe form (stored ones normalised at start), names in the instructions are quoted, note text in every tool result is fenced between begin and end lines with a random code, the instructions say that notes are data, only skills are instructions and each is labelled by source, own folders win over mounts in `start_session`, and `/shared` shows the raw skill text the assistant receives. Request limits in PostgreSQL (migration `0012`, `rate_limit`) for sign-in links, review passwords (with a lockout), shares, team invitations, the companies form, exports, imports and MCP requests, with the client address from `TRUSTED_PROXIES`; Better Auth's limiter uses the same table and address, with looser rules for the server-to-server OAuth endpoints. Security headers on every response and a nonce-based Content-Security-Policy; images in notes are placeholders. A 256 KB cap per note on every write path, the import's per-file cap too (oversized files are reported, not fatal). Saving the instance settings needs a sign-in from the last 10 minutes, and the self-hosting page states the admin's trust level. Writes into hidden folders answer `not_found`; exports are form posts; the owner's history and recycle bin no longer name other people's connections; "replace the previous connection" matches the client id; the compose port is published on loopback; `BODY_SIZE_LIMIT=52M` everywhere and the import page states the real limit. Found on the way: `start_session` never found the index note of a mount (the `@` stayed in the folder name), and Better Auth's per-address defaults would refuse assistant platforms that share addresses.

Decisions: [0039](decisions/0039-other-peoples-text-reaches-assistants-as-data.md), [0040](decisions/0040-rate-limits-in-postgresql.md), [0041](decisions/0041-security-headers-and-content-security-policy.md), [0042](decisions/0042-a-byte-cap-per-note.md), [0043](decisions/0043-instance-settings-need-a-recent-sign-in.md), [0044](decisions/0044-hidden-folders-answer-writes-as-not-found.md), [0045](decisions/0045-exports-are-form-posts.md), [0046](decisions/0046-other-peoples-connections-stay-unnamed.md), [0047](decisions/0047-replacing-a-connection-matches-the-client.md), [0048](decisions/0048-self-hosted-port-and-body-size.md). Pages: [MCP connector](features/mcp-connector.md), [folder sharing](features/folder-sharing.md), [skills](features/skills.md), [sign-in](features/sign-in.md), [connections and OAuth](features/connections-and-oauth.md), [versions and activity](features/versions-and-activity.md), [export and import](features/export-import.md), [notes and folders](features/notes-and-folders.md), [visuals](features/visuals.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [self-hosting](features/self-hosting.md), [teams](features/teams.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [development](operations/development.md), [testing](operations/testing.md), [Kubernetes](operations/kubernetes.md). Tests: `src/lib/server/rate-limit/limiter.spec.ts`, `src/lib/server/rate-limit/client-ip.spec.ts`, `src/lib/server/instance/fresh-sign-in.spec.ts`, `src/lib/markdown/render.spec.ts`, `src/env.spec.ts`, and new cases in `sharing.spec.ts`, `skills.spec.ts`, `service.spec.ts`, `history.spec.ts`, `transfer.spec.ts`, `connections.spec.ts`; `tests/e2e/security.e2e.ts`, `tests/e2e/helpers/test.ts` (no policy violation in any test), and changes to `sharing.e2e.ts`, `skills.e2e.ts`, `settings.e2e.ts`, `data.e2e.ts`, `teams.e2e.ts`.

## [2026-11-26] setup | Screenshots retaken for the end of v1

Retook every screen on the `screenshots` branch from `main` 5412ec4 at 1440 px and 390 px, and added the new-note dialog, the team settings, the sign-in settings with a passkey and the phone header menu ([testing](operations/testing.md)). Both earlier gaps are fixed in the new set.

## [2026-11-26] feature | Share acceptance, external image links, lapsed teams, seat changes, consent, excerpts and the phone note page

Built [decision 0049](decisions/0049-share-acceptance-and-fifth-milestone-answers.md). Shares wait for the recipient's answer (migration `0013`: `share.status`, `responded_at`, `share_decline`; shares that had reached an account stay accepted): only accepted shares are mounts, so pending and declined ones never reach the notebook, connections, instructions, skills, search, `start_session` or exports; "Shared with me" has Accept and Decline, `/notes` says how many wait, the sharer sees waiting for sign-up, waiting for an answer, accepted or declined; the new service email S1 tells an account holder; a decline is remembered per folder and address and a share made again within 30 days sends no email; a sign-up is not a yes. Notes show a link that opens a blocked http(s) image in a new tab (no referrer, no opener). A lapsed team's admins get D6T (now admins only, with how to export and how to restore) and D8T 30 days later, nothing else. A seat change of a paid team keeps the billing period, with the adjustment for the days left shown in the simulated checkout, in words or with amounts from an optional `amounts` section of the hosted pricing file. The releases list going on after E3 is now tested through the issue queue. `/settings/data` opens with the email choices, says so to provider sign-ups and saves "my choices". Search excerpts (site and `search_notes`) are plain text with the matches marked. On a phone the note's actions are "Edit" and a "More" disclosure, and "New note" and "New folder" moved into the notes list panel. Also: a request without a connection address no longer throws in `handleClientIp` (one shared unknown client, logged once), and Playwright runs one local worker.

Decisions: [0050](decisions/0050-share-acceptance-as-built.md), [0051](decisions/0051-seat-changes-and-lapsed-team-emails.md); notes added to [0021](decisions/0021-shared-folders-as-mounts.md) and [0034](decisions/0034-team-billing-and-the-marketing-pause.md). Pages: [folder sharing](features/folder-sharing.md), [emails](features/emails.md), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [sign-in](features/sign-in.md), [MCP connector](features/mcp-connector.md), [notes and folders](features/notes-and-folders.md), [visuals](features/visuals.md), [export and import](features/export-import.md), [design system](features/design-system.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md). Tests: `sharing.spec.ts` (states, scopes, quiet period, S1, the migration), `team-billing.spec.ts` (seat changes, D6T and D8T), `proration.spec.ts`, `settings/team/texts.spec.ts`, `plain.spec.ts`, `render.spec.ts`, `service.spec.ts`, `pricing.spec.ts`, `flows.spec.ts`, `inactivity.spec.ts`, `client-ip.spec.ts`; `tests/e2e/sharing.e2e.ts` (pending, accept, notebook and MCP; decline and share again without email), `tests/e2e/note-layout.e2e.ts` (image link, phone and desktop layout with screenshots), and updates to `accessibility.e2e.ts`, `phone.e2e.ts` and `sign-in-provider.e2e.ts`.

## [2026-11-26] feature | Reading type, list markers, task lists, footers per area and wide diagrams

Fifth milestone, letter (a), the PM's visual review. The typography plugin's `prose` came after `prose-note` in the stylesheet, so notes were 16 px with grey bullets: `prose-note` is now `.prose-note.prose`. Notes read at 19 px (line height 1.7) on a phone and 20 px (1.75) from 640 px, in the same 715 px column; the editor is 19 px monospace and the template preview 18 px. Bullets are coral at 1.15 times the text (4.6:1 on paper), ordered-list numbers coral-deep and semibold. Task items show only their checkbox, in the bullet's place, and the renderer labels it with the item's words (axe found the unlabelled checkbox, never tested before). The public site (route ids in `public-routes.ts`) keeps the full footer; the app gets a short one with the brand, the open-source line and the legal links. Mermaid diagrams keep their natural size and their box scrolls sideways when wider than the column, with a line that says so; a full-screen view was considered and not built. "Self-hosted" stays in English in pt-PT, recorded in the glossary (the copy was already consistent). Added `@types/hast` for the renderer's new step.

Decision: [0052](decisions/0052-reading-type-footers-and-wide-diagrams.md). Pages: [design system](features/design-system.md), [visuals](features/visuals.md), [public site](features/public-site.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md). Tests: `src/lib/markdown/render.spec.ts` (task labels), `src/lib/components/site/public-routes.spec.ts`, `tests/e2e/reading.e2e.ts` (type, markers, tasks, diagrams, footers, axe, screenshots at 1440 and 390 px).

## [2026-11-26] setup | Demo account script

Fifth milestone, letter (d). `scripts/seed-demo.ts` creates a demonstration account and fills its notebook in Portuguese through the real app only: magic-link sign-in read from MailPit, an API token named "Seed script" created and revoked in the settings forms, and the notes written with `write_note` and `edit_note` (content in `scripts/demo-notes.ts`). It refuses to overwrite existing notes without `--force` and prints no secret. Added `devalue` as a development dependency, to read the answers of the settings form actions. Checked on the development server in a browser: the notes, the Mermaid diagram and a history with several versions.

Page: [development](operations/development.md).

## [2026-11-26] setup | Development plans from a file outside the repository

The development server now reads the plans decided by the PM from a file outside the repository; CI and the end-to-end tests keep `config/plans.e2e.json`. Locally only the end-to-end tests of the changed area run, against the dev server, never with a second app instance ([development](operations/development.md)).

## [2026-11-26] setup | HTTPS dev server for the owner's review from another machine

Fifth milestone, letter (c). The owner reviews from his browser on another machine, at an HTTPS address of the development server on a private network. `@better-auth/mcp` refuses a non-loopback `http://` resource, so the dev server serves HTTPS with a self-signed certificate kept outside the repository; the PM accepted the browser warning and that passkeys and outside MCP clients do not work through it. A plugin in `vite.config.ts` turns this on only for `vite dev` with `DEV_HTTPS_CERT`, `DEV_HTTPS_KEY` and an https `ORIGIN` (all interfaces, the host of `ORIGIN` allowed); tests, builds, preview and CI are unchanged. Local Playwright runs now take `ORIGIN` from `.env` as the base URL, ignore the certificate error in the browser and give Node clients the certificate through `NODE_EXTRA_CA_CERTS`. The security headers test expects HSTS exactly when the base URL is https. The demo script defaults to `ORIGIN`. Checked at the review address in Chromium: sign-up by a MailPit link that names the new address, a note created and opened, sign-out, the demo account's notes and Mermaid diagram, secure session cookie, CSP, HSTS and the OAuth discovery documents on the new origin. Redacted on 2026-11-28, before the repository became public: this entry's title and text no longer name the review address, the private network used to reach it or the Service applied for it, since they are internal infrastructure.

Pages: [development](operations/development.md), [testing](operations/testing.md).

## [2026-11-26] setup | Owner review page

Added the [owner review](operations/owner-review.md) page, linked from the top of the index: how to try the app on the development server, what is built, the decisions the PM took for the owner to review, and what is missing and why (payments, legal texts, public deploy, the name, directory submissions, the repository, the review certificate).

## [2026-11-26] feature | White background

The owner asked for a much more open look: the page background is white, the cream "who is behind it" band is white, and the soft tints for cards and highlights are lighter; colour stays in shapes, buttons and icons ([design system](features/design-system.md)).

## [2026-11-26] decision | Pricing page with four plans

The owner asked for the team price and trial on `/precos` and a separate Enterprise card. The page now has Free, Personal, Team (self-service, "Try it free" through sign-in to the team tab) and Enterprise ("Talk to us"). The pricing file holds a currency and numeric amounts per plan with an optional VAT flag, formatted per locale; the team checkout reads the same entry, and the team minimum and trial come from `src/lib/teams.ts`. The sign-in page takes `next` for an allowed list of pages. Checked with axe and screenshots at 1440 and 390 px in both languages.

Pages: [decision 0053](decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md), [public site](features/public-site.md), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md).

## [2026-11-26] decision | Product name Caderno

The owner decided the product name: Caderno, with the domain caderno.io. The default of `PUBLIC_APP_NAME`, the example and test environments, the CI environment, two test assertions, the README and the wiki prose now say Caderno, and the rule in AGENTS.md that called the name provisional is rewritten. The brand still comes from configuration. Infrastructure identifiers named `cais` (database role and names, the development Service) stay.

Pages: [decision 0054](decisions/0054-product-name-caderno.md), [decision 0011](decisions/0011-brand-from-configuration.md), [product overview](product/overview.md), [owner review](operations/owner-review.md), [directory listing](operations/directory-listing.md), [index](index.md).

## [2026-11-26] feature | Gemini, Antigravity and Gemini Enterprise

The owner approved the design for Google's assistants after a survey against the development server. Server fixes: a token request without `resource` gets the MCP resource (before, its token had no audience and `/mcp` refused it); the authorization server metadata and OpenID configuration are also served at the bare origin root; every read tool declares `destructiveHint: false`; `/mcp/` keeps its 308 and guides give the address without the slash. Manual OAuth clients per person in Settings, Assistants and tokens: create with presets for the Gemini Enterprise and Antigravity redirects and HTTP Basic or POST, values shown once, rotate, delete (revokes the connections made through the client). Better Auth's client routes are closed over HTTP and reached through `auth.api` under `clientPrivileges`; dynamic registration drops the session cookie, so it stays anonymous. Guides for Gemini (with the US, 18+, personal account, English notice), Antigravity (with Gemini CLI inside) and Gemini Enterprise for administrators, in both languages; Gemini and Antigravity join the homepage chips, the footer and the onboarding step. Google's form has no `resource` field, only "Authorization URL Parameters", so that guide puts `&resource=…` there. A Google Connected Console listing is recorded as an owner decision outside v1.

Pages: [decision 0055](decisions/0055-a-missing-resource-means-the-mcp-endpoint.md), [decision 0056](decisions/0056-manual-oauth-clients-per-person.md), [decision 0057](decisions/0057-discovery-at-the-root-and-one-mcp-address.md), [connections and OAuth](features/connections-and-oauth.md), [MCP connector](features/mcp-connector.md), [onboarding](features/onboarding.md), [public site](features/public-site.md), [plans and limits](features/plans-and-limits.md), [directory listing](operations/directory-listing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-26] fix | Manual OAuth clients: review fixes

A review of the manual clients found several defects. The client panel now renders from the server's answer (the action result for rotate and delete, the form message for create), so a plain form post without JavaScript still shows the secret. Deleting a client revokes its connections again after the delete, closing the window in which a code exchanged in between left an active connection. Only clients with a secret are listed (public clients registered by an assistant before manual clients existed are not); a Better Auth 400 on create is a redirect problem only when it says so, and any other refusal on create, rotate or delete shows a generic notice instead of a wrong message or a 500 page. The registration hook's cookie removal moved into `anonymousRegistration`, with unit tests including one that a client registered with a session cookie has no owner. The redirect-address messages now list custom schemes and `[::1]`, the card buttons carry the client's name, and each new result is announced to screen readers.

Pages: [connections and OAuth](features/connections-and-oauth.md), [architecture overview](architecture/overview.md).

## [2026-11-26] fix | Cancel on a confirmation stops the action

Pressing Cancel on the browser's confirmation still ran the action on every form with `use:enhance` that asked in an `onsubmit` handler: `enhance` sends the form itself with `fetch` and never reads `defaultPrevented`, so the handler's `preventDefault()` stopped nothing. The recycle bin delete, connection and token revoke, stop sharing, decline and leave a shared folder, and leave the team, revoke a member's connections and remove a member now ask inside the `enhance` callback (`confirmFirst`), which calls `cancel()`. The manual client's new secret and delete already asked there. New end-to-end test `confirm.e2e.ts`.

Pages: [design system](features/design-system.md), [testing](operations/testing.md).

## [2026-11-26] decision | No client credentials grant

The product owner decided to remove the `client_credentials` grant: its tokens have no connection and `/mcp` refused them. The `mcp` plugin now sets `grantTypes` to the authorization code and refresh token grants, so discovery lists only those, the token endpoint answers `unsupported_grant_type` to the rest, and registration keeps only the grants the server issues. Unit tests in `grants.spec.ts`.

Pages: [decision 0058](decisions/0058-no-client-credentials-grant.md), [connections and OAuth](features/connections-and-oauth.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-26] decision | ui-sdk components, starting with the dialogs

The owner chose ui-sdk (`@ui-sdk/svelte` and `@ui-sdk/core`, Apache-2.0) as the component library: used directly in each page with no wrappers, simple choices on its Select, and no `web.css`, the look living in a theme file of our own. Both packages are pinned to `0.1.0-beta.17`. `src/routes/theme.css` now holds the tokens, with provisional direction A values, the base layer and the part styles; `layout.css` declares the layers `ui-sdk, theme, base, components, utilities` first. Every dialog moved: new note and new folder, rename note and rename folder are ui-sdk Dialogs; deleting a note or a folder and every former `confirm()` (recycle bin, shared folders, sharing, team, connections, manual clients) are Alert Dialogs, through `createConfirm()` and `askFirst`. That also fixes a defect: with `use:enhance`, Cancel in the browser's `confirm()` did not stop the post. `Dialog.svelte` is gone, `/design` shows both dialogs, `THIRD_PARTY_NOTICES.txt` keeps the Apache-2.0 text, and the end-to-end tests answer the alert dialogs instead of the browser's.

Pages: [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0016](decisions/0016-own-design-system-tailwind-v4.md), [design system](features/design-system.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-26] setup | Main merged into the ui-sdk branch

Main brought `confirmFirst` (the browser's `confirm()` inside the `enhance` callback) and the removal of the client credentials grant, whose decision took the number 0058. On this branch the Alert Dialogs already replace every browser `confirm()`, so `confirmFirst` was dropped and `src/lib/confirm-submit.ts` deleted; `tests/e2e/confirm.e2e.ts` keeps its checks (Cancel sends no request and keeps the item, the agreeing answer runs the action) and now answers the alert dialog. The ui-sdk decision became 0059, and every link to it was updated.

Pages: [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0016](decisions/0016-own-design-system-tailwind-v4.md), [design system](features/design-system.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-26] decision | Marinho e Celeste, form C, and the Passagem logo

The owner chose the definitive look and the logo. The theme file now holds the new tokens (white, ink in three steps, navy, sky, selection, a neutral wash, two line colours and a red for errors and destructive actions), 1 px outlines, 8, 10, 6 and 4 px corners and one soft shadow for cards and popups; every page uses them, and the old palette, the thick ink outlines, the hard shadows, the pills and the decorative shapes of direction A are gone. Buttons and controls use 14 px text, with a small size, and keep 44 px targets on a phone. The contrast of every pair in use was computed and is listed in the decision. The Passagem logo (a handwritten navy line that goes on as sky steps) is in the header, the footers, the favicon (a simplified mark for 16 and 32 px, waiting for the PM's approval), new app icons and a web app manifest, the MCP server icons and the emails, as a PNG served by the app. Decisions 0011, 0038, 0052 and 0059 are partly superseded and say so.

Pages: [decision 0060](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md), [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0052](decisions/0052-reading-type-footers-and-wide-diagrams.md), [decision 0038](decisions/0038-accessibility-and-plain-language-baseline.md), [decision 0011](decisions/0011-brand-from-configuration.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [directory listing](operations/directory-listing.md), [index](index.md).

## [2026-11-26] setup | CI on the ui-sdk branch

The CI workflow runs on every push to `ui-sdk` as well as `main`; publishing the image stays limited to pushes to `main`.

Pages: [testing](operations/testing.md).

## [2026-11-26] feature | Owner review of the ui-sdk branch: contrast, sidebar, note actions, folder choice, onboarding and confirmations

The owner's review of the new look. Fields, selects, text areas, the file and copy fields and the note editor now have `ink-muted` outlines (3:1 and more, WCAG 1.4.11), like checkboxes and radios; cards and separators keep the line colour, and decision 0060's contrast table says so. The search left the header for the top of the folders card, as in Obsidian, and on a phone the top of the notes panel; "Shared with me" and the recycle bin close the tree inside the card, drawn like folders; "New note" and "New folder" never wrap. The note's actions are one row of icon buttons at every width, Edit first and primary, each named from the first HTML and by a ui-sdk Tooltip (a long press on a touch screen), and the "More" disclosure is gone. The folder choice of API tokens and the consent page starts with a search and, without one, shows the five folders whose notes changed last and the chosen ones; without JavaScript, the full list. The three starting steps no longer show to someone who already has notes. Every confirmation has a short title and a description that names the item.

Pages: [design system](features/design-system.md), [decision 0060](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md), [notes and folders](features/notes-and-folders.md), [connections and OAuth](features/connections-and-oauth.md), [API tokens](features/api-tokens.md), [onboarding](features/onboarding.md).

## [2026-11-26] feature | A longer homepage

The homepage grows to the twelve sections the owner approved: the hero with an HTML demo in place of the video placeholder, the assistants with their guides, the shared notebook, six examples, three steps, what the assistant does, control and privacy, sharing and teams, open source with a quiet link to self-hosting, plans in short, questions and a final call to action. The plans section names the plans of the configuration and shows no amounts. The questions open without JavaScript.

Pages: [public site](features/public-site.md).

## [2026-11-26] decision | Celeste, Marinho e Sol, form C, the crop of the loop and the teams page

The owner swapped the roles of the two blues and added a yellow accent. Sky is the primary colour (primary buttons and the note's Edit button with ink text, checked checkboxes and radios, fill highlights, patches), navy the colour of links, emphasis, check marks, icons, checked outlines, the focus ring and the highlighted card, and sun the accent of tags and chips and of the navy card's check marks and button. Sky is never text, a lone icon or the only outline of a control. The contrast table was recomputed. The small logo is now the crop of the symbol's loop, in the favicon, the app icon and the manifest icons; the upright-loop mark is gone. The teams page describes the team plan as built and offers its trial, like the pricing page.

Pages: [decision 0061](decisions/0061-celeste-marinho-e-sol-form-c.md), [decision 0060](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md), [design system](features/design-system.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [directory listing](operations/directory-listing.md), [index](index.md).

## [2026-11-26] feature | Buttons are the ui-sdk Button

Every page uses the ui-sdk Button directly, and our `Button.svelte` is gone. Links drawn as buttons are the same Button rendering an `<a>`, so they stay links before hydration. The navy and sun variants moved into the theme's part styles, and a Button whose action returns a Promise announces its pending state in the page's language.

Pages: [design system](features/design-system.md).

## [2026-11-26] feature | Fields are the ui-sdk Field

Every field uses the ui-sdk Field, label, description and error parts with the ui-sdk Input or Textarea, and groups of radios and checkboxes the ui-sdk Field Set and legend; our `Input.svelte` and `Textarea.svelte` are gone. Native selects, number fields and the file field stay native inside `FieldControl`, so their forms keep working before hydration. The look of the field parts moved into the theme.

Pages: [design system](features/design-system.md).

## [2026-11-26] feature | Folder choices are the ui-sdk Select

The folder choice of the new note, new folder and rename dialogs is the ui-sdk Select, with its items from `folderItems()`, and the theme draws its trigger, list and rows. Our `Select.svelte`, `Field.svelte` and `FolderOptions.svelte` are gone. The selects of forms that work without JavaScript stay native. End-to-end tests pick a folder through the list (`choose()` in the test helpers).

Pages: [design system](features/design-system.md).

## [2026-11-26] feature | Native checkboxes and choice cards read the theme's ring

Checkboxes and choice cards stay ours and native, since every one sits in a form that works without JavaScript and the ui-sdk Checkbox and Radio toggle only after hydration. Their focus ring is now the theme's `--focus-ring`, drawn again by the theme over the forms plugin's ring, so it turns white inside the navy card like every other ring.

Pages: [design system](features/design-system.md).

## [2026-11-26] feature | The rest of the base components, and /design

What ui-sdk 0.1.0-beta.17 has no part for (card, badge, alert, empty state, spinner) stays ours, on the tokens, with the logo, the live region and the copy field; the note editor's frame rings with `--focus-ring`. Links drawn as buttons drop the `type="button"` the Button's props carry. `/design` shows every ui-sdk part (tooltips and the search field included), says which parts are ui-sdk, native or ours, and passes axe with the Select open (`tests/e2e/design.e2e.ts`). Decision 0059 records the result of the migration, where it differs from the first decision, and the size of the new entries.

Pages: [design system](features/design-system.md), [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-11-27] fix | A folder ticked before hydration stays, and forced checks land

A folder box ticked before the scripts finish loading was unticked by hydration, and an older folder then left the list. The shared checkbox binds its state with `bind:checked`, which keeps what the page shows, and waits for the radios' own hydration before it writes the form. Separately, a forced check in CI clicked beside its folder box because the page was still scrolling smoothly after a `fill`; the end-to-end browser now asks for reduced motion. Both are proved by `tests/e2e/folder-choice.e2e.ts`.

Pages: [connections and OAuth](features/connections-and-oauth.md), [testing](operations/testing.md).

## [2026-11-27] fix | The arrow of a sub-folder turns when it opens

In the notes tree, a sub-folder's arrow did not turn when the sub-folder opened: every level used the same named group variant, so an arrow followed the nearest open ancestor and was already turned under an open parent. The arrow now turns from a selector on its own folder's summary (`details[open] > summary > svg`). The open or closed state reaches screen readers natively from the summary, the same way at every level, before hydration too. `tests/e2e/note-tree.e2e.ts` opens three levels and checks each arrow and Chrome's accessibility tree.

Pages: [notes and folders](features/notes-and-folders.md), [testing](operations/testing.md).

## [2026-11-27] decision | One typeface inside a note

From the PM's requirements, with the product owner away. The headings inside a note leave Fraunces for DM Sans, told apart by size and weight only, and the note's title on the note page is DM Sans too. Fraunces stays on the site and on the titles of the other pages of the app; the legal and docs pages, rendered like notes, keep it through `NoteHtml kind="page"` (`prose-page`). `reading.e2e.ts` checks the families, weights and sizes, and Fraunces on a settings title and a legal page.

Assumptions recorded for the owner:

- The note's title in DM Sans is the PM's assumption, still to be confirmed. It is one token, `--font-note-title` in `theme.css`; `var(--font-display)` brings Fraunces back.
- The legal and docs pages count as the site, so their headings stay Fraunces (the most conservative reading of "Fraunces stays on the site").
- Heading weights are 700 for `h1` and `h2` and 600 for the rest, at the plugin's sizes; the colour stays ink.

Pages: [decision 0062](decisions/0062-note-type-one-typeface-and-15-px.md), [decision 0060](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md), [decision 0061](decisions/0061-celeste-marinho-e-sol-form-c.md), [design system](features/design-system.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-27] decision | The notebook view: one view, a collapsible sidebar, 15 px notes, actions under the title

From the PM's requirements, with the product owner away. A note, the notebook's start page, a folder, search, the recycle bin and "Shared with me" moved into the route group `src/routes/(notebook)/`, whose layout holds the sidebar; the addresses did not change, so no redirect was needed, and every page works without scripts. From 1024 px the sidebar collapses to its button and opens again, by the button or Ctrl+\ (⌘\ on Apple platforms, ui-sdk's `useShortcut` and `TooltipShortcut`), with the focus on the button; the choice lives in the `notes-sidebar` cookie, read by the server so nothing jumps, and in localStorage, and without scripts the button posts to `/notes-sidebar`. Notes are 15 px with a line height of 1.6 at every width, headings scaled in `em`. The note's actions always sit on their own line under the title. Decision 0062 now covers the size, 0063 the view; 0052 is partly superseded. The privacy text names the new cookie. `notebook-view.e2e.ts` is new; `reading.e2e.ts`, `note-layout.e2e.ts` (action icons are 18 px, now larger than the text), `phone.e2e.ts`, `notes-manage.e2e.ts` and `sharing.e2e.ts` (the folder's own list, since the tree beside it has the same links) follow.

Assumptions recorded for the owner (each the most conservative option):

- The addresses stay as they were (`/search`, `/trash`, `/shared`, `/folder/<path>`): a route group gives one view without new URLs, so nothing redirects. URLs under `/notes/` were ruled out because `/notes/[...path]` would shadow notes named "search" or "trash".
- A note's history (`/history/<path>`, and the team's) keeps its own layout: it was not in the list.
- 15 px applies to notes only (the note page, versions, shared and team notes, skill previews); the legal and docs pages keep 19 and 20 px.
- The editor keeps 19 px monospace and the template preview 18 px; the reading column keeps 715 px, so a collapsed sidebar widens the lists of the view, not the note.
- The note's action icons stay 18 px; the test that wanted them smaller than the text now checks the interface size.
- The sidebar is open by default; the cookie wins over localStorage when they differ, and localStorage brings the choice back when the cookie is gone.
- The shortcut is Ctrl+\ / ⌘\. A password manager that takes it (1Password does by default) wins, and the button still works.
- The privacy text now names the sidebar cookie (and its copy in the browser's storage), to stay true; the wording is ours, for the owner to review.

Pages: [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [decision 0062](decisions/0062-note-type-one-typeface-and-15-px.md), [decision 0052](decisions/0052-reading-type-footers-and-wide-diagrams.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-27] fix | The lost-click fix for folder checkboxes is pending for main

The fix for a folder box ticked before hydration (commit `e77aa78` on the `ui-sdk` branch: `Checkbox.svelte` binds its state with `bind:checked` and writes the shared list after the radios' own hydration, and the end-to-end browser asks for reduced motion) exists only on `ui-sdk`. `main` still sets the box's `checked` from the list in its own `Checkbox.svelte`, so the same lost click can happen there on the folder choice of API tokens and the consent page. It is not ported: the owner decides whether it goes to `main` on its own or arrives with the merge of `ui-sdk`. The commit touches `Checkbox.svelte`, `playwright.config.ts` and `tests/e2e/folder-choice.e2e.ts`; `main`'s checkbox has the older look, so a port needs the change adapted, not cherry-picked as is.

Pages: [connections and OAuth](features/connections-and-oauth.md), [testing](operations/testing.md).

## [2026-11-27] feature | Home and favourites

Confirmed by the product owner, built with the owner away. "Home" ("Início", a house icon) is the first item of the sidebar's folders card and opens `/notes`, which now has Favourites, then Recent ("Recentes", renamed from "Recently changed" / "Mudadas há pouco"). A star marks a note as a favourite: in the note's action row right after Edit, and on every card of Home; a form post with `use:enhance`, a toggle with `aria-pressed`, a tooltip and a 44 px target on a phone. Favourites are a new table, `favourite` (migration `0014_favourites`), by note id; every read goes through the workspace so only notes the person can read now appear, and ending a share or leaving a team deletes the person's favourites there. Decision 0064 records the model and the rules. The privacy text lists favourites with the notes. `favourites.spec.ts` and `favourites.e2e.ts` are new.

Assumptions recorded for the owner (each the most conservative option):

- The start page keeps its title, "Your notes" / "As tuas notas"; only the sidebar item is "Home". The heading tests and the header's Notes section stay as they were.
- The Favourites section is always shown, also on an empty notebook, with its sentence on how to mark one.
- Favourites are ordered by the note's name, then its path, so the list does not move when a note changes.
- The star is in a note's action row right after Edit (first when the person cannot edit), for anyone who can read the note, read-only shares and team spaces included. On a Home card its name carries the note's name ("Favourite: Obras"), since a page holds several stars; on the note page it is "Favourite".
- A note one cannot read answers as if it did not exist, for marking, unmarking and reading.
- Ending access (revoking or removing a share, leaving or being removed from a team) deletes the person's favourites in that folder, so a later share starts with none. A folder made private only hides them, and an admin's "Revoke all connections" leaves them alone.
- A note the owner moves out of a shared folder stays favourited but hidden for the recipient, and shows again if it comes back.
- Favourites are not in the markdown export of the notebook or the team space, and an import creates none.
- There is no account deletion flow in the app; deleting an account's row cascades to its favourites and to every favourite of its notes, which the unit test proves.
- On a phone the eight action buttons sit edge to edge (the gap starts at 640 px), so they fit one row at 390 px.
- The privacy text now names favourites; the wording is ours, for the owner to review.

Pages: [home and favourites](features/home-and-favourites.md), [decision 0064](decisions/0064-favourites-per-person-follow-the-note.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [versions and activity](features/versions-and-activity.md), [export and import](features/export-import.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-27] feature | The hero's mini demo and the dark band

The owner's homepage brief, built with the owner away. The hero has two columns from 1024 px: the approved title, lead and buttons on the left, and a compact demo on the right (the two messages, then the note the assistant saved). On a phone the demo comes after the buttons. At 1440 × 900 the hero ends at 805 px, header included. The open-source section is now the homepage's only dark band: ink, white text, "Sempre." in sun, a sky button with ink text, a white underlined link and a white focus ring. Decision 0065 records both. The new contrast pairs (white on ink 16.87:1, sun on ink 11.04:1, the sky button against ink 9.80:1 and 8.30:1 on hover, the white ring 16.87:1, and navy on ink 1.65:1 as the reason navy stays off the band) are in the table of decision 0061. `site.e2e.ts` checks the hero by bounding boxes at 1440 and 390 px and the band's computed colours.

Assumptions recorded for the owner (each the most conservative option):

- The mini demo replaces the larger demo below the title, and no fuller copy stays further down: the six examples are the fuller demonstration.
- The hero carries no "Funciona com…" assistant chips, which were not in it before: the assistants section right after the hero lists them with their guides, and chips would make the hero taller than one screen.
- The mini demo is real text, read by a screen reader in order inside a group named by the existing "Exemplo: uma conversa com o assistente e a nota que fica no caderno"; its two card headings became small labels, so the page's heading outline stays the title and the sections.
- The band's button stays "Ver o código-fonte", as the primary sky button; the link to `/self-hosted` stays a quiet link, in white.
- The band's body text is white like its title; no new softer token on ink.
- The band has no logo; one added later uses the on-ink variant.
- The plans section after the band loses its top line, which sat between ink and white.
- The section title is now two messages (`home_own_title` and `home_own_title_accent`) so "Sempre." can be coloured; the heading still reads as one sentence.

Pages: [decision 0065](decisions/0065-hero-mini-demo-and-the-dark-band.md), [decision 0061](decisions/0061-celeste-marinho-e-sol-form-c.md), [public site](features/public-site.md), [design system](features/design-system.md), [index](index.md).

## [2026-11-27] feature | The last plain buttons move to ui-sdk, and /design shows where every part comes from

The rest of the ui-sdk migration queue.

- The language switch is a form of two ui-sdk Buttons that posts to the new `/locale` route, which sets the language cookie and goes back to a path of this origin. It did not work without JavaScript before; now it does, with and without scripts. `handleSetup` lets `/locale` through, since the setup wizard shows the switch.
- The folder private and protected toggles, the phone menu button and the phone menu's sign-out are ui-sdk Buttons. The toggles stay submit buttons with `aria-pressed` in forms that post: the ui-sdk Toggle is `type="button"` and acts only once hydrated.
- A sweep of `src/routes` and `src/lib/components` found no other interactive control outside the native list, which decision 0059 now writes down: the inputs of forms that work without JavaScript, `details` and `summary`, the submit buttons a Tooltip trigger renders, and the contact form's trap field.
- The hero's demo note and the six examples take their note titles from `--font-note-title`, and the demo's place names from `--font-note`, so they look like a real note (DM Sans).
- `/design` opens with a table of every part, its source (ui-sdk, native or ours) and its use, and now also shows toggles, the language switch, a disclosure and the native number and file fields.

Pages: [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [design system](features/design-system.md), [i18n](features/i18n.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-27] feature | A collapsed sidebar gives the note more width

The PM asked for a collapsible sidebar "that gives more width to reading", but collapsing kept the note's 715 px column on the left with an empty area on the right, and a diagram that fitted the window still showed "this diagram is wider than the page". Built with the product owner away, so the numbers are assumptions the owner can change.

- With the sidebar collapsed (from 1024 px) the note's text column and its header are 50 rem (800 px, about 100 letters a line at 15 px; the open column of 715 px is about 90, so this is a little above the 80 to 90 asked for, in exchange for the wider column the PM wanted). Code blocks, tables and diagrams are as wide as their content needs, up to the whole content area. The layout sets `--note-measure` from `data-sidebar`, so the first HTML is right without scripts. Open, phones and widths under 1024 px are unchanged.
- The "does not fit" line under a diagram was already decided from the box's real overflow, but it only watched the note's own width. It now also watches each block, so it follows the sidebar and the window.
- Found on the way: the reduced-motion rule (a transition of 0.01 ms on every element) made Mermaid read stale label sizes and draw even two boxes 1400 px wide, for everyone who asks for reduced motion and in every end-to-end browser. The rule now skips what is inside an SVG.
- `notebook-view.e2e.ts` checks the widths open, collapsed (also without scripts) and reopened, and the hint coming and going with the window.

Pages: [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [notes and folders](features/notes-and-folders.md), [index](index.md).

## [2026-11-27] decision | The notes sidebar at the scale of the note

A PM decision. Folders, notes, Home, "Shared with me" and the recycle bin were 18 px, larger than the 15 px of a note's text, so the sidebar outweighed the note.

- The list is at the note's scale: 15 px, from a new `--text-note` token (with its 1.6 line height) that `prose-note` now reads too, so the two cannot drift apart.
- Icons go from 20 to 16 px, chevrons and the lock from 16 to 14 px, and the folder-page link's icon from 20 to 16 px.
- Rows stay 44 px below 1024 px, where the list is the phone's panel, and are 36 px in the sidebar from 1024 px, the folder-page link with them.
- `note-tree.e2e.ts` compares the computed size of every row with the note's text, and checks the 44 px rows and links on a 390 px phone, with axe.

Pages: [design system](features/design-system.md), [notes and folders](features/notes-and-folders.md).

## [2026-11-27] decision | The favourite star keeps one frame in both states

A PM decision. On Home the checked star sat in the theme's pressed frame (a navy outline on `selection`) and the unchecked one had none, so they looked like two different controls.

- The star keeps the ghost frame of an icon button in both states; a filled navy star means on, the star's outline means off. The same on the cards of Home and in the note's action row, where it now looks like the other icon actions.
- The theme's pressed frame skips buttons marked `data-toggle="icon"`. The protect toggle, whose icon does not change, keeps it.
- `aria-pressed`, the accessible names, the no-JS form posts, the 44 px targets on a phone and the focus ring are unchanged.
- `favourites.e2e.ts` compares the star's box, outline, fill and radius before and after pressing it, on Home and on a note, checks it matches the print action, and checks the focus ring on the pressed star.

Pages: [home and favourites](features/home-and-favourites.md), [design system](features/design-system.md).

## [2026-11-27] decision | Compact notes on Home

A PM decision. The cards of Favourites and Recent were tall (24 px padding, a 40 px icon tile, a 24 px Fraunces title and two lines of details), so eight notes took more than four screens of a phone. The PM left the design to engineering and allowed a list on phones.

- On a phone the notes of each section are one list in a single card, rows split by a line, with no icon; from 640 px they are compact cards, two per row, with a 20 px icon. Both sections share the same markup.
- Padding 12 / 16 px on a phone and 16 px from 640 px. The title is `font-note-title`, 16 px (18 from 640 px), two lines at most, a long word broken anywhere. The folder and the date share one 14 px line, the folder cut with an ellipsis so the date always shows. The star is centred at the right of the row.
- A row is about 68 px on a 390 px phone, so eight notes take about 600 px, less than one screen; both sections with eight notes each fit in under two.
- The row was drawn only on Home; search results, a folder's page and the recycle bin have their own markup and are unchanged.
- `favourites.e2e.ts` has a new test with eight notes, all favourites, at 390 px: each list fits a screen, both sections fit two, and at 390 and 1440 px a long title wraps to two lines at most, a long folder path is cut, nothing overflows the row or the page, and axe finds nothing.

Pages: [home and favourites](features/home-and-favourites.md), [design system](features/design-system.md).

## [2026-11-27] decision | A short date on the rows of Home

A PM decision. The full "Atualizada a 27/11/2026, 03:18" took so much of the row's second line that the folder was cut on a 390 px phone even for a short name.

- On Home only, the date of a note is short: day, month and time in the current year ("27/11, 03:18" in pt-PT, "Nov 27, 3:18 AM" in English), day, month and year without the time in any other ("27/11/2025"). The word "Updated" is not shown. Other pages keep their dates.
- The full text ("Updated 27/11/2026, 03:18") stays in a `time` element with a `datetime`, a `title` for hover and a visually hidden copy; the short text is `aria-hidden`, so a screen reader reads the full text once.
- The format is `formatShortDateTime` in `src/lib/format.ts`, from `Intl.DateTimeFormat` with the app's locale; in pt-PT the month is numeric, in English it is named. The folder is cut only when its name is very long, and the date is never cut.
- `format.spec.ts` covers the same year, another year, both languages and the time zone; `favourites.e2e.ts` has a new test at 390 px for a normal and a very long folder name, the short date, the title and the accessible name.

Pages: [home and favourites](features/home-and-favourites.md).

## [2026-11-27] decision | A note takes the whole column

A PM decision. The product owner measured, at 1418 px, an 880 px article whose Properties block was 837 px and whose paragraphs stopped at 715 px, and with the sidebar collapsed a 1128 px article with the text at 800 px and about 330 px empty on the right. Collapsing was meant to give the text room.

- From 1024 px every block of a note (paragraphs, lists, headings, quotes, tables, code blocks, diagrams, the header and the Properties block) is as wide as the note column, open or collapsed, so all end at the same right edge. Measured at 1418 by 900 px: article, paragraph and Properties all 880 px open and all 1128 px collapsed, 248 px more, the width the sidebar frees.
- The per-paragraph measures (715 px open, 800 px collapsed, `--note-measure`) are gone from the notebook; [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md) records the replacement.
- The page's 1280 px content limit stays, so at 2560 px the note is still 1128 px collapsed (about 140 letters a line). This is the PM's assumption, pending the owner.
- The title, the action row, the tags and the "Updated" line are unchanged. Phones and widths under 1024 px keep the 715 px cap. The first HTML is right without scripts (`data-sidebar`), and the "does not fit" line under a diagram still follows its real overflow.
- `notebook-view.e2e.ts` checks the same left and right edges for the header, Properties, paragraph, list, quote, table, code and diagram at 1418 px, open, collapsed and without scripts, the width gained, the 1280 px limit at 2560 px and the phone cap; `reading.e2e.ts` expects the full column at 1440 px.

Pages: [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [testing](operations/testing.md).

## [2026-11-27] fix | Tables fill the note column

A PM requirement. After the previous change, paragraphs, lists, code, diagrams and Properties took the note column, but a table kept its content's width, so the rows of the "Critérios" table in the demo note "Comparação de localizações" ended mid-column.

- The cause: the table itself was the scroll box (`display: block` with `overflow-x: auto`), and the rows inside a block table only take their content's width. The renderer now puts every table in a `div.table-scroll` after the sanitiser (`src/lib/markdown/render.ts`); the div scrolls, and the table stays a table at 100% of the column. The div takes the table's margins (`layout.css`).
- A table wider than the column scrolls inside that box, which takes keyboard focus while it overflows, as before.
- **Assumption:** a wide table also gets the "does not fit" line diagrams have, "Esta tabela não cabe na página: desliza para o lado para a veres toda." ("This table is wider than the page: scroll sideways to see all of it."), linked with `aria-describedby` and following the real overflow (`NoteHtml.svelte`). Before, only diagrams had a line; the brief's test asked for one, and it is the same pattern. Code blocks still have none.
- **Assumption:** on a phone and under 1024 px a narrow table fills the 715 px text column as well; nothing else about phones changes.
- The same wrapper is in every place that renders a note (history, skills, the legal pages, issue emails); in an email it is a plain div.
- `render.spec.ts` checks the wrapper and that markdown cannot set its class; `notebook-view.e2e.ts` adds a wide table to its note and checks, at 1418 px open and collapsed, that the narrow table's box, the table and its rows have the paragraph's edges, that the wide one scrolls in its box with the line, keyboard focus and arrow keys, and on a phone that the narrow table fills the text.

Pages: [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [testing](operations/testing.md).

## [2026-11-27] decision | One page width for every signed-in page

A PM requirement. The settings were 896 px wide (`max-w-4xl`) while the notebook view, a note's history and the header were 1280 px (`max-w-7xl`), so the page narrowed on the way to the settings.

- The settings layout moves to `max-w-7xl`, so every tab has the notebook's 1280 px; the notebook view and a note's history already had it. Measured at 1440 px: every settings tab, the notebook's start page, a note, a folder, search, the recycle bin, "Shared with me" and a note's history are 1280 px wide, 80 px from the left. [Decision 0066](decisions/0066-one-page-width-for-signed-in-pages.md) records the rule.
- Cards in the settings take the content column (1216 px at that width). Buttons keep their own width, as before.
- **Assumption (the PM's, sizes chosen here):** fields are capped by what is typed in them, through tokens in `theme.css`: `field-code` 96 px (the country), `field-number` 160 px (seats, the months of a pause, which had `max-w-40`, the same width), `field` 448 px (names, email addresses, titles, VAT numbers, a folder from a list, the import file), `field-long` 672 px (a skill's description, redirect addresses, the instance's address and allowed sign-ups, the invite and redirect links to copy) and `choices` 768 px (rows of two or three choice cards, and two fields side by side in the instance settings).
- **Assumption:** only the app's pages are in scope; the sign-in page, the connect (consent) page, the setup wizard and the unsubscribe page keep their own narrow column, like the public pages, which were out of scope.
- **Open point for the owner:** paragraphs in the settings now run to the page's width, about 150 letters a line at 1440 px; nothing caps them.
- Pages changed: `src/routes/settings/+layout.svelte` and, for the caps, the connections, sharing, skills, sign-in, data, plan and cancel tabs, the team forms (trial, name, checkout, invite, skill), the plan checkout, `ScopeFields.svelte` and `InstanceSettingsForm.svelte`.
- `page-width.e2e.ts` is new: the width of every page at 1440 px, a settings card at the full column, the field caps, and axe on two settings tabs at 390 and 1440 px.

Pages: [decision 0066](decisions/0066-one-page-width-for-signed-in-pages.md), [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [design system](features/design-system.md), [testing](operations/testing.md).

## [2026-11-27] feature | The connection guides in the settings, from the public guides' source

A PM requirement. The settings' "Assistants and tokens" tab gave only the connector link, while the public pages at `/ligar/<client>` taught the path in each assistant; the settings must never be worse than the public page.

- One source for the guides: `connectionGuide` in `src/lib/onboarding/guides.ts` builds each guide from the messages, and `ConnectionGuide.svelte` renders it; `/ligar/[client]` and the settings both use them, so the two cannot say different things. `src/lib/server/onboarding/guides.ts` gives both the MCP address and Gemini Enterprise's OAuth values, which `/ligar/[client]` computed on its own before. The public page looks as it did.
- The settings tab has a new section, "Connect an assistant", after the connected assistants: every guide (`GUIDE_CLIENTS`), as links to `?assistant=<client>#connect-assistant` that work without JavaScript, and below them the chosen guide with the MCP address to copy and in every command. Steps that need a token or a manual client link to the form on the same page. The connections, tokens, manual clients and revoked connections stay as they were.
- The onboarding step "Connect your assistant" held no guide text, only a list of guides with their names; it now takes the clients and names from the same source.
- **Assumption:** nothing is chosen until the person chooses, so the section shows only the choices at first; no assistant is preferred over another.
- **Assumption:** the last choice is not remembered. A cookie or local storage would need a server read of the address or a script-only redirect; the address itself keeps the choice and can be bookmarked.
- **Assumption:** the choice uses links with `aria-current="true"`, the selection colour and a check mark, rather than a Select or radio buttons, because a link needs no script and no submit button. With JavaScript the focus stays on the link and the page does not scroll.
- **Assumption:** "filled in for the person" means the notebook's MCP address in a field and in every command, Gemini Enterprise's OAuth values, and links to create a token or a manual client. A token or a client secret is never put into the guide's commands: they are shown once, where they are created.
- **Assumption:** Gemini Enterprise, for administrators, is a choice in the settings too, as it is a guide on the public site; the onboarding step still leaves it out. The "OAuth clients" section keeps its link to the public Gemini Enterprise guide.
- `settings-guide.e2e.ts` is new.

Pages: [connections and OAuth](features/connections-and-oauth.md), [onboarding](features/onboarding.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-11-27] feature | Private and protected marks change on the folder and the note

A PM requirement. The private and protected toggles of folders lived only in the settings, away from the folder they change. The server rules and permissions are unchanged; only where the actions live moved.

- The folder page has "Private" and "Protected" toggles for one's own folders, among its actions: submit buttons with `aria-pressed` in forms that post to the folder's new `?/flag` action (the same `setFolderFlagsById` as before), with a describing tooltip, also shown by a long press, and 44 px targets on a phone.
- The note's protect toggle was already in its action row; its tooltip now adds "Assistants can read this note but not change it." and describes the button.
- The settings tab "Private and protected" keeps the two explanations and becomes a list: the folders with their own marks and the notes protected one by one, each row a link to the folder or the note. It has no buttons and no form action any more. `listProtectedNotes` in the notes service reads the protected notes.
- **Assumption:** the list shows only what was marked by hand; sub-folders and notes that take a mark from a folder above are not listed, and the page says that the notes of a protected folder are protected too.
- **Assumption:** a mark taken from a folder above shows on the sub-folder's page as a badge ("Private through a folder above"), not as a disabled toggle, so it is read and never looks like a button that does nothing.
- **Assumption:** the explanations are the settings' own sentences, in the toggles' tooltips; the visible names stay "Private" and "Protected".
- No confirmation was asked before and none is asked now.
- `private-protected.e2e.ts` is new; the toggles test in `settings.e2e.ts` moved there, and its main test now marks the folders on their pages.

Pages: [private folders and protected notes](features/private-folders-and-protected-notes.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-11-27] feature | Sharing starts on the folder; the Share tab lists the shares

A PM requirement. A folder was shared from the settings, by picking it in a list. Now sharing always starts on the folder's own page, and the settings' Share tab keeps only the list of what is shared. Server rules, permissions, emails and limits are unchanged; the share action moved with its code from `settings/sharing` to the folder route (`?/share`).

- The folder page has "Share" for one's own folders that are not private. It opens the dialog "Share this folder" (email, access, the texts the settings had); the folder comes from the page, never from a list. Refusals (one's own email, a folder above or below one already shared, already shared, limits) stay in the dialog. After sharing, the page says what happened, with a link to the Share tab.
- The Share tab lists "Folders you share" (each folder a link to its page, with "Stop sharing" and its confirmation, as before) and, new, "Folders shared with you": waiting ones with "Answer", a link to "Shared with me", and accepted ones with "Open" and "Remove" (a new `leave` action on the tab, the same `leaveShare` and confirmation as on "Shared with me").
- **Where each action ended up:** share on the folder page; stop sharing on the Share tab; accept and decline a share, and accept its skills, on "Shared with me" only; remove a received folder on "Shared with me" and on the Share tab.
- **Assumption:** accepting and declining stay on "Shared with me" and are not repeated in the settings: the S1 email and the notebook's notice point there, and a share's skills are accepted there in a step of their own. The Share tab links to it.
- **Assumption:** without scripts "Share" is a link to `/folder/<path>?share`, which shows the same form in the page, so sharing keeps working without JavaScript as it did on the settings page.
- **Assumption:** "Share" is hidden on a private folder and its sub-folders (the server refuses them anyway), and on every folder of a share or of the team space, so nothing suggests sharing again what one received. Notes have no share action: sharing a single note is phase 2.
- **Assumption:** the A8 email's button and the empty "Shared with me" page still lead to the Share tab, whose first line now says to open a folder and choose Share.
- `sharing.e2e.ts` shares from the folder through `shareFolder` (a new helper also used by `favourites`, `accessibility`, `sign-in-provider`), checks both lists of the tab and their actions, and has a new test for the dialog's refusals, the form without scripts and axe on the folder view, the dialog and the tab at 390 and 1440 px. `page-width.e2e.ts` measures the share email field on the folder's form.

Pages: [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-11-27] decision | Browser tests, ESLint and the dev server never overlap

The dev server stopped answering for some minutes because browser tests (Vitest browser mode and Playwright) ran while `vite dev` was running, with a whole-project ESLint run taking about 4 GB at the same time. The owner's rules, now in [testing](operations/testing.md): browser tests never run with `vite dev` or with each other (one worker, one suite, with the dev server stopped and started again right after, or in CI only); no two agents run tests at once; ESLint runs only in the validation phase, in the foreground, one run at a time, never with browser tests, and leaves no process behind; during a piece of work only the touched files are linted, and the whole-project lint runs once before the push (and again in CI); the dev server is up whenever a piece of work ends.

Pages: [testing](operations/testing.md).

## [2026-11-27] feature | The team offer on the plan page, and the Team tab for admins only

A PM requirement, [decision 0067](decisions/0067-team-offer-on-the-plan-page-and-a-team-tab-for-admins.md). The plan card now ends with both ways up ("Move to Personal" and "Move to Team"), and the separate Personal card is gone. "Choose Team" opens the trial and the purchase in a ui-sdk Dialog, and without JavaScript `/settings/plan?team` shows them in the card. The team forms moved into `src/lib/server/teams/forms.ts`, shared by the plan page and the Team tab. A member sees their team in the plan card and leaves it there, and invitations are answered on the plan page. The Team tab is shown only to a team's admins, and `/settings/team` sends everyone else to the plan page. The invitation card and the self-hosted rules are unchanged.

Assumptions, as the product owner was away (the most conservative option each time):

- A member no longer sees the list of the other members, which stays on the admins' Team tab.
- `/settings/team` sends someone with no team and no invitation to `/settings/plan?team`, and everyone else to `/settings/plan`. The links of the pricing and teams pages, sign-in's `next` and the team emails keep that address.
- With JavaScript, `?team` shows the offer on the page; the window opens only from "Choose Team".
- On a self-hosted install where the person may not create a team, the card says who creates teams, with no button and no window.
- An admin who leaves from the Team tab, while another admin stays, goes on to the plan page.
- The admin sees the team in the plan card with "Manage the team" instead of "Leave the team", and without the team skills, which are on the Team tab.

Tests: `tests/e2e/plan-and-team.e2e.ts` is new (the card with both ways up, the window with trial and purchase, the trial started from it, the page without JavaScript, the Team tab only for admins, a member who leaves with Cancel first and the last admin who cannot, axe on the plan page with and without the window and on the Team tab at 390 and 1440 px). `startTeamTrial` in `tests/e2e/helpers/flows.ts` starts trials through the window for `teams`, `lifecycle-emails` and `accessibility`; `site`, `keyboard`, `phone` and `page-width` now visit `/settings/plan?team` where they visited the Team tab of someone without a team.

Pages: [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [sign-in](features/sign-in.md), [architecture overview](architecture/overview.md), [decision 0067](decisions/0067-team-offer-on-the-plan-page-and-a-team-tab-for-admins.md).

## [2026-11-27] decision | A reasonable-use storage cap per account

The owner's decision: no total cap visible in the product, a reasonable-use sentence in the terms, and a high storage cap per account on the hosted service, in configuration outside the repository, off by default and absent on self-hosted installs. Whoever reaches it keeps reading, editing and exporting, and can no longer create or grow. Built as [decision 0068](decisions/0068-a-reasonable-use-storage-cap-per-account.md): an optional `storageBytes` per plan in `PLANS_CONFIG` (a placeholder in `config/plans.example.json`, off in `config/plans.e2e.json`); the total is an indexed sum over a generated `note.size_bytes` (migration `0015`); a write is refused when it adds bytes and the total after it would be above the cap, and a new note also once the total has reached it; the connector answers `storage_full`, the site says the notebook is full and how to free space, and no message names the cap.

Text for the owner to review, added to the terms draft (`/termos`, in "Plans and payments"):

- en: "Every plan is for reasonable use. To prevent abuse, we may limit an account that stores an abnormal volume of content: you can still read, edit and export everything, but you cannot add more until you free space."
- pt-pt: "Todos os planos são para uso razoável. Para evitar abusos, podemos limitar uma conta que guarde um volume anormal de conteúdo: continuas a poder ler, editar e exportar tudo, mas não podes acrescentar mais até libertares espaço."

Assumptions, the most conservative option each time:

- The recycle bin counts, so deleting frees space only after "Delete for good"; restoring from the recycle bin is always allowed, since the note already counts.
- Versions do not count: they cannot be removed, so an account over the cap could never get back under it.
- Starter-vault notes count and are refused at the cap, unlike the note limit.
- A share's notes count for the folder's owner and the team space for its own account, as for the note limit; nothing counts twice.
- A move or folder rename whose link rewrites make a note longer is refused at the cap, as the 256 KB cap already refuses it.
- The cap is per plan, so the team space's plan can have another value than personal notebooks.
- Concurrency matches the note limit: the check runs in the write's transaction without locking the account, so two writes at the same moment can pass together.

Tests: `src/lib/server/plans/storage.spec.ts` (off by default, off with `null`, absent on self-hosted, what counts, refusals over the connector and the site services, imports, starter vaults, versions, shares, what keeps working, the message). No end-to-end test: the dev server and CI share `config/plans.e2e.json`, so a small cap there would reach every other test.

Pages: [plans and limits](features/plans-and-limits.md), [self-hosting](features/self-hosting.md), [MCP connector](features/mcp-connector.md), [export and import](features/export-import.md), [architecture overview](architecture/overview.md), [decision 0068](decisions/0068-a-reasonable-use-storage-cap-per-account.md).

## [2026-11-27] feature | The settings page opens on the guide when there is no connection

With the "Connect an assistant" guide on the page, the big card at the top (no assistant connected, with the connector link and Copy) repeated the guide's link, so it is gone. With no assistant connection the "Connected assistants" block is absent and the page opens on the guide. With one or more, the block shows only the list, and the "N revoked in the last 30 days" line sits directly under it (at the end of the page when there is no connection). The guide always opens with Claude chosen, also without `?assistant=` and without JavaScript. The two messages of the old card were removed.

Tests written, to run in CI: `tests/e2e/settings-guide.e2e.ts` (no block, Claude's steps without a query and without JavaScript) and `tests/e2e/settings.e2e.ts` (the list without the link or Copy, the revoked line under it and at the end of the page).

Pages: [connections and OAuth](features/connections-and-oauth.md).

## [2026-11-27] decision | The page transition "Subir"

The owner chose option 2 of a demo, "Subir", so that changing the main page no longer feels like static HTML. Built as [decision 0069](decisions/0069-page-transition-subir.md) with the View Transitions API and SvelteKit's `onNavigate`: only the content area moves; between the main sections (Home of the site, the notebook view, the settings) the old content fades out in 120 ms and the new one rises 12 px into place in 300 ms on `cubic-bezier(.2,.8,.2,1)`, and the header's marker of the current section slides with the same duration and curve. It starts once the new page's data is in, never on the first load, never with reduced motion, and a browser without the API swaps at once. The header's current item now draws its `selection` box as a separate `aria-hidden` marker, so it can slide.

Assumption (the PM's, for the owner to confirm): inside a section, changing note, folder or place from the sidebar and switching settings tab use the same entrance on the inner area only (the note column, the tab's content), without fading the old one, to avoid a flicker of two pages through each other.

Tests written, to run in CI: `tests/e2e/page-transition.e2e.ts` (with motion, what Notes to Settings, a settings tab and the recycle bin name when the transition starts, the page visible after it and the skip link; without the API; with reduced motion, no transition at all). Unit: `src/lib/components/site/page-transition.spec.ts`.

Pages: [design system](features/design-system.md), [architecture overview](architecture/overview.md), [decision 0069](decisions/0069-page-transition-subir.md).

## [2026-11-27] decision | The logo line under the signed-in header

On every signed-in page the grey separator under the header is gone, and the header ends in the logo line: the Passagem mark drawn across the width of the screen, navy hand with two loops on the left half, sky steps of one width rising to the right on the right half, 24 px tall, a constant 2.5 px stroke, decorative and `aria-hidden`, also on the phone. 12 px under the header's row and 18 px above the page, so the page starts 110 px from the top (125 px before on a wide screen). It sits outside `<main>` and never moves on a page transition. The public site, the homepage included, keeps its header and separator. Built as [decision 0070](decisions/0070-the-logo-line-under-the-signed-in-header.md): `LOGO_LINE` in `brand.ts`, `LogoLine.svelte`, the header in the root layout, and the top padding of the notebook view, the settings and a note's history.

Tests written, to run in CI: `tests/e2e/layout.e2e.ts` (the line at 390 and 1440 px on the notebook and the settings: there, `aria-hidden`, the screen's width, 24 px, 2.5 px non-scaling strokes, the spacing, no bottom border; the homepage unchanged; the phone header now under 100 px tall) and `tests/e2e/page-transition.e2e.ts` (the line is never named in a transition). Unit: `src/lib/brand.spec.ts` (the steps start where the hand ends, share one width and rise).

Pages: [design system](features/design-system.md), [architecture overview](architecture/overview.md), [decision 0070](decisions/0070-the-logo-line-under-the-signed-in-header.md).

## [2026-11-27] decision | The homepage's line and highlighter marks

The owner approved a new visual language for the homepage, with the same content and section order: the line of the Passagem logo (the hand, the person, in navy; the steps, the assistant, in sky) and highlighter marks of sun and sky behind a title's keywords. Built as [decision 0071](decisions/0071-the-homepage-line-and-highlighter-marks.md). Every line is drawn like the header's logo line (two loops, then steps of one width, irregular heights, rising to the right; the owner's reference steps, which alternated between two heights, were redrawn to that rule), at a constant 4 px with round caps, and `aria-hidden`: under the hero's title, in the demo between the answer and the note ("a mesma nota, escrita pelos dois"), in a band edge to edge after the hero with "À mão: o que tu escreves" and "Em degraus: o que o assistente escreve", through the three steps (now "Três passos, numa só linha", numbers in navy rings on sun, white and sky), in the history's 44 px writer squares and at the top of the dark band. The last band has the logo's symbol in ink, and the homepage's footer ends in the name, huge, in the selection colour, cut at the bottom, decorative and drawn by CSS generated content. The marks are Paraglide markup in the messages (`{#sun}…{/sun}`, `{#sky}…{/sky}`), rendered as text by `Highlighted.svelte`; `home_own_title_accent` is gone, and "Sempre." is a sun mark with ink text in place of the sun-coloured text of [decision 0065](decisions/0065-hero-mini-demo-and-the-dark-band.md).

Assistant logos: the owner asked for each assistant's official logo on the assistants' cards, only where the brand allows it. A research pass found that none of the brands (Anthropic, OpenAI, Anysphere, Google for Gemini, Antigravity and Gemini CLI) clearly allows that use, so the cards keep the names in plain text and no logo file entered the repository; the table of sources is in [public site](features/public-site.md).

Assumptions, the most conservative option each time, for the owner to confirm: the footer's name only on the homepage (the footer is shared by the whole public site); the steps without their cards, since the line runs from number to number; the symbol on the last band at the logo's proportions and only from 768 px; no grey line between the hero and the assistants, where the band is; a shorter hero bottom (40 and 48 px instead of 64 and 80) and 8 px between the demo's parts, so the hero still fits 1440 × 900; the hero title's line height 1.1 instead of 1.05 and 44 px on a phone instead of 48, and the last band's title 36, 48 and 60 px instead of 48 and 60, so every mark fits one line at 390 px in both languages (Fraunces widths read from the font file); marks as inline blocks that move whole to the next line, wrapping inside only on a screen narrower than their words; real text for the three captions; marks also on the examples ("duram semanas") and control ("Tu decides") titles, and none on the tools, sharing, plans and questions; tilts from a fixed list of six, chosen per sentence.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (at 390 and 1440 px: the ten lines `aria-hidden` with one 4 px non-scaling round stroke, the bands edge to edge with their captions under each half, the underline under the title, the demo's caption between the answer and the note, the steps' rings and lines from number to number or beside each number, the writers' squares, the symbol, the footer's name decorative, generated and cut, no sideways scroll; every mark on one line in pt-PT and English with its colours, 6 px corners and tilt; the footer's name only on the homepage; the new section title, the plain page title and the dark band's sun mark). Unit: `src/lib/brand.spec.ts` (every homepage line) and `src/lib/components/site/highlight.spec.ts` (segments, tilts, the markup in both message files).

Pages: [public site](features/public-site.md), [design system](features/design-system.md), [i18n](features/i18n.md), [architecture overview](architecture/overview.md), [decision 0065](decisions/0065-hero-mini-demo-and-the-dark-band.md), [decision 0071](decisions/0071-the-homepage-line-and-highlighter-marks.md).

## [2026-11-27] decision | One header on every page

The owner measured, signed in, a homepage header of 77 px with the grey separator and a notebook header of 92 px with the logo line, and content 1198 px wide on the homepage against 1214 px on the notebook. The PM asked for one header component on every page, with only the items changing. Built as [decision 0072](decisions/0072-one-header-on-every-page.md): the header moves from the root layout's markup into `src/lib/components/site/SiteHeader.svelte`, rendered once by the root layout for the site and the app, signed in or not. It is 92 px tall at every width (a 44 px row, 12 px above and below it, then the 24 px logo line), with no grey separator anywhere. Signed out it offers "Preços" and "Entrar", signed in "Notas", "Definições" and "Sair", and the language switch in both; on a phone the first item and the "Menu" button sit in the row and the rest opens from the menu, now in both states. The width difference was the scrollbar (the homepage scrolls, the notebook did not); `scrollbar-gutter: stable` on `html` keeps its room on every page. Decision 0070's scope is widened to every page; the homepage keeps both the header's line and its band after the hero. No second copy of the short footer existed, so the footers stay as they were.

Assumptions, the most conservative option each time, for the owner to confirm: the 18 px under the line only on the app's pages, the public pages, sign-in, connect, setup and unsubscribe keeping their own top padding; Pricing and the language in the phone menu when signed out (with JavaScript, like the signed-in menu); no "Entrar" on the sign-in page and no items during setup, as before; the hero still fitting 1440 × 900 with the header 15 px taller.

Tests written, to run in CI: `tests/e2e/header.e2e.ts` (at 390 and 1440 px, the homepage, pricing and sign-in signed out and the homepage, the notebook and the settings signed in: 92 px within 1 px, one `aria-hidden` logo line the screen's width 68 px from the header's top, no bottom border, the row aligned with the content's maximum width and with the footer, `scrollbar-gutter: stable`; and the signed-out phone menu), `tests/e2e/layout.e2e.ts` (the homepage now has the line and no separator) and `tests/e2e/page-transition.e2e.ts` (from the notebook to the homepage the line stays where it was and is not named).

Pages: [design system](features/design-system.md), [architecture overview](architecture/overview.md), [decision 0070](decisions/0070-the-logo-line-under-the-signed-in-header.md), [decision 0072](decisions/0072-one-header-on-every-page.md).

## [2026-11-27] decision | Three variants of the line

Unifying every homepage line on the header's drawing made each one a copy of it, and the three steps were three separate, flattened pieces. The owner asked for three variants, each in its place, never to be unified again. Built as [decision 0073](decisions/0073-three-variants-of-the-line.md), partly superseding [decision 0071](decisions/0071-the-homepage-line-and-highlighter-marks.md) and [decision 0072](decisions/0072-one-header-on-every-page.md): the **short** line of the hero (`HOME_SHORT_LINES`) is the mock-up's drawing again, under the title (360 × 30) and in the demo (190 × 40), with steps alternating between two heights; the **long** line (the header's `LOGO_LINE` and the dark band's `HOME_LONG_LINE`) stays as it was; the **steps'** line (`HOME_STEPS_LINE`) is one continuous line behind the three circles, now 52 px, from the owner's 1120 × 60 reference: the hand with a big loop from 1 to 2, steps right after 2, passing 3 low at its centre's level, then rising. The three columns have no gap from 768 px and the line is placed from the circles' proportions, so their centres stay on it at every desktop width. On a phone each number has a window on the same line beside it (`HOME_STEPS_WINDOWS`). The band of the line after the hero is removed with its two captions and their messages, and the space after the hero matches the other sections (64 and 96 px, the grey border, then the next section's padding).

Assumptions, the most conservative option each time, for the owner to confirm: the phone's windows instead of a vertical line; 52 px circles, the reference's size; the grey border back between the hero and the assistants, with the hero still expected to fit 1440 × 900 (about 20 px to spare by the last screenshot).

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (at 390 and 1440 px: no band and no other edge-to-edge line but the dark band's; the visible lines counted, 7 on a desktop and 9 on a phone, all `aria-hidden`; the short variant's exact paths and the demo stroke at 190 × 40; one line across the steps' row on a desktop with the circles on top, their centres on its level and on the reference proportions within a few pixels; a window beside each number on a phone). Unit: `src/lib/brand.spec.ts` (each variant by its own rule).

Pages: [design system](features/design-system.md), [public site](features/public-site.md), [decision 0071](decisions/0071-the-homepage-line-and-highlighter-marks.md), [decision 0072](decisions/0072-one-header-on-every-page.md), [decision 0073](decisions/0073-three-variants-of-the-line.md).

## [2026-11-27] fix | The homepage's note history in aligned columns

The owner measured the history of "Um caderno que os dois leem e editam": the highlighted version 3 started about 8 px further right than versions 2 and 1 (its own 12 px padding), "Versão 3/2/1" and the writer badges started at different places, and in version 1 "Criou a nota." sat on the badge's line while the others wrapped below it. The three rows now share their columns through a CSS subgrid (the writer's square, the version number, then the badge with the text always under it), every row has the same padding and a 1 px top border, and the latest one changes only its background and border colour.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (at 390 and 1440 px: square, number and badge start at the same x in the three rows within 1 px, in that order; the text under the badge and starting with it in every row; the same padding and border in every row and the background only on the latest; no sideways scroll).

Pages: [public site](features/public-site.md).

## [2026-11-27] feature | Four examples on the homepage

"Para assuntos que duram semanas" shows four examples instead of six, two per row from 768 px and one per row on a phone, in the owner's order: meetings and decisions, code documentation, a home renovation, a business. The project diary and the study or thesis examples leave the homepage; no other page or link used them, so their messages are removed too.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (four examples in that order; two per row at 1440 px and one per row at 390 px, the rows in the same columns; no sideways scroll).

Pages: [public site](features/public-site.md).

## [2026-11-27] decision | The hero without the line under its title

The owner removed the line under the hero's title. The hero keeps the title, the text and the buttons on the left and the mini demo on the right; the short variant of the line is now only the stroke in the demo, left of "a mesma nota, escrita pelos dois" (`HOME_SHORT_LINE` in `brand.ts`, the hero drawing's constant removed). The title and the text sit at the hero column's gap, 24 px and 28 px from 640 px, as before the line existed. [Decision 0073](decisions/0073-three-variants-of-the-line.md) records the change as an amendment of the same day.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (at 390 and 1440 px: the demo's stroke is the hero's only line, the lead 24 or 28 px under the title, the visible lines counted, 6 on a desktop and 8 on a phone). Unit: `src/lib/brand.spec.ts` (the short variant's paths and its two alternating heights).

Pages: [design system](features/design-system.md), [public site](features/public-site.md), [decision 0073](decisions/0073-three-variants-of-the-line.md), [index](index.md).

## [2026-11-27] decision | The default language, and the language switch in the footer

The owner's rule: someone who has not chosen a language sees the site in the browser's language when it is one of ours, any Portuguese browser opening in pt-PT, else in English; the choice in the switch always wins and is stored as before (the cookie, and the email language of a signed-in person). Paraglide's `preferredLanguage` matched only a whole tag or its bare language, so `pt-BR` and `pt` opened in English. The server now maps each Accept-Language range to our locale of its language before Paraglide's middleware (`withOurLocales`, `src/lib/locale.ts`), and the browser keeps the rendered `<html lang>` through a client-only `custom-page` strategy (`src/hooks.client.ts`); the strategy is `['cookie', 'custom-page', 'preferredLanguage', 'baseLocale']`. Recorded as [decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md), partly superseding [decision 0072](decisions/0072-one-header-on-every-page.md).

The switch left the header and its phone menu for the footer of every page, both variants of `SiteFooter.svelte`. It is a native select in a ui-sdk Field, labelled "Língua" / "Language", with each Paraglide locale named in its own language by `Intl.DisplayNames`; a choice sends the form with scripts, and a `<noscript>` button does without them. It joins the native list of [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md). The signed-out setup wizard has no menu button, since its menu would be empty. `nav_language_en` and `nav_language_pt` are gone, `nav_language_submit` is new.

Assumptions for the owner to confirm: sending on change with scripts (a keyboard user's arrow keys can send the first language they reach), the visible label, and the language the browser keeps in the cookie after its first load, as before.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (the switch in the full and short footers and never in the header, its name, options and `lang`, with scripts and without, signed out and signed in; the default for pt-PT, pt-BR, pt, en-US and de-DE browsers; the cookie over a pt-BR browser), `tests/e2e/header.e2e.ts` and `tests/e2e/layout.e2e.ts` (no switch in the header or the phone menu), `tests/e2e/design.e2e.ts` (the switch's value and option names). Unit: `src/lib/locale.spec.ts` (run: the default for pt-BR, pt-PT, pt, en-US, de-DE, the weights and `q=0`, the cookie winning, the Vary header, the names in their own languages).

Pages: [i18n](features/i18n.md), [design system](features/design-system.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0072](decisions/0072-one-header-on-every-page.md), [decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md), [index](index.md).

## [2026-11-27] fix | The language switch sends with its button only

- **Assumption (conservative):** choosing a language never sends the form by itself, with or without scripts; the "Mudar" / "Change" button next to the select sends it. Sending on change would let a keyboard user's arrow keys on a closed select change the page (WCAG 3.2.2). The owner can still ask for a send-on-change select.

Pages: [i18n](features/i18n.md), [design system](features/design-system.md), [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-27] feature | The language switch as a menu of links, stored only when chosen

The owner's decisions. The language switch is now a menu of links: the label "Língua" / "Language" next to a button with the current language and a down arrow ("Português ▾"), which opens upwards a list of the languages, each a link, the current one marked by `aria-current` and a check mark. It is a native `details` in a `nav` named by the label (the disclosure pattern, no ARIA `menu`), so it opens and chooses without JavaScript and with the keyboard; scripts add Escape (the focus back on the button) and a click outside. Each link goes to `/locale`, now a `GET` endpoint that sets the cookie and comes back to the same path and query with a full page load (`data-sveltekit-reload`); the form post and `nav_language_submit` are gone. A language shows its region only once it has two variants ("Português", not "Português (Portugal)"; `languageName` in `src/lib/locale.ts`).

The language is stored only when the person chooses it. Paraglide's browser `getLocale()` called `setLocale` the first time it resolved, which wrote the cookie on a first visit. `src/hooks.client.ts` now replaces `getLocale()` with the language the server rendered (`<html lang>`, through `overwriteGetLocale`), so Paraglide never resolves or stores a language in the browser, and the client-only `custom-page` strategy is gone: the strategy is `['cookie', 'preferredLanguage', 'baseLocale']`. Nothing in the app calls `setLocale`. [Decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md) is corrected in place, since it has not reached `main`, and so is [decision 0073](decisions/0073-three-variants-of-the-line.md), which only gains that note. The homepage examples' lead says four requests, not six.

Assumptions, the most conservative option each time, for the owner to confirm:

- The current language is a link too; choosing it stores it.
- The open list stays open when the focus leaves it, as a native disclosure does; closing on focus loss can swallow a click on a link in some browsers.
- `/locale` stores nothing when `Sec-Fetch-Site` says another site sent the request (`cross-site`, `same-site`), so a link elsewhere never chooses the language; it still goes back.
- The button is drawn as a secondary button, `selection` while open, the arrow turned over.
- With no return path, or one outside this origin, `/locale` still goes to the notes, as before.

Sweep for the two removed examples (the project diary, the study or thesis): only `home_examples_lead` counted them, in both languages. [Decision 0065](decisions/0065-hero-mini-demo-and-the-dark-band.md) still says "six examples" and "six requests" and is left as it is.

Tests written, to run in CI: `tests/e2e/site.e2e.ts` (the switch in both footers and never in the header, its name and the links' `lang`, `hreflang` and marks; the mouse; the keyboard alone; Escape and a click outside; without JavaScript; one line and the list inside the screen at 390 px; no cookie on a first visit with a Portuguese browser, a cookie after a choice, which then wins; `/locale` with an unknown language, a foreign path and a cross-site request; the examples' lead), `tests/e2e/design.e2e.ts` (the switch on `/design`, axe with the list open), `tests/e2e/reading.e2e.ts`, `tests/e2e/header.e2e.ts` and `tests/e2e/layout.e2e.ts` (the new markup). Unit, run: `src/lib/locale.spec.ts` (names with one and two variants) and `src/routes/locale/locale.spec.ts` (the endpoint).

Pages: [i18n](features/i18n.md), [design system](features/design-system.md), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md), [decision 0073](decisions/0073-three-variants-of-the-line.md), [decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md), [index](index.md).

## [2026-11-27] decision | Decisions 0059 and 0065 corrected in place

`main` ends at decision 0058, so every decision from 0059 exists only on `ui-sdk` and may still be corrected in place, each with a line that says so. [Decision 0065](decisions/0065-hero-mini-demo-and-the-dark-band.md) now counts four examples instead of six. [Decision 0059](decisions/0059-ui-sdk-components-with-our-own-theme.md) no longer lists the language switch among the controls that moved to the ui-sdk Button, since it is a native disclosure of links ([decision 0074](decisions/0074-default-language-and-the-switch-in-the-footer.md)). A sweep of decisions 0059 to 0074 found nothing else this batch made obsolete; [decision 0072](decisions/0072-one-header-on-every-page.md) already says it is partly superseded by 0074 for the language switch.

## [2026-11-27] setup | The ui-sdk migration and the redesign reach main

The owner reviewed the `ui-sdk` branch on the development server and approved it for `main` on 2026-11-27. `main` moves to the branch in one fast-forward, so it gains the migration to ui-sdk, the redesign and decisions 0059 to 0074, and the fix for a folder ticked before hydration with it. Before the push, the gates ran at zero: the whole-project lint, the type check, the unit tests, every end-to-end file one at a time against a production build with no dev server running, and the wiki lint. From now on decisions 0059 to 0074 are on `main`, and a change to one of them is a new decision. The `ui-sdk` and `screenshots` branches stay.

Pages: [owner review](operations/owner-review.md), [index](index.md).

## [2026-11-28] setup | The repository moves to Boathouse-Group/caderno, ready to be published

The owner transferred the repository to `Boathouse-Group/caderno`, private until it goes public ([decision 0075](decisions/0075-the-repository-moves-to-boathouse-group-caderno.md), which supersedes the sentence of [decision 0054](decisions/0054-product-name-caderno.md) that kept the old name). The default of `PUBLIC_SOURCE_URL`, `.env.example`, the Helm chart, `AGENTS.md`, the README and the `package.json` name follow it, and the image is at `ghcr.io/boathouse-group/caderno` ([Kubernetes](operations/kubernetes.md)). The raw sources and this log keep the old name and, in one past entry, the old review address.

Before publication:

- [Development](operations/development.md) and the [owner review](operations/owner-review.md) describe a review over HTTPS from another machine in general terms, without the names of our hosts, Services, namespaces or paths. The owner review also says where the repository now is and no longer mentions a personal convention.
- The MailPit address of the end-to-end tests and the demo script defaults to `http://localhost:8025` (CI sets it); `playwright.config.ts` reads `MAILPIT_URL` from `.env` and `.env.local` too.
- The test plan numbers that matched hosted values changed: the Personal history of `config/plans.e2e.json` (400 days), the free plan of `plans.spec.ts` (2 assistants, 10 days, 3 shared folders), of `teams.spec.ts` (10 days, 3 shared folders), of `site-changes.spec.ts` (120 notes) and of `config/plans.example.json` (2 assistants, 3 shared folders).
- `CONTRIBUTING.md` (set-up, quality gates, the wiki rule, the Developer Certificate of Origin and `git commit -s`, no CLA), `SECURITY.md` (private vulnerability reporting on GitHub, the code and caderno.io in scope) and `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1, enforcement at support@caderno.io), linked from the README. A `DCO` workflow (`.github/workflows/dco.yml`), on pull requests only, refuses a commit without a `Signed-off-by` line for its author.

For the privacy policy, the email tick now deletes expired sessions (with their IP address and browser), expired verification rows and request counters whose window ended ([decision 0076](decisions/0076-expired-personal-data-deleted-by-the-tick.md)).

For a hosted service without payments, the team plan's checkout became configuration, `teams.checkout`, off when absent ([decision 0077](decisions/0077-team-checkout-by-configuration.md)); the e2e and example plans files turn it on. With every plan's `checkout` and `teams.checkout` off and `DEV_TOOLS` off, no path starts a simulated charge and nothing collects billing data, while the pricing page still shows the amounts.

Tests: `src/lib/server/retention.spec.ts` (what is deleted and kept, the step in a full tick and not in a tick for one person), `src/lib/server/teams/teams.spec.ts` (only the trial without `teams.checkout`), and the changed fixtures.

Pages: [architecture overview](architecture/overview.md), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [development](operations/development.md), [owner review](operations/owner-review.md), [Kubernetes](operations/kubernetes.md), [decision 0054](decisions/0054-product-name-caderno.md), [decision 0075](decisions/0075-the-repository-moves-to-boathouse-group-caderno.md), [decision 0076](decisions/0076-expired-personal-data-deleted-by-the-tick.md), [decision 0077](decisions/0077-team-checkout-by-configuration.md), [index](index.md).

## [2026-11-28] fix | Review of the retention step and the DCO workflow

Three findings of the review of the publication commit. The `retention` step deleted request counters by comparing `reset_at` with the app's clock, while the limiter sets and reads it with the database's `now()`; it now uses the database's clock (sessions and verifications keep the app's clock, which Better Auth writes them with). Each delete counted its rows by sending every deleted id back; it now returns only the count, from a `with … returning 1` around the delete. `session.expires_at` and `verification.expires_at` get no index for now: the tables belong to Better Auth's generated schema and stay small, and the reason is in [decision 0076](decisions/0076-expired-personal-data-deleted-by-the-tick.md). The `DCO` workflow took the pull request's commits from the event's base commit, which can be older than the base branch; it now fetches the base branch and checks the commits the head reaches and the branch does not, with the branch name passed through `env` only. [Emails](features/emails.md) lists the `retention` step among the tick's steps.

Tests: `src/lib/server/retention.spec.ts` (the counts, and counters ended by the database's clock).

Pages: [emails](features/emails.md), [decision 0076](decisions/0076-expired-personal-data-deleted-by-the-tick.md).

## [2026-11-28] setup | Internal infrastructure redacted from the raw sources and this log

The repository becomes public, and the owner decided that nothing about the maintainers' private infrastructure stays in it. The planning handoff in `raw/` loses the old private repository's name, the in-cluster hostnames and ports of the development MailPit, the note on a port another service takes on the development server and a folder path in the owner's notes vault, each replaced with a `[REDACTED: ...]` marker and listed in a dated note at the top of the file, as AGENTS.md allows. The second-milestone brief holds none of these and is unchanged.

This log is append-only, and this is a one-off exception the owner approved for publication: the entry of 2026-11-26 on the HTTPS dev server named the review address (a Service address inside our cluster), the private network used to reach it and the Service applied for it. It now says, in neutral words, that the owner reviews from another machine at an HTTPS address of the development server on a private network; the rest of the entry is unchanged. The sentence of the entry of 2026-11-28 on the move to `Boathouse-Group/caderno` saying that the raw sources and this log keep the old name and the old review address no longer holds. The Vite plugin for that HTTPS server is now named `dev-https`, without the old working name.

Pages: [log](log.md).

## [2026-11-28] decision | The team plan's numbers move to the configuration

The owner decided that the team plan's minimum of seats and its trial's days and seats are commercial terms like the plan sizes and prices, so they leave the public code ([decision 0079](decisions/0079-team-numbers-in-configuration.md)). The `teams` section of `PLANS_CONFIG` takes `minSeats` (1 when absent) and `trial` (`days` and `seats`; absent, no trial, and `createTeam` refuses one). `src/lib/teams.ts` keeps only types; `seatRange()` and `teamTrialTerms()` feed the trial, the checkout, the plan page's offer (the trial section only with a trial), the pricing page (the minimum line only above one seat, and "Talk to us" to the business contact when there is no trial to start) and `/equipas` (the same). The checkout form's schema accepts from one seat and the server checks the configured range. `config/plans.e2e.json` and `config/plans.example.json` hold placeholder values (3 or 2 seats at least, trials of 21 or 14 days with 4 or 3 seats), and the unit and end-to-end tests follow them.

Past pages lose the hosted numbers in place: [decision 0026](decisions/0026-team-space-and-administration.md) and [decision 0029](decisions/0029-team-plan-choices.md), each with a line pointing to 0079, [decision 0053](decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md), partly superseded, and, under the same one-off exception to append-only as the entry above, the 2026-11-26 entry of this log on building teams.

Tests: `src/lib/server/plans/config.spec.ts` (the new keys, their defaults, refused values, the repository's files), `src/lib/server/teams/teams.spec.ts` (the configured trial and minimum, no trial without `teams.trial`, none and no minimum without plans), `tests/e2e/site.e2e.ts`, `tests/e2e/teams.e2e.ts`, `tests/e2e/lifecycle-emails.e2e.ts`.

Pages: [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [public site](features/public-site.md), [emails](features/emails.md), [architecture overview](architecture/overview.md), [decision 0026](decisions/0026-team-space-and-administration.md), [decision 0029](decisions/0029-team-plan-choices.md), [decision 0053](decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md), [decision 0079](decisions/0079-team-numbers-in-configuration.md), [index](index.md).

## [2026-11-28] decision | No team trial without the team checkout

The owner decided that with `teams.checkout` off the trial is not offered either, because its end would ask for a plan that cannot be bought ([decision 0080](decisions/0080-no-team-trial-without-the-team-checkout.md), which partly supersedes [decision 0077](decisions/0077-team-checkout-by-configuration.md)). `teamTrialTerms()` gives no trial and `teamOffered()` is false without the checkout, so the plan card shows no team offer, the pricing page's team card and `/equipas` keep the price and features and lead to the `/empresas` contact form with the existing "Talk to us", and `createTeam` refuses a trial with `disabled`, as it refuses a paid team. Trials started before go on. The second end-to-end app now runs with `config/plans.e2e-providers.json`, the end-to-end plans with the team checkout off.

Tests: `src/lib/server/teams/teams.spec.ts` (nothing starts without the checkout, a refused trial leaves the account's trial unused, an earlier trial goes on), `tests/e2e/team-checkout-off.e2e.ts` (the pricing page, `/equipas`, the plan page, `/settings/team` and the refused posts).

Pages: [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [public site](features/public-site.md), [testing](operations/testing.md), [architecture overview](architecture/overview.md), [decision 0077](decisions/0077-team-checkout-by-configuration.md), [decision 0080](decisions/0080-no-team-trial-without-the-team-checkout.md), [index](index.md).

## [2026-11-28] feature | The hosted service opens soon, and the legal texts are final

The owner's decision of 2026-11-27 ([decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md)): while caderno.io runs with invite-only sign-ups, people without access learn that it opens soon. With plans configured and `SIGNUPS=invite-only`, `signupNotice()` gives `opening-soon`, and the sign-in page shows `login_opening_soon_hint` under the sign-in options, `login_provider_opening_soon` when the provider is refused, and `login_sent_opening_soon` on the "link sent" screen, the same for every address. A self-hosted install keeps `login_invite_only_hint` and `login_provider_closed`. Who may sign up is unchanged.

The privacy policy, the terms and the connector docs are final (the owner's decision of 2026-11-27, no legal review): no draft notice and no bracketed facts. [Public site](features/public-site.md), [directory listing](operations/directory-listing.md) (the table of facts to fill in is gone), [i18n](features/i18n.md) and the [owner review](operations/owner-review.md) no longer call them drafts. No test expected the notice or the brackets.

Tests: `src/lib/server/instance/instance.spec.ts` (`signupNotice` for both kinds of install), `tests/e2e/sign-in-provider.e2e.ts` (the hosted wording under the options, at the provider's refusal and on the "link sent" screen for a stranger, who gets no email, and for an allowed address, in English and Portuguese, with axe), `tests/selfhost/install.selfhost.ts` (the self-hosted wording kept, no "opens soon").

Pages: [sign-in](features/sign-in.md), [public site](features/public-site.md), [i18n](features/i18n.md), [directory listing](operations/directory-listing.md), [owner review](operations/owner-review.md), [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md), [index](index.md).

## [2026-11-28] feature | The homepage's team line without the trial, when none can start

The last place that promised the team trial with the checkout off was the homepage's plans section, whose Team line ends "You can try it free." With no trial to start ([decision 0080](decisions/0080-no-team-trial-without-the-team-checkout.md)) it now shows `home_plan_team_no_trial`, the same text without that sentence, in both languages. Proposed copy, awaiting the owner's approval.

Tests: `tests/e2e/site.e2e.ts` (the line with the trial on the main app), `tests/e2e/team-checkout-off.e2e.ts` (without it on the app with the checkout off).

Pages: [public site](features/public-site.md), [decision 0080](decisions/0080-no-team-trial-without-the-team-checkout.md).

## [2026-11-28] feature | How the hosted service is run, and deleting an account on request

A new operations page, [hosted service](operations/hosted-service.md), says how caderno.io is run without the values of its private configuration: the pinned image, the keys it sets and why (`ORIGIN`, `BETTER_AUTH_SECRET` from the secret store, `PLANS_CONFIG` and `PRICING_CONFIG` with every checkout off, `SIGNUPS=invite-only` with its allow list, `DEV_TOOLS=off`, no review account, `CONTACT_EMAIL`), the client address behind the Cloudflare tunnel (`TRUSTED_PROXIES` set to the connector's pods, a network policy, X-Forwarded-For read from the right), memory and `NODE_OPTIONS`, why there is no settings volume, the database, email, the tick whose `retention` step the privacy policy relies on, and backups, still planned.

The privacy policy promises to delete an account on request within 30 days, and the app had no way to do it ([decision 0081](decisions/0081-account-deletion-by-an-operator-script.md)). `scripts/delete-account.ts --email <address>` prints what would go, what stays and what needs a decision; `--delete` deletes in one transaction. It locks the account, its team and its shares, revokes other people's connections through the person's manual OAuth clients, deletes the rows that hold the email without a reference (shares and team invitations addressed to it, declines, pending sign-in links, request counters), then deletes the account, which cascades to the rest. It refuses a team space's own account, the instance admin, the only admin of a team and an account that owns folders others accepted; those, and the team audit log's copied names, are open product questions on the hosted service, teams and folder sharing pages. The `Dockerfile` copies both script files into the image.

Tests: `scripts/account-deletion.spec.ts` (the dry run's counts, a full delete with near misses that stay, another person's connection revoked, the team and its audit rows kept, an admin with another admin deleted, each refusal changing nothing, an unknown email).

Pages: [hosted service](operations/hosted-service.md), [Kubernetes](operations/kubernetes.md), [self-hosting](features/self-hosting.md), [teams](features/teams.md), [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md), [decision 0081](decisions/0081-account-deletion-by-an-operator-script.md), [index](index.md).

## [2026-11-28] setup | Backups of the hosted service

The hosted service now has its backups: a nightly logical dump kept for two weeks and nightly backups of the database's and the dump's encrypted volumes kept for a week, all on the company's servers in Portugal. The hosted-service page describes them, shows that deleted data leaves every copy within the privacy policy's 30 days, says how a restore keeps deleted accounts deleted, and says why each node should load `dm_crypt` at boot. The weak points of our setup (where the copies are, that no alert watches the jobs, the off-site options under consideration) are not on the public page; they are in the private deployment repository's notes.

Pages: [hosted service](operations/hosted-service.md).

## [2026-11-28] fix | Review findings: error logs without client addresses, deletion counters, team offer text, a start warning

A code review of the unpublished commits found seven problems and a page too specific for a public repository.

- **Client addresses in the error logs.** Drizzle puts a failed query's parameters in the error's message, stack and `params`, and the parameters hold client addresses (rate-limit keys, a session's `ip_address`); SvelteKit's default `handleError` printed them, against the privacy policy. Every error now goes through `serializeError` (`src/lib/server/log-errors.ts`): the query text, the code and the stack stay, the parameter list, `params`, `parameters`, `args` and PostgreSQL's `detail` go, through the chain of causes. It is set on the logger for the `err` and `error` keys and for an `Error` passed as the first argument, `handleError` in `src/hooks.server.ts` logs unexpected errors through it, and Better Auth's own logger is routed through ours ([architecture overview](architecture/overview.md)).
- **The deletion script missed request counters.** The limiter lowercases every subject and Better Auth's ids are mixed case, and pair keys (`share_pair:<owner>:<email>`, `invite_pair:<id>:<email>`) were not matched. The script now matches, in lower case, any whole `:`-separated part of a key after the limit's name against the email, the account id and its connections' ids, in the dry run and in the delete; a part that only contains them stays ([decision 0081](decisions/0081-account-deletion-by-an-operator-script.md), [hosted service](operations/hosted-service.md)).
- **The team offer.** The sentence "start with a free trial or buy the seats" showed in the window whenever plans existed; it now shows only where a trial is configured, on the page and in the window alike. "At least 1 seats" is gone: the offer's line and the seats field's hint say "at least N" only above one seat, as the pricing page does ([teams](features/teams.md)).
- **Sign-in texts.** The choice between the hosted and the self-hosted provider refusal, and the hint under the options, moved to `src/lib/sign-in-text.ts`, so a unit test keeps the self-hosted wording covered now that the second end-to-end app runs with plans ([sign-in](features/sign-in.md)). The page said the magic-link screen tells people that accounts are by invitation; it says so on a self-hosted install and that the service opens soon on the hosted one.
- **A start warning.** With plans configured and `teams.checkout` off, one warning says how many teams in trial or ended exist, since they cannot buy or change seats.
- **The hosted-service page keeps only the generic.** The place of the copies, the missing job alerts, the mail catcher behind SMTP and the off-site options moved to the private deployment repository's notes; the page keeps how backups, restores and `dm_crypt` at boot work.

Tests: `src/lib/server/logger.spec.ts` (a failing query with an address among its parameters, in every shape of a logged error), `scripts/account-deletion.spec.ts` (mixed-case id, every key shape, near misses that stay), `src/lib/teams.spec.ts`, `src/lib/sign-in-text.spec.ts`, `src/lib/server/teams/checkout-warning.spec.ts`.

Pages: [architecture overview](architecture/overview.md), [teams](features/teams.md), [sign-in](features/sign-in.md), [hosted service](operations/hosted-service.md), [decision 0081](decisions/0081-account-deletion-by-an-operator-script.md), [index](index.md).

## [2026-11-28] lint | Redactions for publication, and the end of the exception

The repository becomes public. The rule that it holds nothing commercial and none of our internal infrastructure won, once and before publication, over "a decision is never rewritten" and "the log is append-only". The places edited in place on this branch for that, each carrying one short line that says what was redacted and why:

- Log entries: "[2026-11-26] feature | Team plan" (the trial's days and seats and the minimum of seats), "[2026-11-26] setup | HTTPS dev server for the owner's review from another machine" (its title and text no longer name the review address or its network) and "[2026-11-28] setup | Backups of the hosted service" (the specifics of our setup, still unpublished when edited).
- Decisions: [0026](decisions/0026-team-space-and-administration.md) and [0029](decisions/0029-team-plan-choices.md) (the trial's days and seats), with a pointer to [0079](decisions/0079-team-numbers-in-configuration.md); [0053](decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md) and [0054](decisions/0054-product-name-caderno.md) (only a line added, saying what 0079 and 0075 superseded, no number removed); [0078](decisions/0078-the-hosted-service-says-it-opens-soon.md) (the wording of the "link sent" line, replaced after the owner's approval of 2026-11-28) and [0081](decisions/0081-account-deletion-by-an-operator-script.md) (a clause on request counters), both decisions of this branch not yet public when edited.
- Raw source: `raw/2026-11-25-planning-handoff.md`, whose notes at the top list its redactions.

The numbers that were redacted (the team minimum of seats, the trial's days and seats, prices and plan sizes) live in the private deployment configuration. A sweep of the log, the decisions and the other pages found no real plan number or internal infrastructure left. From the first public push, the no-rewrite rule for decisions and the append-only rule for this log apply again, with no exception.

Pages: [log](log.md), [decision 0079](decisions/0079-team-numbers-in-configuration.md).

## [2026-11-28] feature | Two public texts: what stays after an account is deleted, and the "link sent" line

Approved by the owner on 2026-11-28. The privacy policy's account deletion bullet now says what stays after the 30 days (`src/lib/content/legal/pt-pt/privacy.md` and `en/privacy.md`): the changes the person made to other people's notes, without their name, and the team's activity log, which keeps their name and email for its admins. It matches what `scripts/account-deletion.ts` keeps: versions in other people's notes lose their author (`actor_user_id` set to null), and `team_event` rows keep the copied name and email, which only a team's admins read. The `login_sent_opening_soon` line on the "link sent" screen now says "If you have no account yet and nobody has invited you, the link will not arrive: {app} opens soon." / "Se ainda não tens conta e ninguém te convidou, o link não chega: o {app} abre brevemente." ([decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md), edited in place as the previous entry lists).

Tests: `tests/e2e/sign-in-provider.e2e.ts` (the new wording in both languages).

Pages: [sign-in](features/sign-in.md), [hosted service](operations/hosted-service.md), [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md).

## [2026-11-28] fix | The trial emails follow the trial's length

A review found that the delays of flow F were fixed hours while the trial's length is configuration: with 14 days F14 fell due at the end and was skipped, and F7 and F23 arrived together. The delays are now written for a 30-day trial and the ones inside a shorter trial shrink in proportion to the length read from the team's trial dates; from 30 days up nothing changes ([decision 0082](decisions/0082-the-trial-emails-follow-the-trial-length.md), new). F23's subject and title take the days left from the data ("7 days left" became "{days} days left", same wording otherwise). The sentences that name a length in words (F7, F14, F28) stay as written and are true from 30 days up; new wording for shorter trials needs the owner's approval. [Decision 0079](decisions/0079-team-numbers-in-configuration.md) corrected in place.

Tests: `src/lib/server/emails/team-trial.spec.ts` (the schedule at 30 days unchanged; at 1 to 90 days every email once, in order, before the end where it must be; a 14-day trial sends F23 on day 11 with "Faltam 3 dias").

Pages: [emails](features/emails.md), [teams](features/teams.md), [decision 0079](decisions/0079-team-numbers-in-configuration.md), [decision 0082](decisions/0082-the-trial-emails-follow-the-trial-length.md), [index](index.md).

## [2026-11-28] fix | The support address in the documentation comes from configuration

The connector documentation named the company's support address, and it renders on every install. A new optional variable, `SUPPORT_EMAIL` (validated as an email address, in `src/env.ts`), replaces it: the content pages now take `{{#if name}}` blocks and `{{name}}` values (`fillContent` in `src/lib/server/legal/legal.ts`), and the "Support" section of the connector documentation shows only when the variable is set. The key is in `.env.example`, `compose.yaml`, the Helm values comment and the CI environment.

Tests: `src/lib/server/legal/legal.spec.ts` (the blocks, both languages with and without the address), `src/env.spec.ts` (the address is validated), `tests/e2e/site.e2e.ts` (the documentation names the configured address).

Pages: [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [public site](features/public-site.md), [directory listing](operations/directory-listing.md).

## [2026-11-28] decision | The privacy policy and the terms only on the hosted service

Owner decision of 2026-11-28 ([decision 0083](decisions/0083-privacy-policy-and-terms-only-on-the-hosted-service.md), new). `/privacidade` and `/termos` are the company's texts for its own service, and every install served them. Without `PLANS_CONFIG` both now answer 404 (`legalPagesEnabled()`), the footers lose their legal links (the layout passes `legal` to `SiteFooter.svelte`) and the connector documentation drops its "See also the privacy policy and the terms" sentence. A sweep of the code found no other link: the sign-in and consent pages, the emails and the OAuth and MCP discovery documents never named them, and there is no sitemap.

Tests: `src/lib/server/legal/legal.spec.ts` (the helper, and the documentation with and without the legal pages), `tests/e2e/site.e2e.ts` (the pages and the footers' links on the hosted app), `tests/selfhost/install.selfhost.ts` (404 and no link on a clean install).

Pages: [public site](features/public-site.md), [self-hosting](features/self-hosting.md), [design system](features/design-system.md), [directory listing](operations/directory-listing.md), [index](index.md).

## [2026-11-28] fix | Review leftovers: error logging, the deletion dry run and the pricing page

- The logger's hook kept the message and dropped the next argument when an error came first and the second argument was not a string (`logger.error(err, { step })` lost the object). It now keeps every argument: an object joins the fields, a message goes on with its values, anything else goes in `args`, serialized.
- Better Auth's log kept only its first error. `logBetterAuth` (`src/lib/server/logger.ts`) passes the other arguments in `args`, through `serializeArgs`, so query values stay out.
- `serializeError` also drops PostgreSQL's `where`, `hint` and `internal_query` through the cause chain.
- The deletion dry run's "folder shares made (pending or declined)" counted accepted shares too; it now counts what it says, and the refusal for accepted shares is unchanged ([decision 0081](decisions/0081-account-deletion-by-an-operator-script.md)).
- The pricing page uses `minimumSeatsMatter` instead of an inline comparison.

Tests: `src/lib/server/logger.spec.ts`, `scripts/account-deletion.spec.ts`.

Pages: [architecture overview](architecture/overview.md), [decision 0081](decisions/0081-account-deletion-by-an-operator-script.md).

## [2026-11-28] fix | Contact addresses in English, and the approved opens-soon texts

Owner decisions of 2026-11-28. The contact addresses are `privacy@caderno.io` and `support@caderno.io` (they were the Portuguese words), in both languages of the privacy policy and the terms, in `CODE_OF_CONDUCT.md` and in the wiki, including the log entry and the decision pages on this branch, which are not public yet. The routes `/privacidade` and `/termos` keep their names.

The hint under the sign-in options (`login_opening_soon_hint`) and the provider refusal (`login_provider_opening_soon`) now say that people invited by someone who already uses the service can sign in, instead of people who received a shared folder. `messages/en.json` and `messages/pt-pt.json` carry the approved texts, quoted in [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md) and [sign-in](features/sign-in.md), corrected in place because they are unpublished.

Tests: `src/lib/sign-in-text.spec.ts`, `tests/e2e/sign-in-provider.e2e.ts`, `src/lib/server/legal/legal.spec.ts`.

Pages: [public site](features/public-site.md), [directory listing](operations/directory-listing.md), [sign-in](features/sign-in.md), [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md).

## [2026-11-28] fix | SMTP credentials only over TLS

Engineering decision of 2026-11-28 ([decision 0084](decisions/0084-smtp-credentials-only-over-tls.md), new). With `SMTP_SECURE=false` nodemailer upgrades to TLS only when the server offers STARTTLS, so an attacker who strips the offer received the SMTP login and password in clear text. `smtpTransportOptions` (`src/lib/server/smtp-transport.ts`) now builds the options for the mailer and for the "send test email" of the instance settings and the setup wizard: with a user and without implicit TLS it sets `requireTLS: true`; with `SMTP_SECURE=true` it is TLS from the start; without a user nothing changes (MailPit in development and CI, a relay on localhost). No new setting. The `SMTP_SECURE` description in `src/env.ts` says so.

Tests: `src/lib/server/smtp-transport.spec.ts`.

Pages: [emails](features/emails.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [development](operations/development.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-28] feature | Sign-in by a code in the email

Owner decision of 2026-11-28 ([decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md), new): the hosted service's email provider rewrites links for click tracking and its tracking domain fails, and people want to read the email on the phone and sign in on the computer. The sign-in email now has a 6-digit code first and the link second; the sign-in page asks for the code after the email step, with and without scripts, and continues to an assistant's authorization or `next` as after the link. Better Auth's `emailOTP` plugin makes the code through its server-only API, hashed, for every address (sent only where the gate allows), with its HTTP routes closed. The code and the link last 10 minutes (the link had 5) and work once; a code allows 3 tries; a sign-in by either ends the other. New limits `signin_code_ip` and `signin_code_email`. The instance settings' new sign-in keeps an email with only the link. No migration. The texts are new or changed in both languages and wait for the owner's approval before a push; the "link sent" line of [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md) now speaks of the email (0078 marked partly superseded).

Tests: `src/lib/server/sign-in/code.spec.ts`, `tests/e2e/sign-in-code.e2e.ts` (new), `tests/e2e/sign-in-provider.e2e.ts`, `tests/selfhost/install.selfhost.ts`.

Pages: [sign-in](features/sign-in.md), [emails](features/emails.md), [self-hosting](features/self-hosting.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [development](operations/development.md), [testing](operations/testing.md), [decision 0078](decisions/0078-the-hosted-service-says-it-opens-soon.md), [index](index.md).

## [2026-11-28] fix | Security review of the sign-in code

Six fixes from the security review of [decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md), corrected in place because the decision is not public yet. (1) The magic-link plugin's send route `/api/auth/sign-in/magic-link` is closed over HTTP (`MAGIC_LINK_HTTP_PATHS`): a direct post ran our sender and replaced an address's code with no `signin_email` limit. The link's check stays open; `tests/selfhost/install.selfhost.ts` now asks for the email through the sign-in page. (2) With `RATE_LIMITS=off` the tries at a code per address (`signin_code_email`) stay on with their defaults (`ALWAYS_ON_LIMITS`), since 3 tries per code are no bound when new codes are free; documented in `src/env.ts`, `.env.example`, [decision 0040](decisions/0040-rate-limits-in-postgresql.md), [self-hosting](features/self-hosting.md) and [development](operations/development.md). (3) Opening a link no longer ends the code, so a mail scanner cannot spend it; signing in by the code still ends the links (`discardSignInLinks`). (4) The code is stored as an HMAC keyed from `BETTER_AUTH_SECRET` (`storeOTP: { hash }`) and the link's token as a SHA-256 hash (`storeToken: 'hashed'`); links in flight at the deploy stop working. (5) Without scripts, "Send me a new code" refused by the limit or failing comes back with the code field too. (6) The email goes out in the background, so the answer to "Send me a code" does not depend on whether the address may sign in or on the mail server; a failure to send is logged and no longer shown ("We could not send the email" stays for other failures, such as the database).

Tests: `src/lib/server/sign-in/code.spec.ts`, `src/lib/server/rate-limit/limiter.spec.ts`, `src/routes/login/login.spec.ts` (new), `tests/e2e/sign-in-code.e2e.ts`, `tests/selfhost/install.selfhost.ts`.

Pages: [sign-in](features/sign-in.md), [emails](features/emails.md), [self-hosting](features/self-hosting.md), [architecture overview](architecture/overview.md), [development](operations/development.md), [decision 0040](decisions/0040-rate-limits-in-postgresql.md), [decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md).

## [2026-11-28] fix | Approved texts: the sign-in intro, the code error and Claude's guide

Owner-approved text edits of 2026-11-28. English: the intro of the sign-in page (`login_intro`) is "Enter your email. We'll send you a code to sign in. No password needed." and the field error of the code (`login_code_invalid`) is "Enter the {length} digits from the email."; the Portuguese texts stay as they are. Claude's connection guide (`/ligar/claude` and the settings) has four steps instead of three plus the common sign-in line: open "Plugins" in the left menu and press "Add"; choose "Add a custom connector", name it and paste the link; Claude detects the settings, press "Add" at the bottom; Claude opens the sign-in page, sign in and allow. New key `guide_claude_4` in both languages; `guide_claude_2` now takes `{app}` and `guide_claude_3` does not. No end-to-end test asserted the old steps; the connector docs do not describe Claude's steps and are unchanged.

Tests: `src/lib/onboarding/guides.spec.ts` (new).

Pages: [onboarding](features/onboarding.md), [decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md).

## [2026-11-28] fix | One answer for a sign-in code that does not work

Owner decision of 2026-11-28, corrected in place in [decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md) because it is not public yet. A wrong code and an expired, used or missing one gave different texts, which told a stranger whether a code had been asked for an address in the last 10 minutes. `codeFailure` now returns one kind, `invalid`, for all of them, and the page shows one text for it: "That code is not right or no longer valid. Check the email or ask for a new one." / "Esse código não está certo ou já não é válido. Confirma o email ou pede um novo." The keys `login_code_wrong` and `login_code_expired` are replaced by `login_code_invalid_or_expired`. "Too many tries" stays, and still shows that a code exists after three wrong tries; the decision says so.

Tests: `src/lib/server/sign-in/code.spec.ts`, `tests/e2e/sign-in-code.e2e.ts`, `tests/e2e/sign-in-provider.e2e.ts`.

Pages: [sign-in](features/sign-in.md), [decision 0085](decisions/0085-sign-in-by-a-code-in-the-email.md).

## [2026-11-28] fix | The end-to-end servers raise the sign-in limit per client address

CI's last end-to-end test was refused with "Too many requests": both apps share the database and every test signs in from the same address, and with the sign-in code tests the suite passed `signin_ip`'s 100 sign-in emails per 15 minutes when it ran fast. The servers Playwright starts now raise only that limit; the limit per recipient stays.

Pages: [testing](operations/testing.md).

## [2026-11-28] feature | Real icon URLs, and brand icons from configuration

Owner decision of 2026-11-28 ([decision 0086](decisions/0086-real-icon-urls-and-brand-icons-from-configuration.md)). Claude shows a generic icon for the connector: it does not read the MCP `icons`, it very probably asks Google's favicon service, which had no icon for the hosted domain (`/favicon.ico` answered 404 and the first icon link was a `data:` SVG). The app now serves `/favicon.ico` (16, 32 and 48 px), `/favicon.svg`, `/favicon-48.png` and the app icons from one route, `src/routes/[icon=icon]/+server.ts`, and the head links them first by real URLs. The files moved from `static/` to `src/lib/assets/icons/` (bundled into the server), `scripts/render-icons.ts` renders the ICO and the 48 px PNG and `favicon-32.png` is gone. A new variable, `APP_ICON_DIR`, replaces all seven files on a self-hosted install, and the start stops when the directory or a file is missing. The icons also answer before the setup of a self-hosted install.

Tests: `src/lib/server/icons.spec.ts` (new), `src/lib/brand.spec.ts`, `tests/e2e/site.e2e.ts`, `tests/selfhost/install.selfhost.ts`.

Pages: [design system](features/design-system.md), [self-hosting](features/self-hosting.md), [directory listing](operations/directory-listing.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [decision 0011](decisions/0011-brand-from-configuration.md), [decision 0060](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md).

## [2026-11-28] feature | Error reports and server logs in Sentry, and a clean exit after SIGTERM

Owner decision of 2026-11-28 ([decision 0087](decisions/0087-error-reports-and-server-logs-in-sentry.md)). `@sentry/sveltekit` 11.20.0, set up by hand, on only with the new variable `PUBLIC_SENTRY_DSN`: without it neither the server nor the browser loads any Sentry code and `/erros` answers 404. Server and browser errors and the server's warnings and errors (pino, through `pinoIntegration`) reach Sentry with every `dataCollection` category off and every event, breadcrumb and log scrubbed by `src/lib/sentry/scrub.ts` (route ids instead of paths, no query strings, emails, IP addresses or quoted values, no user, no click breadcrumbs). No tracing and no Session Replay. The browser reports to `/erros`, which forwards only envelopes for the configured DSN, up to 1 MB, under the new `error_report_ip` limit. The release is the commit: CI's image build passes it as `SENTRY_RELEASE` and mounts `SENTRY_AUTH_TOKEN` as a BuildKit secret, so the source maps are uploaded for it and deleted, and the Dockerfile deletes any map left in `build/client`. One issue alert rule in the Sentry project emails the owner for each new issue. Found during the zero-downtime work: nothing handled `sveltekit:shutdown`, so the scheduler's timer and the database pool kept the server alive after SIGTERM; `shutDownOnSignal` now stops the scheduler, closes the pool and closes Sentry.

Verified against the project with a local production build: a server and a browser error arrived scrubbed (route ids, `[email]`, `[ip]`, `"[redacted]"`, no user and no request headers), with the release, and a warning arrived in Sentry Logs; `node build` exited with code 0 a quarter of a second after SIGTERM.

Tests: `src/lib/sentry/scrub.spec.ts`, `src/lib/server/sentry-tunnel.spec.ts`, `src/lib/server/shutdown.spec.ts` (new), `tests/e2e/security.e2e.ts`.

Pages: [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [self-hosting](features/self-hosting.md), [testing](operations/testing.md).

## [2026-11-28] fix | The privacy policy names Sentry

Point 10 of [decision 0087](decisions/0087-error-reports-and-server-logs-in-sentry.md). The section on processors now counts three and adds Sentry (Functional Software, Inc.), with the data in its EU region in Germany: what it receives (technical error reports from the server and the browser, the server's warnings and errors), what is removed first (note content, titles and paths, IP addresses, emails) and that the browser's reports go through the app, so Sentry never sees the person's address. Both languages; the rest of the policy is unchanged.

Pages: [hosted service](operations/hosted-service.md).

## [2026-11-28] feature | The source link in every footer, a README header and the code example of the homepage

Three owner-approved changes. (1) The source link: the full footer already linked `PUBLIC_SOURCE_URL` as "Source code" in its Product column; that link now carries a mark (GitHub's Invertocat from GitHub's logo kit, path unchanged, in the text colour, when the host is `github.com`, else a neutral code icon), and the short footer, which had none, gets the mark alone before the language switch. The accessible name is "Source code on GitHub" ("Código-fonte no GitHub") for GitHub and "Source code" ("Código-fonte") otherwise, the mark is 24 px in a 44 px target. (2) The top of `README.md`: the Passagem mark with light and dark variants in a `<picture>`, the name, the tagline "A notebook you share with your AI assistant.", a row of links and four badges that cannot break (license, CI of `main`, the container image on ghcr.io, DCO); the first sentence of the intro, now said by the tagline, became "Notes are plain markdown, with folders, tags and wikilinks." No screenshot. (3) The homepage's "Code documentation" example now documents how sign-in works and why passwords were dropped (the owner's exact copy, both languages).

Tests: `src/lib/components/site/source-link.spec.ts` and `SourceLink.svelte.spec.ts` (new), `src/lib/brand.spec.ts`, `tests/e2e/footer-source.e2e.ts` (new).

Pages: [public site](features/public-site.md), [design system](features/design-system.md), [testing](operations/testing.md).

## [2026-11-28] fix | Sentry: query parameters, page URLs, background errors, build code and shutdown order

An independent review of the unpushed Sentry work ([decision 0087](decisions/0087-error-reports-and-server-logs-in-sentry.md), edited in place) found two leaks and several gaps. Fixed: (1) Drizzle puts a failed query's values in the message (`Failed query: ...\nparams: ...`) and the SDK captured the raw error, so `scrubText` now cuts everything from `\nparams:` on, which covers every exception of a cause chain, `message`, `logentry` and breadcrumbs (the unhandled-rejection stack printed to the console becomes a breadcrumb). (2) Stack frames whose `filename` or `abs_path` is a page URL are reduced to the route id; URLs under `/_app/` and server file paths stay, so the source maps still resolve. (3) Owner rule: Sentry turns on only with `PUBLIC_SENTRY_DSN` read at run time on every install, the one public image holds no key of ours, and the browser loads none of Sentry's code without it. The debug-ID snippet the Vite plugin injected into every client chunk (306 of them) broke it for the public image, and so did Sentry's CLI, which injects debug IDs into whatever it uploads. The client's source maps now go up by release (the commit) and URL prefix `~/_app/` from a copy of the client's `_app` made when the browser build ends, and the Dockerfile deletes every map from `build/client`; no build has debug IDs there, only the lazy browser SDK chunk holds Sentry code, and the no-DSN e2e test now also looks for `_sentryDebugIds`. A unit test keeps `PUBLIC_SENTRY_DSN` out of `static` variables, and a build with a fake DSN holds no trace of it. (4) The server runs `onUnhandledRejectionIntegration` in `strict` mode, so an unhandled rejection still ends the process. (5) Pino `error` and `fatal` lines become issues (`error.levels`), so background failures (MCP tools, email scheduler) trigger the new-issue email; their raw `err` goes through `beforeSend`. (6) Emails in any alphabet and with `%40` are matched. (7) The tunnel takes 256 KB and gives Sentry 10 s. (8) The email scheduler stops when SIGTERM or SIGINT arrives, awaiting a tick in progress, instead of after the drain; the pool and Sentry close after the drain, and an `unref`'d timer exits 3 s later. (9) `sentry-tunnel.spec.ts` gets a 30 s timeout for the load of the whole server graph. (10) `notePath`, `paths`, `folder` and `name` are replaced as fields (the SDK's own contexts keep theirs), single-quoted values are redacted like double-quoted ones (V8's `(reading 'x')` stays), and `/api/auth/` paths keep their words and lose ids and reset tokens.

Tests: `src/lib/sentry/scrub.spec.ts`, `src/lib/server/sentry-options.spec.ts` (new), `src/lib/server/sentry-tunnel.spec.ts`, `src/lib/server/shutdown.spec.ts`, `src/env.spec.ts`, `tests/e2e/security.e2e.ts`.

Pages: [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [self-hosting](features/self-hosting.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-28] fix | Sentry: source maps that match, single quotes, auth paths, shutdown limits and build checks

A second review of the unpushed Sentry work found nine problems ([decision 0087](decisions/0087-error-reports-and-server-logs-in-sentry.md), edited in place). Fixed: (1) The Sentry CLI injects a debug-ID snippet as a new first line of every file it uploads unless rewriting is off, so the uploaded maps were shifted by a line against the served chunks. `scripts/sentry-upload.ts` now runs the CLI's upload with `noRewrite` from the copy of the client's `_app`; a unit test against a fake Sentry endpoint, and a build with a fake token against a local one, show every uploaded script byte-identical to its file in `build/client` (228 of 228), each with its `Sourcemap` header. (2) `scrubText` redacts a single-quoted value that starts at a quote not preceded by a word character and runs to the last quote of the line not followed by one (`'Caderno d'Ana.md'`, `'Sant'Ana'`), or to the last quote of the line when none is (`'Plano_secreto'x`); the apostrophes of ordinary text stay. (3) `stopEmailScheduler` waits at most 3 s for a stuck tick (`TICK_STOP_WAIT_MS`) and logs it; the exit timer is set when `sveltekit:shutdown` arrives (4.5 s, `EXIT_AFTER_MS`, code 1 if a step had not finished); the pool closes within 2 s, which keeps the scheduler, pool and Sentry order inside the 5 s a full drain leaves. (4) Only the client emits source maps (`environments.ssr.build.sourcemap: false`); `build/` holds no `.map` in any build. (5) `scripts/check-build.ts` runs in the Dockerfile's build stage after the maps are deleted and in CI after `pnpm build`, and fails on a `.map` anywhere in `build/`, on the debug-ID snippet in a client chunk and on `_sentryDebugIds` in a client chunk other than the browser SDK's. (6) `(reading 'x')` and `(setting 'x')` keep only identifier-like names. (7) `/api/auth/` segments are kept only when they are a word of an endpoint Better Auth serves here (`AUTH_WORDS`, compared with `auth.api` by a unit test); the rest becomes `[param]`, so `/api/auth/callback/google` is `/api/auth/callback/[param]`. (8) `uploadClientMaps` copies nothing when the client's `_app` directory does not exist and reads the app directory from one constant (`APP_DIR`) that also sets SvelteKit's `appDir`. (9) The tunnel catches the rejection of `body.cancel()` when its own timeout signal fired first and answers with Sentry's status. Also found: given only `bundleSizeOptimizations`, `sentrySvelteKit` kept the Sentry bundler plugin in every build, dev server and test run, and that plugin reported its own usage (sessions and a transaction) to Sentry, since `telemetry: false` reaches it only when the upload is on. The flags that strip tracing and replay code are now Vite `define`s (the client bundle keeps its size to the byte), so a build without the token has no Sentry plugin and sends nothing.

Tests: `scripts/sentry-upload.spec.ts` (new), `scripts/check-build.spec.ts` (new), `src/lib/sentry/scrub.spec.ts`, `src/lib/sentry/scrub-auth.spec.ts` (new), `src/lib/server/shutdown.spec.ts`, `src/lib/server/sentry-tunnel.spec.ts`.

Pages: [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [testing](operations/testing.md).

## [2026-11-28] feature | The Admin tab

The owner's plan for an Admin tab at `/settings/admin`, for every admin of the hosted service or of a self-hosted install, replacing the Instance tab (`/settings/instance` redirects there). Sections: accounts (search by email; a card with counts, the plan and its end date, the status; change the plan until a date, suspend and reactivate, end all sessions, revoke all connections, delete on request with the script's code and refusals), sign-ups (held in the database, the environment only the first value), admins (an `admin` table, `ADMIN_EMAIL`, never the last one, an email to every admin on a change), limits (admins never limited; `NO_LIMITS` read-only from the environment, changed from a database switch at the owner's request before the commit; the plans of `PLANS_CONFIG` read-only), status (`APP_VERSION`, the database, the last dump from `operation_run`, the last 20 email send failures kept 30 days, totals), the admin log (`admin_action`, in each action's transaction) and, on a self-hosted install, the email server and sign-in provider settings. A suspended account signs in to a notice and the export; one check in the request hook refuses everything else, and the connector answers 403. An admin never sees note text, titles or folder names. After the owner's review on dev, the Accounts section is a card and the recent sign-in is a window with a passkey or the sign-in code by email, after which the action goes on with what was typed; no link. A second review: the log is a card and pages by 10 with keyset links that work without scripts, the plan's label shows once and its end date fills the date field, and the end-to-end run deletes the accounts it creates (the dev database lost 2,313 such accounts and team spaces; 119 stay). Migration `0016`. The dump CronJob of the hosted service inserts its row (a private repository).

Decisions: [0088](decisions/0088-admins-in-a-table-and-the-configured-admin.md), [0089](decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md), [0090](decisions/0090-a-suspended-account-signs-in-and-only-exports.md), [0091](decisions/0091-sign-ups-held-in-the-database.md), [0092](decisions/0092-admins-without-limits-no-limits-and-plans-by-hand.md), [0093](decisions/0093-a-recent-sign-in-in-a-window-with-an-email-code.md) (supersedes [0043](decisions/0043-instance-settings-need-a-recent-sign-in.md)), [0094](decisions/0094-the-status-section-and-email-send-failures.md).

Tests: `src/lib/server/admin/admin.spec.ts`, `src/lib/server/admin/recent-sign-in.spec.ts`, `src/lib/server/emails/failures.spec.ts` (new), `src/lib/server/instance/instance.spec.ts`, `src/lib/server/retention.spec.ts`, `scripts/account-deletion.spec.ts`, `src/env.spec.ts`, `tests/e2e/admin.e2e.ts` (new), `tests/e2e/accessibility.e2e.ts`; the old Instance tab's test in `tests/e2e/security.e2e.ts` moved into `admin.e2e.ts`.

Pages: [admin tab](features/admin.md) (new), [self-hosting](features/self-hosting.md), [plans and limits](features/plans-and-limits.md), [sign-in](features/sign-in.md), [emails](features/emails.md), [hosted service](operations/hosted-service.md), [development](operations/development.md), [testing](operations/testing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-28] fix | The Admin tab's texts, the old Instance route and the link-only email

The owner's review of the Admin tab's texts: seven pt-PT texts reworded ("Envia-me um código por email", "Data de fim (opcional)", "Última cópia diária da base de dados" and others) and the status line's English is now "Last daily database copy". The unused `admin_plan_change_title` is gone. `/settings/instance` has no route any more: the request hook answers it with a 308 to `/settings/admin`. The link-only sign-in email (`LINK_ONLY`, and the `email_magic_link_subject` and `email_magic_link_body` texts only it used) is gone: every sign-in email has the code, whatever metadata the request sends. The e2e cleanup takes a condition (`deleteAccountsWhere`), and with it the dev database kept only its two owner accounts (119 accounts before, 2 after).

Tests: `src/lib/server/sign-in/code.spec.ts`, `tests/e2e/admin.e2e.ts`.

Pages: [admin tab](features/admin.md), [sign-in](features/sign-in.md), [emails](features/emails.md), [teams](features/teams.md).

## [2026-11-28] feature | Editing a connection

The owner's criteria for editing a connection or an API token: "Edit" in each card of `/settings/connections` with the consent screen's choices through the same `ScopeFields`, at `?edit=<id>` so it works without scripts; the change applies at the next request with the same token; more access needs a recent sign-in through the Admin tab's window (now `RecentSignInDialog.svelte`, with the server steps shared from `src/lib/server/admin/recent-sign-in.ts`), less access needs none; every change in `connection_change` (migration `0017`) by folder id, shown in the activity view with the person's own folder names. Checked between the token and the access decision: the JWT carries only `cid` and `azp` (its `scope` claim holds OpenID scopes no tool reads), API tokens resolve by hash, `/mcp` reads the scope from the database on every request, and nothing caches it. Edge cases: no plan limit, revoked connections refused, a folder gone while chosen refused, a team space an admin hid stays hidden, shared folders as mounts.

Decision: [0095](decisions/0095-editing-a-connection-in-place.md).

Tests: `src/lib/server/connections.spec.ts` (the same OAuth connection and the same API token before and after an edit, every tool refusing a removed folder), `src/lib/server/teams/teams.spec.ts`, `src/lib/server/admin/recent-sign-in.spec.ts`, `tests/e2e/connection-edit.e2e.ts` (new: the same OAuth access token before and after, the window and its code, the no-script path, a revoked connection).

Pages: [connections and OAuth](features/connections-and-oauth.md), [API tokens](features/api-tokens.md), [versions and activity](features/versions-and-activity.md), [sign-in](features/sign-in.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-28] fix | Shared recent-sign-in pieces in src/lib, two texts, and 30 days of connection activity

The recent sign-in window's components (`RecentSignInDialog.svelte`, `RecentSignInSteps.svelte`, `recent-sign-in.svelte.ts`) moved to `src/lib/components/recent-sign-in/` and `actionOn` to `src/lib/action-url.ts`, since the Admin tab and the connection edit both use them. The unused `instance_reauth_body`, `instance_reauth_link` and `instance_reauth_sent` texts are gone. Two texts the owner approved: the saved edit now says "Saved. The change applies from the assistant's next request." ("Guardado. A mudança vale a partir do próximo pedido do assistente."), and the activity view's list is "Mudanças no acesso" in pt-PT. The tick's `retention` step deletes `connection_usage` and `connection_change` rows older than the activity view's 30 days.

Decision: [0096](decisions/0096-connection-activity-kept-30-days.md).

Tests: `src/lib/server/retention.spec.ts`, `src/lib/action-url.spec.ts` (moved).

Pages: [versions and activity](features/versions-and-activity.md), [connections and OAuth](features/connections-and-oauth.md), [emails](features/emails.md), [hosted service](operations/hosted-service.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] feature | Product analytics and session replay in PostHog

The owner's scope for PostHog on every install, on only with `PUBLIC_POSTHOG_KEY` (and `PUBLIC_POSTHOG_HOST`, the EU cloud when unset), read at run time: page views, autocapture and session replay in the browser, and one server event for sign-ups refused while sign-ups are closed. The browser runs the slim `posthog-js` build without external loading, with only autocapture and the recorder, keeps its state in memory (`cookieless_mode` would turn replay off), masks every text, input and attribute but layout and styling in recordings, drops element text and attributes from autocapture, and turns every URL into a route id before sending. It sends through `/eventos`, which forwards only the SDK's paths, so the policy keeps `connect-src 'self'` and PostHog never sees a visitor's address. Signed-in browsers are known by an HMAC of the account id. The checks ran against a fake PostHog whose project settings turn everything on: no note title, body, folder name, search, typed text or email in anything sent, every URL a route id, a real recording with masked text, no storage but the SDK's localStorage probe, which it removes at once, and without a key no PostHog script or request at all. The privacy policy names PostHog as a fourth processor; the owner approves its text before the push.

Decision: [0097](decisions/0097-product-analytics-and-session-replay-in-posthog.md).

Tests: `src/lib/posthog/options.spec.ts`, `src/lib/server/posthog-proxy.spec.ts`, `src/lib/server/posthog.spec.ts` (new), `src/env.spec.ts`, `src/lib/server/shutdown.spec.ts`, `scripts/check-build.spec.ts`, `tests/e2e/analytics-on.e2e.ts` and `tests/e2e/analytics-off.e2e.ts` (new, with `tests/e2e/helpers/fake-posthog.ts`).

Pages: [architecture overview](architecture/overview.md), [self-hosting](features/self-hosting.md), [sign-in](features/sign-in.md), [public site](features/public-site.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-11-29] fix | Review of the Admin tab, connection edit and PostHog batch

The owner's decided fixes after a review of the unpushed batch. A new passkey, API token or manual OAuth client needs a sign-in from the last 10 minutes (Better Auth's `hooks.before` refuses both passkey registration routes; the two creation actions refuse; the pages open the recent sign-in's window). On a self-hosted install only the admin `ADMIN_EMAIL` names and the setup wizard's admin see and change the email server and sign-in provider section; the log row of a save names the groups changed and a failed insert is logged. The admin log has its own field for who acted (`details.by`), so a deleted admin never reads as the server's configuration. The PostHog proxy takes bodies of 1 MiB and 20 requests at once, passes 204, 205 and 304 without a body, and `$elements_chain` is rebuilt from the kept elements. Suspension: `addAdmin` refuses a suspended account and `suspendAccount` re-checks the admin role under the admins lock, unsubscribe links stay open, and the hook throws a 303 for pages, data and form posts. A connection's scope is read in one statement. `ADMIN_EMAIL` matches only an ASCII address. Smaller items: Compose passes the optional variables through, the moved `/settings/instance` keeps its query, the build check's key pattern matches every key `parsePostHogKey` accepts. The privacy policy lists the retention of the data at PostHog (text pending the owner's final read). Runbook: a rollback past migration `0016`, PostHog retention, the proxy's limits.

Decisions: [0098](decisions/0098-new-access-needs-a-recent-sign-in.md), [0099](decisions/0099-only-the-configured-and-first-setup-admins-change-the-installation-settings.md), [0100](decisions/0100-limits-on-the-analytics-proxy-and-a-rebuilt-elements-chain.md).

Tests: `src/lib/server/passkey-registration.spec.ts` (new), `src/routes/settings/connections/recent-sign-in.spec.ts` (new), `src/lib/server/admin/review-fixes.spec.ts` (new), `src/lib/server/admin/admin.spec.ts`, `src/lib/server/posthog-proxy.spec.ts`, `src/lib/posthog/options.spec.ts`, `src/lib/server/connections.spec.ts`, `src/env.spec.ts`, `scripts/check-build.spec.ts`, `tests/e2e/recent-sign-in-new-access.e2e.ts` (new), `tests/e2e/admin.e2e.ts` and `tests/e2e/analytics-on.e2e.ts`.

Pages: [admin tab](features/admin.md), [sign-in](features/sign-in.md), [API tokens](features/api-tokens.md), [connections and OAuth](features/connections-and-oauth.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [testing](operations/testing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] fix | Second round of review fixes

`$elements_chain` is rebuilt from the raw string the SDK sends when the project sets `elementsChainAsString` (the rebuild from `$elements` left autocapture without tags and positions), keeping only each element's tag name and its `nth-child` and `nth-of-type` digits. The analytics proxy gives a body 10 seconds to arrive (408, or 400 when the stream breaks) and always frees its in-flight place. The security headers also reach the redirect thrown for a suspended account, which is now answered in the hook that adds them, in the form SvelteKit expects for pages, data and enhanced form posts. `ensureConfiguredAdmin` refuses a suspended account under the admins lock and warns with the account's id. A connection's first request activates only a pending row, never a revoked one. Decision 0098 records that consent at `/connect` and rotating a manual client's secret are not yet gated by the recent sign-in.

Decisions: [0098](decisions/0098-new-access-needs-a-recent-sign-in.md), [0100](decisions/0100-limits-on-the-analytics-proxy-and-a-rebuilt-elements-chain.md).

Tests: `src/lib/posthog/options.spec.ts`, `src/lib/server/posthog-proxy.spec.ts`, `src/lib/server/redirect-response.spec.ts` (new), `src/lib/server/admin/review-fixes.spec.ts`, `src/lib/server/connections.spec.ts`, `tests/e2e/admin.e2e.ts` and `tests/e2e/analytics-on.e2e.ts`.

Pages: [admin tab](features/admin.md), [connections and OAuth](features/connections-and-oauth.md), [hosted service](operations/hosted-service.md), [architecture overview](architecture/overview.md).

## [2026-11-29] fix | The PostHog end-to-end tests run after the other tests of the second app

In CI the tests run in parallel, and a provider sign-in test refused a sign-up while the PostHog test counted the refused sign-ups, so it saw three events instead of two. The PostHog tests are now their own Playwright project, `analytics`, which depends on `providers`.

Pages: [testing](operations/testing.md).

## [2026-11-29] decision | Consent and a new client secret need a recent sign-in, and the passkey email

The owner's criteria for the two ways in that decision 0098 left open. "Allow" at `/connect` needs a sign-in from the last 10 minutes: the `allow` action refuses an older session before it makes anything, and Better Auth's `hooks.before` refuses a yes at `/oauth2/consent` (`needsRecentSignIn`); "Cancel" never needs it. The connect page opens the recent sign-in's window before or after the post, its two steps are actions of the same page that keep the signed query, and the same form posts again with what was chosen; without JavaScript the steps show above the form. A sign-in made during the authorization is recent, so it sees no window. A manual client's new secret needs the same (window, then the question). A new passkey sends the service email P1 from Better Auth's `hooks.after`, in the background, with its name and the time; a failed send is logged and recorded and the passkey stays. Decision 0098 gets a "partly superseded" line.

Decisions: [0101](decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md), [0098](decisions/0098-new-access-needs-a-recent-sign-in.md).

Tests: `src/lib/server/instance/fresh-sign-in.spec.ts`, `src/routes/connect/recent-sign-in.spec.ts` (new), `src/routes/settings/connections/recent-sign-in.spec.ts`, `src/lib/server/sign-in/passkey-email.spec.ts` (new), `tests/e2e/recent-sign-in-connect.e2e.ts` (new, with `tests/e2e/helpers/recent-sign-in.ts`) and `tests/e2e/recent-sign-in-new-access.e2e.ts`.

Pages: [sign-in](features/sign-in.md), [connections and OAuth](features/connections-and-oauth.md), [emails](features/emails.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-29] fix | Review fixes for the consent gate and the passkey email

The passkey's name is one short line in the P1 email (control characters and line or paragraph separators become spaces, at most 60 characters with an ellipsis), and the `hooks.before` of `/passkey/verify-registration` refuses a name over 60 characters or with control characters; `passkeyNameSchema` has the same rule. Without JavaScript the code steps at `/connect` carry the form's choices and return them, so the form shows what was chosen after "Confirmed", and values that do not validate come back as read only with no folder, never the page's defaults. A signed request that expired (at "Allow", or when the page loads after the code steps) restarts the authorization from its own client, address, scope, state and challenge instead of failing; "Cancel" keeps the error. `/oauth2/continue` and a yes at `/oauth2/consent` are refused when the session's newest pending connection is for another client, and `/oauth2/update-consent` is in `disabledPaths`. Decision 0101 records all of it. The tests add a failed P1 send (kind `P1` recorded, passkey kept), a summer time in both languages, and explicit assertions in the connect spec.

Decisions: [0101](decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md).

Tests: `src/lib/server/sign-in/passkey-email.spec.ts`, `src/lib/server/sign-in/passkey-email-failure.spec.ts` (new), `src/lib/server/passkey-registration.spec.ts`, `src/lib/server/oauth-flow.spec.ts` (new), `src/lib/server/oauth-consent.spec.ts` (new), `src/routes/connect/recent-sign-in.spec.ts` and `tests/e2e/recent-sign-in-connect.e2e.ts`.

Pages: [sign-in](features/sign-in.md), [connections and OAuth](features/connections-and-oauth.md), [emails](features/emails.md), [architecture overview](architecture/overview.md).

## [2026-11-29] decision | Improvements are tracked as GitHub issues

The owner decided that every improvement we want to make is a GitHub issue in the repository, with the repository's rules, and that the wiki links to the issue while the work is not done. The first issue, [#1](https://github.com/Boathouse-Group/caderno/issues/1), is "End other sessions" in the Sign-in tab. `AGENTS.md` gains the rule under "Working in this repo".

Decisions: [0102](decisions/0102-improvements-are-tracked-as-github-issues.md).

Pages: [sign-in](features/sign-in.md), [index](index.md).

## [2026-11-29] setup | Link the wiki's planned work to its GitHub issues

Following decision 0102, every place in the wiki that names work not done yet links to its issue, from [#2](https://github.com/Boathouse-Group/caderno/issues/2) to [#38](https://github.com/Boathouse-Group/caderno/issues/38) except #13 and #35. The notes and folders page gains a short planned section on suggesting repairs for links broken by a limited agent's move ([#36](https://github.com/Boathouse-Group/caderno/issues/36)), which decision 0020 says lives there. Decision 0031 gets a link on its sentence about the real payment provider; no decision's text changed.

Decisions: [0031](decisions/0031-simulated-billing-state.md).

Pages: [plans and limits](features/plans-and-limits.md), [sign-in](features/sign-in.md), [public site](features/public-site.md), [emails](features/emails.md), [onboarding](features/onboarding.md), [folder sharing](features/folder-sharing.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [teams](features/teams.md), [notes and folders](features/notes-and-folders.md), [visuals](features/visuals.md), [versions and activity](features/versions-and-activity.md), [self-hosting](features/self-hosting.md), [home and favourites](features/home-and-favourites.md), [admin tab](features/admin.md), [skills](features/skills.md), [design system](features/design-system.md), [owner review](operations/owner-review.md), [directory listing](operations/directory-listing.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-11-29] feature | The Admin tab's plans list shows Team and Enterprise

The plans list of the Admin tab's Limits section now shows the four plans of the pricing page. After the limit sets of `plans` come the Team plan, only with a `teams` section (the members' plan, the seats, the trial a team can start, whether it can be bought and one seat's prices), and Enterprise, handled by contact. Everything is read from the configuration, and the plan menu of an account is unchanged. Closes [#11](https://github.com/Boathouse-Group/caderno/issues/11).

Tests: `src/lib/server/admin/plans.spec.ts` (new) and `tests/e2e/admin.e2e.ts`.

Pages: [admin tab](features/admin.md).

## [2026-11-29] fix | Every save of the sign-ups says what changed in the admin log

An address added to the allow list did not show in the admin log. Reproduced end to end: the row was written and shown right after the save, with and without the recent sign-in's window, but it said only the mode, so a change to the list read the same as no change. The row now compares the save with the values in force and says the mode, a change of mode, and the addresses added and removed with the new total, in counts only, or "Nothing changed"; a save of the installation settings that changes nothing says so too. The row's name is "Sign-ups saved". A test lists the tab's actions and fails when one has no kind of row. The setup wizard's answer stays a first value without a row. The log's actor line wraps a long address on a phone, and the end-to-end run also deletes the log rows its own accounts wrote, so the development log keeps only real rows. The run's setup now copies the sign-ups saved in the Admin tab to a git-ignored file before it clears them, the teardown puts them back from it, and a copy left by an interrupted run is put back at the start of the next one; the development database had lost the owner's saved sign-ups, most likely to an interrupted run. Playwright's output folder moves to `test-results/e2e` so the copy outlives the folder's deletion at the start of a run. Closes [#12](https://github.com/Boathouse-Group/caderno/issues/12).

Tests: `src/lib/server/instance/instance.spec.ts`, `src/routes/settings/admin/log.spec.ts` (new), `tests/e2e/helpers/saved-signups.spec.ts` (new) and `tests/e2e/admin.e2e.ts`.

Pages: [admin tab](features/admin.md), [testing](operations/testing.md).

## [2026-11-29] feature | The first step's guide buttons open the guides in the settings

On the notes page, the guide buttons of "Connect your assistant" open the guide in the settings' Connections tab for that assistant (`?assistant=<client>`), which links to the token and manual client forms, instead of the public guide. The same buttons, look and targets; the public guides stay for visitors. Closes [#7](https://github.com/Boathouse-Group/caderno/issues/7).

Tests: `tests/e2e/onboarding.e2e.ts`.

Pages: [onboarding](features/onboarding.md).

## [2026-11-29] feature | The first step shows as done once an assistant is connected

On the notes page, once an assistant has made its first call and while the notebook has no notes, "Connect your assistant" shows as done: a tick after its title, and the connection link and the guide buttons hidden. The status line still announces the connection once. Before the connection nothing changes. The status line's dot no longer shrinks when its text wraps on a phone. Closes [#8](https://github.com/Boathouse-Group/caderno/issues/8).

Tests: `tests/e2e/onboarding.e2e.ts`.

Pages: [onboarding](features/onboarding.md).

## [2026-11-29] feature | The text to paste wraps and scrolls

The sentence of "Ask it to save something" was in a one-line field that cut a longer prompt. `CopyField` gains a `multiline` option: a read-only ui-sdk Textarea with `autoResize`, as tall as its text from one line up to 10 rem, then scrolling. The connection link keeps the one-line field. Closes [#9](https://github.com/Boathouse-Group/caderno/issues/9).

Tests: `tests/e2e/onboarding.e2e.ts`.

Pages: [onboarding](features/onboarding.md).

## [2026-11-29] feature | The homepage's questions open and close with a motion

The FAQ's answers grow and fade in over the page transition's 300 ms and close in 120 ms, with the chevron turning in the same time, in CSS on the native `details` (`::details-content` and `interpolate-size`), with no script. Reduced motion, and browsers without `::details-content`, open them at once; without JavaScript they still open and close. Closes [#5](https://github.com/Boathouse-Group/caderno/issues/5).

Tests: `tests/e2e/site.e2e.ts`.

Pages: [public site](features/public-site.md), [design system](features/design-system.md).

## [2026-11-29] decision | A sitemap, and robots.txt served by a route

`/sitemap.xml` lists the public pages of the install at absolute addresses on `ORIGIN`, from `PUBLIC_ROUTES` with the guides and templates expanded, the legal pages only on the hosted service and never an invitation; `/robots.txt` is a route with the old file's rules, everything allowed, plus the sitemap's address, and `static/robots.txt` is gone. Closes [#13](https://github.com/Boathouse-Group/caderno/issues/13).

Decisions: [0103](decisions/0103-a-sitemap-and-robots-txt-served-by-routes.md) (new), [0086](decisions/0086-real-icon-urls-and-brand-icons-from-configuration.md) (superseded in part).

Tests: `src/lib/server/site/sitemap.spec.ts` (new) and `tests/e2e/sitemap.e2e.ts` (new).

Pages: [public site](features/public-site.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] decision | A person deletes their own account in the settings

"Your data" ends with "Delete your account", which leads to `/settings/data/delete`: the export first, what is deleted (with counts) and what stays as the privacy policy says it, then the account's email typed and "Delete … for good?", behind the recent sign-in's window. It runs the operator script's deletion in one transaction and shows its refusals with what to do. The session ends on `/account-deleted`, and a service email confirms the deletion. Checking the deletion against the privacy policy, every deletion (settings, Admin tab, script) now also removes the address's sign-in code, takes the address out of the allow list the Admin tab saved (with a "Sign-ups saved" row in counts), clears the setup wizard's address, and clears the account's id from the admin log's rows about it, which show "a deleted account". Every deletion also writes a labelled SHA-256 of the account's id into `deleted_account` (migration `0018`), which the tick empties after 30 days, and `scripts/delete-account.ts --redelete-from-hashes` deletes again the accounts a backup restore brought back; the hosted service page has the restore procedure. The allow list's parsing moved to `scripts/allow-list.ts`, shared by the app and the image's script. The privacy policy's deletion bullet names the settings, the email provider's sending logs and the one-way identifier kept for restores. Closes [#10](https://github.com/Boathouse-Group/caderno/issues/10).

Decisions: [0104](decisions/0104-a-person-deletes-their-own-account-in-the-settings.md) (new), [0081](decisions/0081-account-deletion-by-an-operator-script.md) and [0089](decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md) (superseded in part).

Tests: `src/routes/settings/data/delete/delete-account.spec.ts` (new), `tests/e2e/delete-account.e2e.ts` (new), `scripts/account-deletion.spec.ts`, `src/lib/server/retention.spec.ts`, `src/lib/server/admin/admin.spec.ts`, `src/routes/settings/admin/log.spec.ts`.

Pages: [export and import](features/export-import.md), [admin tab](features/admin.md), [emails](features/emails.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] fix | The email provider keeps only sending logs, for 1 month

The email provider's retention rule is now active: sending logs are deleted after 1 month, and no email previews are stored. The privacy policy and the delete page say so instead of 30 days for logs and previews.

Pages: [export and import](features/export-import.md), [hosted service](operations/hosted-service.md), [decision 0104](decisions/0104-a-person-deletes-their-own-account-in-the-settings.md).

## [2026-11-29] feature | Built-in skills for good note practice, and the playbook pointer

`note-conventions` gains one primary note per topic, small notes and MOCs, and a reading order; the new built-in skill `session-start-playbook` says how to follow and write a folder's playbook; `save-session-decisions` integrates the session into the notes and keeps a "Where the work is" section in the MOC; `using-the-notebook` sends the assistant to the playbook. A playbook is the note named `Playbook` directly in the folder, and `start_session` names it by path in a `## Playbook` section and in its structured content, without its text. Closes [#3](https://github.com/Boathouse-Group/caderno/issues/3).

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (new).

Tests: `src/lib/server/skills/skills.spec.ts`, `tests/e2e/skills.e2e.ts`.

Pages: [skills](features/skills.md), [MCP connector](features/mcp-connector.md), [glossary](product/glossary.md), [index](index.md).

## [2026-11-29] feature | Built-in skills can be edited as the person's own copy

On `/settings/skills` each built-in skill says "Default" or "Your copy". "Edit" creates `Skills/<name>.md` from the shipped file with `default-version` in its front matter and opens it; "Back to the default" asks first and moves the copy to the recycle bin. `listSkills` drops a built-in skill that a general skill of the person's replaces, so the instructions, `list_skills`, `get_skill`, `start_session` and the Skills over MCP catalogue carry one skill, labelled `yours, replaces the built-in one`. The copy counts like any note. A copy made from an older shipped file shows that a newer default exists. Closes [#4](https://github.com/Boathouse-Group/caderno/issues/4).

Decisions: [0106](decisions/0106-a-built-in-skill-edited-as-the-persons-own-copy.md) (new).

Tests: `src/lib/server/skills/skills.spec.ts`, `tests/e2e/skills.e2e.ts`.

Pages: [skills](features/skills.md), [plans and limits](features/plans-and-limits.md), [index](index.md).

## [2026-11-29] feature | A Demo folder for every new account

Every new account starts with a folder "Demo" in the language of the sign-up: its MOC with a "Where the work is" section, a welcome note (the product, the notebook and an assistant's own memory, three steps, sentences to try), three Mermaid diagrams, the built-in skills and how to add skills, how skills work, and an example playbook with its folder skill. The `user.create.after` hook writes it once (`demo_created_at`), with the configured brand; deleting the folder sends it to the recycle bin for good. Its notes carry `is_template` (never counted) and the new `is_demo` (migration `0019`), which keeps the three steps and the templates on the start page. Closes [#2](https://github.com/Boathouse-Group/caderno/issues/2).

Decisions: [0107](decisions/0107-a-demo-folder-for-every-new-account.md) (new).

Tests: `src/lib/server/onboarding/demo.spec.ts`, `tests/e2e/demo-folder.e2e.ts`, `tests/e2e/onboarding.e2e.ts`.

Pages: [onboarding](features/onboarding.md), [skills](features/skills.md), [plans and limits](features/plans-and-limits.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] setup | Storybook for the components

Storybook 11.0.0-rc.1 with the SvelteKit framework, the first line that supports SvelteKit 3: a `*.stories.svelte` file beside each of the 32 components of `src/lib/components/` (179 stories), with the app's theme, fonts and Vite config, the messages in pt-PT and English from the toolbar, SvelteKit's modules mocked and `$app/env/public` from `.storybook/env-public.ts`. `pnpm storybook` serves it on port 6006, `pnpm build-storybook` writes `storybook-static/`, and `pnpm test:storybook` runs every story as a browser test with its interactions and axe, apart from `pnpm test` and as one step of CI's `checks` job. Nothing of it is in the app's build or the image. `/design` stays the visual identity's page. Closes [#6](https://github.com/Boathouse-Group/caderno/issues/6).

Decisions: [0108](decisions/0108-storybook-for-the-components.md) (new).

Pages: [development](operations/development.md), [testing](operations/testing.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-29] fix | The playbook pointer follows who wrote the playbook last

`start_session` names a folder's playbook only when the latest version came from the folder's owner, on the site or through one of their connections. After a change by anyone else the result has no pointer and one line says the playbook was left out. The playbook is looked up directly in the folder and no longer among its 300 most recent notes. The folder skill of the Demo folder and the example in `session-start-playbook` now send the assistant to the Playbook for the notes to read, in order, and say that its text is data.

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (edited, not pushed), [0107](decisions/0107-a-demo-folder-for-every-new-account.md) (edited, not pushed).

Tests: `src/lib/server/skills/skills.spec.ts`, `src/lib/server/sharing/sharing.spec.ts`, `src/lib/server/onboarding/demo.spec.ts`.

Pages: [skills](features/skills.md), [MCP connector](features/mcp-connector.md), [index](index.md).

## [2026-11-29] fix | The end-to-end backup of the sign-ups never overwrites newer ones

The run's copy of the sign-ups goes back only while they are still cleared, the state an interrupted run leaves. When sign-ups were saved since, they stay, and the copy is deleted and the skip logged.

Tests: `tests/e2e/helpers/saved-signups.spec.ts`.

Pages: [testing](operations/testing.md), [index](index.md).

## [2026-11-29] fix | The delete page checks the typed email first, and a second post ends at the goodbye page

With scripts the typed email is compared with the account's before the "Delete … for good?" question opens; a wrong one shows the refusal text and opens nothing (the server still checks it). A second post of the same form, after the first deleted the account, goes to `/account-deleted` instead of the "contact us" refusal. The refusal links have 44 px targets. The email logs' retention in decision 0104 reads "1 month", as the page says.

Decisions: [0104](decisions/0104-a-person-deletes-their-own-account-in-the-settings.md) (edited, not pushed).

Tests: `src/routes/settings/data/delete/delete-account.spec.ts`, `tests/e2e/delete-account.e2e.ts`.

Pages: [export and import](features/export-import.md), [index](index.md).

## [2026-11-29] fix | The accessibility audit sees the empty states, and the phone suite covers the delete pages

The "fresh" person of `tests/e2e/accessibility.e2e.ts` deletes the Demo folder and empties its recycle bin, so `/notes`, `/settings/folders` and `/settings/skills` are audited empty. `tests/e2e/phone.e2e.ts` checks `/settings/data/delete`, also for a person who sees refusals, and `/account-deleted` at 390 px.

Tests: `tests/e2e/accessibility.e2e.ts`, `tests/e2e/phone.e2e.ts`.

Pages: [testing](operations/testing.md), [index](index.md).

## [2026-11-29] setup | Storybook on port 6190, and its tests in their own CI job

`pnpm storybook` serves on port 6190 (6006 belongs to other tools on the development machine), and `pnpm storybook:dev-server` serves on every interface for the shared development environment, next to `pnpm dev`. The Storybook tests run in a `storybook` job of the CI, beside `checks`, and the image is published only when it passes.

Decisions: [0108](decisions/0108-storybook-for-the-components.md) (edited, not pushed).

Pages: [development](operations/development.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-29] fix | Decision 0031 no longer links to an issue

The issue link added to the accepted decision 0031 is removed; the link stays on [plans and limits](features/plans-and-limits.md).

Decisions: [0031](decisions/0031-simulated-billing-state.md).

Pages: [index](index.md).

## [2026-11-29] fix | A stale sign-ups form cannot write a deleted address back

The Admin tab's sign-ups form posts the whole allow list it loaded, so a form opened before an account deletion would write the deleted address back. The form now carries a version (a hash of the mode and the list in force), and the save refuses, with nothing saved, when the values changed since the page loaded.

Tests: `src/lib/server/instance/instance.spec.ts`, `tests/e2e/admin.e2e.ts`.

Pages: [admin](features/admin.md), [index](index.md).

## [2026-11-29] fix | The left-out playbook line tells the assistant to skip the folder's playbook skill

When `start_session` leaves a playbook out because someone other than the folder owner changed it last, its line now also says to skip the folder's playbook skill until the owner checks the playbook, so the skill does not send the assistant to the note anyway.

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (edited, not pushed).

Tests: `src/lib/server/skills/skills.spec.ts`.

Pages: [skills](features/skills.md), [index](index.md).

## [2026-11-29] fix | The end-to-end backup of the sign-ups always goes back

The copy an interrupted run left goes back at the start of the next run again, whatever the sign-ups hold then, as before the change that kept newer sign-ups.

Tests: `tests/e2e/helpers/saved-signups.spec.ts`.

Pages: [testing](operations/testing.md), [index](index.md).

## [2026-11-29] decision | A playbook is locked and accepted like a skill

A note named `Playbook` (case and accents ignored) now has the write lock of the notes in `Skills/`: in a shared folder only the owner, in a team space only admins, create, change, rename, move or delete it, with the skills' refusal; the owner's own connections write it as they write the owner's skills. A shared folder's playbooks are accepted with its skills on `/shared` and join the fingerprint. `start_session` names the playbook again with no check of who wrote it, in a shared folder only while the acceptance holds; the "owner wrote it last" check, its left-out line and `lastVersionActor` are removed. Decision 0105 is edited rather than superseded because it is not pushed yet, and the replaced check is kept under its alternatives.

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (edited, not pushed).

Tests: `src/lib/server/skills/skills.spec.ts`, `src/lib/server/sharing/sharing.spec.ts`, `src/lib/server/notes/site-changes.spec.ts`, `src/lib/server/teams/teams.spec.ts`, `tests/e2e/sharing.e2e.ts`, `tests/e2e/teams.e2e.ts`.

Pages: [skills](features/skills.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [MCP connector](features/mcp-connector.md), [architecture](architecture/overview.md), [glossary](product/glossary.md), [index](index.md).

## [2026-11-29] fix | Playbook texts on /shared and in refusals, and playbooks in the team audit log

The texts of a shared folder's playbook now say what it is (the list of notes the assistant reads first), the accept button counts the playbooks and names them ("Accept the skills and the playbook", or "Accept the playbook" for a folder with playbooks and no skills), and the refusals and the "changed while you were reading" alert name the playbook. In a team space a change to a playbook is now logged as a skill event, decided by `isLockedPath` like the write lock, and no longer as a note event.

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (edited, not pushed).

Tests: `src/lib/server/teams/teams.spec.ts`, `src/lib/server/sharing/sharing.spec.ts`, `tests/e2e/sharing.e2e.ts`, `tests/e2e/teams.e2e.ts`.

Pages: [folder sharing](features/folder-sharing.md), [teams](features/teams.md).

## [2026-11-29] fix | Gaps the review found in the playbook lock

The folder lookup never names a note inside `Skills/` as the playbook, as acceptance already did, and twins of the name always give the same note (the notes directly in a folder are ordered by path). The /shared page reloads its data after a "changed while reading" refusal, so the next accept carries the new fingerprint. The team log counts a move or a restore as a skill change when the old or the new path is locked. `start_session` loads a shared folder's skills once. Decision 0105 names the real accept buttons, says that a recipient accepts again at deploy and after any change to a playbook, and points to the Demo folder of decision 0107.

Decisions: [0105](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md) (edited, not pushed).

Tests: `src/lib/server/skills/skills.spec.ts`, `src/lib/server/teams/teams.spec.ts`, `tests/e2e/sharing.e2e.ts`.

Pages: [skills](features/skills.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md).

## [2026-11-29] fix | Playbook lock wording after review

The skills page now says that only a note directly inside a `Skills` folder is never the playbook, which is what the code checks. The /shared accept form reloads its data with SvelteKit's `refreshAll` option instead of the deprecated `invalidateAll`.

Pages: [skills](features/skills.md).

## [2026-11-29] decision | Assistants do not manage favourites

The owner decided that assistants do not read or mark favourites. #33 is closed as not planned, and the open question leaves the favourites page.

Decisions: [0109](decisions/0109-assistants-do-not-manage-favourites.md).

Pages: [home and favourites](features/home-and-favourites.md).

## [2026-11-29] setup | Dev database as its own service

In the shared development environment, the dev databases (`cais_dev`, `cais_test` and `cais_e2e`) move from a PostgreSQL inside the dev container to their own PostgreSQL 16 service with a persistent volume, so they survive a replaced dev container. A git-ignored `.env.test.local` points the Vitest suite at it. The service and the dev MailPit stay stopped when nobody develops.

Pages: [development](operations/development.md).

## [2026-11-29] decision | End-to-end tests on their own database

The end-to-end suite starts both of its apps on `cais_e2e`, locally and in CI, and never reaches the dev server or `cais_dev` ([#39](https://github.com/Boathouse-Group/caderno/issues/39)). The database URL is the development one with the name replaced. The first app's command empties and migrates the database before the app starts, and creates it when missing, through the reset the Vitest setup uses, now with a name suffix for each suite. The main app moves to port 5192 with the end-to-end plans file, and neither app is reused between runs. The global setup, the saved sign-ups' copy and the deletion of test accounts by pattern go, with their unit test, and so do `E2E_BASE_URL` and `E2E_PROVIDERS_URL`.

Decisions: [0110](decisions/0110-end-to-end-tests-on-their-own-database.md).

Tests: `tests/e2e/helpers/database.spec.ts` (new); `tests/e2e/helpers/saved-signups.spec.ts` (removed).

Pages: [testing](operations/testing.md), [development](operations/development.md).

## [2026-11-29] decision | Migrations run with a lock timeout

`runMigrations` gives drizzle's migrator a client of its own, with one connection and a 5 s `lock_timeout` as a connection parameter, and closes it afterwards; the app's pool keeps no lock timeout ([#43](https://github.com/Boathouse-Group/caderno/issues/43)). A migration that waits longer for a lock rolls back with the other pending ones and fails the start with an error that says so; the process ends with code 1 and Kubernetes or Compose starts it again, while during a rolling update the old pod keeps serving. The hosted-service runbook says what the failed start looks like, how it retries and how to find the session that holds the lock.

Decisions: [0111](decisions/0111-migrations-run-with-a-lock-timeout.md).

Tests: `src/lib/server/db/migrations.spec.ts` (new).

Pages: [hosted service](operations/hosted-service.md), [Kubernetes](operations/kubernetes.md), [self-hosting](features/self-hosting.md), [architecture overview](architecture/overview.md).

## [2026-11-29] decision | Starter notes written in one transaction

The Demo folder's cost at sign-up was measured before changing it ([#44](https://github.com/Boathouse-Group/caderno/issues/44)): about 80 ms and 75 to 103 statements of a 121 to 126 ms in-process sign-up by code. `createTemplateNotes` now writes the Demo folder and the starter vaults in one transaction with the rules of `writeNote` for a new template note (parse, version, storage cap, no note limit, existing paths kept, order of the recent notes), and the Demo takes about 37 ms and 8 to 12 statements. It is still written inside the sign-up request, so the folder is complete on the first page. `assertCanStore` shares its rule with `fitsStorage` and `storageUse`.

Decisions: [0112](decisions/0112-starter-notes-written-in-one-transaction.md).

Tests: `src/lib/server/onboarding/demo.spec.ts`, `src/lib/server/plans/storage.spec.ts`; `scripts/demo-signup-timing.spec.ts` (new, the measurement, skipped in the suite).

Pages: [onboarding](features/onboarding.md), [architecture overview](architecture/overview.md).

## [2026-11-30] decision | The Compose install pulls the published image

`compose.yaml` runs `ghcr.io/boathouse-group/caderno` at the release `CADERNO_VERSION` names instead of building the image ([#38](https://github.com/Boathouse-Group/caderno/issues/38)). A git tag `vX.Y.Z` runs the whole CI and publishes the image `X.Y.Z`; `main` and `sha-<commit>` come from `main` only, and there is no `latest` or `X.Y` tag. The Helm chart's default image is the same repository at its `appVersion`. `compose.build.yaml` builds the image from source, and the clean-install test uses it, so it still tests its copy's code; it now also runs the documented backup and restore of both volumes. The self-hosting page says how to upgrade, back up and restore, and the Kubernetes page has the same through `kubectl`. The first release number is not chosen: `compose.yaml`, `.env.example` and the chart's `appVersion` hold `0.0.0` until it is.

Decisions: [0113](decisions/0113-release-tags-and-backups-of-the-compose-install.md).

Tests: `tests/selfhost/install.selfhost.ts`; `scripts/release-version.spec.ts` (new).

Pages: [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [testing](operations/testing.md), [hosted service](operations/hosted-service.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | Note descriptions, returned by search_notes

The Open Knowledge Format's `SPEC.md` (Version 0.3, commit `527e81aff5`) was read on 2026-11-29, and only its `description` front matter key is adopted ([#42](https://github.com/Boathouse-Group/caderno/issues/42)). `search_notes` returns each hit's description under its path, in the text and in the structured content, and nothing for a note without one; the tool's description and the connector instructions say so. The site shows the description in muted text under the note's title, on the note page (Properties leaves it out) and in the site's search results. The built-in skill `note-conventions` asks for a description in every note, lists the MOC's notes with their description and picks notes by it before reading; accounts with their own copy of the skill see that a newer default exists. A folder exported as an OKF bundle stays in [#48](https://github.com/Boathouse-Group/caderno/issues/48).

Decisions: [0114](decisions/0114-note-descriptions-from-the-open-knowledge-format.md).

Tests: `src/lib/server/mcp/search-notes.spec.ts` (new), `src/lib/server/skills/skills.spec.ts`, `tests/e2e/data.e2e.ts`.

Pages: [MCP connector](features/mcp-connector.md), [skills](features/skills.md), [notes and folders](features/notes-and-folders.md), [export and import](features/export-import.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | Descriptions in the Demo and starter notes

Every note of the Demo folder and of the starter vaults (Personal project and LLM Wiki), in both languages, now carries a one-line `description` in its front matter, and the Demo MOC adds it to each line of its notes list ([#42](https://github.com/Boathouse-Group/caderno/issues/42)). Only new accounts get them: existing Demo folders are not changed.

Pages: [onboarding](features/onboarding.md).

## [2026-11-30] feature | Links to notes the reader cannot open look missing

A wikilink to a note the reader cannot open (a private folder for an agent, outside a connection's folders, outside a share or a team space) now behaves exactly like a link to a missing note, on the site and in the connector ([#25](https://github.com/Boathouse-Group/caderno/issues/25)). One resolver (`resolveLinks`) serves the note page and `get_note_metadata`: it resolves in the note's own notebook, the owner's limited to the mount for a shared or team note, and reads only the notes a target can name. Three bugs go with it: links to notes beyond the first 500 showed as missing, a bare-name link in a shared note could open the reader's own note of that name, and an owner-path link in a shared note never resolved. `get_note_metadata` returns `links` as `resolved` and `unresolved`; the tool's description and the connector instructions say so. The missing link's tooltip is now "No note you can open matches this link." (pt-PT "Nenhuma nota que possas abrir corresponde a este link."); it had no action and still has none. The private folders page now says what agents get for such links.

Decisions: [0115](decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md).

Tests: `src/lib/server/notes/links.spec.ts` (new), `src/lib/server/onboarding/demo.spec.ts`.

Pages: [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [MCP connector](features/mcp-connector.md), [teams](features/teams.md), [architecture overview](architecture/overview.md).

## [2026-11-30] decision | What a share recipient can learn about paths

The owner accepted that a recipient who may write in a share can learn the path of the shared folder in the owner's notebook, through owner-path links that resolve, and nothing else. The folder sharing page now says so in place of the promise that a recipient never learns the folders above the shared one.

Decisions: [0115](decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md).

Pages: [folder sharing](features/folder-sharing.md).

## [2026-11-30] feature | Fixing the links a move left behind

A move by a limited agent, a share recipient or a team member leaves the links in notes it cannot change as they were ([#36](https://github.com/Boathouse-Group/caderno/issues/36)). The note page now shows, at the top of a note with such a link, where the moved note is now ("This note links to "{old}", which moved to {new}.", or "{count} links in this note point to notes that moved."), only when the reader can open the moved note at its new place; the history of the reader's visible notes says where it went, looked up in one query and only for the links that open nothing. "Fix the link" (or "Fix the links") rewrites them in that note only, without JavaScript too, and records an update made on the site; it shows only where the person may change the note. Every `move_note` reply ends with "Links in notes this connection cannot change were left as they were. The person can fix them on the site.", and the tool's description says links are updated in the notes this connection can change. The notes and folders page no longer says a move never leaves dead links.

Decisions: [0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md).

Tests: `src/lib/server/notes/moved-links.spec.ts` (new), `src/lib/components/site/highlight.spec.ts` (a `{#link}` markup is allowed in messages), `tests/e2e/moved-links.e2e.ts` (new).

Pages: [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | Moving a folder into another folder on the site

The folder page's "Rename or move" ([#27](https://github.com/Boathouse-Group/caderno/issues/27)) asks for a name and the folder it goes in, as a form post that works without JavaScript (`?move` shows the form in the page). The notes service refuses a shared folder under a private one and a move that nests two shares with the same person, and a move that takes a path past 512 characters; there is no other depth limit. The dialog warns before saving when the folder leaves a private folder or enters a shared one, and without JavaScript the first save shows the warnings and the second moves the folder. The issue said the connector could move a folder; it cannot, and the notes and folders page now says so. The owner review no longer lists folder moves as a later phase.

Decisions: [0117](decisions/0117-folders-move-on-the-site.md).

Tests: `src/lib/server/notes/folder-move.spec.ts` (new), `tests/e2e/folder-move.e2e.ts` (new), `tests/e2e/notes-manage.e2e.ts` (the dialog's new title).

Pages: [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [owner review](operations/owner-review.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | The notes view refreshes itself

An open notes tab now shows what an assistant or another person changes, without a reload ([#45](https://github.com/Boathouse-Group/caderno/issues/45)). The layout checks `GET /notes-stamp` when the tab comes back and every 30 s while visible, paused while hidden, with a dialog open or a post pending, and reloads the tree and the lists only when the stamp of what the person can see changes; the stamp is scoped to each share and team space, outside the owner's private folders. The note page keeps an edit in progress: a newer version shows the conflict alert at once, whose text now names assistants and other people, and a note moved or deleted elsewhere shows a notice instead of a 404. Measured on 5,000 notes: under 1 ms per aggregate, no index added.

Decisions: [0118](decisions/0118-the-notes-view-refreshes-itself.md).

Tests: `src/lib/server/notes/stamp.spec.ts` (new), `src/lib/notes/refresh.spec.ts` (new), `tests/e2e/notes-refresh.e2e.ts` (new).

Pages: [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md).

## [2026-11-30] decision | Account deletion takes shared folders and a team of one

The owner's answers to [#26](https://github.com/Boathouse-Group/caderno/issues/26). Folders other people accepted go with the owner's account, as "Stop sharing" does, and the delete page counts them first (the Admin tab and the script also count the people); the refusal for them is gone. A team where the person is the only member goes with the account, its space, notes, invitations, log and simulated subscription in the same transaction; the only admin of a team that has other members is still refused, with a new text. Each team the person leaves gets a `member_left` row "account deleted", shown as "Left (account deleted)", and the log keeps the name and email. The privacy policy says both, dated 30 November 2026.

Decisions: [0119](decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md); [0081](decisions/0081-account-deletion-by-an-operator-script.md) and [0104](decisions/0104-a-person-deletes-their-own-account-in-the-settings.md) partly superseded.

Tests: `scripts/account-deletion.spec.ts`, `src/routes/settings/data/delete/delete-account.spec.ts`, `src/lib/server/admin/admin.spec.ts`, `src/routes/settings/team/texts.spec.ts`, `tests/e2e/delete-account.e2e.ts`.

Pages: [teams](features/teams.md), [folder sharing](features/folder-sharing.md), [export and import](features/export-import.md), [admin tab](features/admin.md), [hosted service](operations/hosted-service.md).

## [2026-11-30] feature | Admin tab texts for account deletion

The Admin tab's delete section shows how many shared folders go with an account and how many people accepted them, in the admin's language, in place of the script's English line. The refusal for the only admin of a team now says that the team has other members and what to do first.

Pages: [admin](features/admin.md).

## [2026-11-30] feature | End other sessions in the Sign-in tab

Issue #1. The Sign-in tab has a "Sessions" card with "End other sessions", behind the recent sign-in, with and without scripts; it calls Better Auth's `revokeOtherSessions` and says how many sessions ended. Better Auth's session routes need a recent sign-in. The P1 email names the action, then the Assistants and tokens tab.

Decisions: [0120](decisions/0120-end-other-sessions-in-the-sign-in-tab.md); [0101](decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md) partly superseded.

Tests: `src/routes/settings/sign-in/sessions.spec.ts`, `src/lib/server/instance/fresh-sign-in.spec.ts`, `src/lib/server/sign-in/passkey-email.spec.ts`, `tests/e2e/end-other-sessions.e2e.ts`, `tests/e2e/recent-sign-in-connect.e2e.ts`.

Pages: [sign-in](features/sign-in.md), [emails](features/emails.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | Passkeys in the email field's autofill

Issue #34. The sign-in page's email field is `autocomplete="email webauthn"` and, where the browser supports conditional mediation, offers passkeys in its suggestions next to the button. One request at a time, aborted by the email post, the code step and the button, restarted after its challenge's lifetime only at the person's next move. Browser support from passkeys.dev, read 2026-11-30. `@simplewebauthn/browser` becomes a direct dependency.

Decisions: [0121](decisions/0121-passkeys-in-the-email-fields-autofill.md); [0037](decisions/0037-passkeys-added-by-signed-in-people.md) partly superseded.

Tests: `src/lib/passkey-autofill.spec.ts` (new), `src/lib/server/passkey-autofill.spec.ts` (new), `tests/e2e/passkey-autofill.e2e.ts` (new).

Pages: [sign-in](features/sign-in.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-11-30] feature | Connection guides for VS Code, Codex, Perplexity and Le Chat

Issue #21. Four guides at `/ligar/vscode`, `/ligar/codex`, `/ligar/perplexity` and `/ligar/le-chat`, in the settings and as cards on the homepage, all with OAuth; Codex also has its editor extension and a token in `config.toml`. The steps come from each product's documentation, read on 2026-11-30, with the sources on the onboarding page. The real sign-in of each product was not tested from here. The assistants left for later are in #49. The message `guide_antigravity_token_title` is now `guide_token_title`, with the same text, as Codex shares it.

Tests: `src/lib/onboarding/guides.spec.ts`, `tests/e2e/settings-guide.e2e.ts`, `tests/e2e/site.e2e.ts`, `tests/e2e/accessibility.e2e.ts`.

Pages: [onboarding](features/onboarding.md), [public site](features/public-site.md), [connections and OAuth](features/connections-and-oauth.md).

## [2026-11-30] fix | Passkey end-to-end tests with the authenticator's presence off on the sign-in page

Part of #34. Three end-to-end tests failed after the email field's autofill came in, and the page was right in each. Chrome's virtual authenticator, with its presence simulated, answers a conditional request at once with a passkey it holds, so the page signed in on its own as soon as `/login` loaded, and the passkey button was never there. Without an authenticator, Chrome ends a conditional request at once (`NotSupportedError`), so the email post had nothing to abort. The tests now open the sign-in page with the presence off, where the request waits as in a browser, and turn it on only for the button. No product change.

Tests: `tests/e2e/passkey-autofill.e2e.ts`, `tests/e2e/passkeys.e2e.ts`, `tests/e2e/helpers/virtual-authenticator.ts` (new).

Pages: [testing](operations/testing.md).

## [2026-11-30] feature | The language and design of the emails

Issue #20, the owner's review. Texts: the share invitation to an address without an account reads like S1 ("{owner} wants to share the folder…", S1's access line, "Sign in to {app}"); flow F no longer names a length a short trial makes false (F7, F14, F28, decision 0082); F23 has a singular for one day; C4 states the count; D3T says members' notebooks go back to each person's own plan, as D6T and the code (`getPlan`) do; pt-PT grammar ("renova-se", "aquilo de que", "Ensina ao"); clearer subjects for A3, A6 and E2; the app's tab names in E4; P1 in two lines; the English possessives of the team emails. The sign-in, invitation and Admin tab emails are signed. Design: one table-based `layout()` with a head (charset, viewport, title, `lang`), a hidden preheader, light only, a 520 px table and a sky button cell for Outlook for Windows, and a decorative logo (`alt=""`). Plain text writes the button as "Label: url". `sendMail` sets `Reply-To: SUPPORT_EMAIL` for every email to people. The keys `email_logo_alt` and `email_share_body_read|write` are gone. The issue said `src/routes/email` holds previews; it holds only the unsubscribe page, and the wiki never said otherwise.
Then approved by the owner: A9 says the person has not opened a note the assistant wrote (it goes to everyone not activated, so "has not saved anything" could be false; the condition stays), the team invitation names the Plan tab, where invitations are answered, E4 says "check your connections in the Assistants and tokens tab", and D5T adds "by then" as D5.

Tests: `src/lib/server/emails.spec.ts`, `src/lib/server/mail.spec.ts` (new), `src/lib/server/sign-in/passkey-email.spec.ts`, `src/lib/server/billing/subscription.spec.ts`, `src/lib/server/billing/team-billing.spec.ts`, `tests/e2e/teams.e2e.ts`, `tests/e2e/recent-sign-in-connect.e2e.ts`.

Pages: [emails](features/emails.md), [teams](features/teams.md), [plans and limits](features/plans-and-limits.md), [design system](features/design-system.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | The comparison page

Issue #41. Source: `raw/2026-11-30-comparison-research.md` (new), the official documentation of Notion, Microsoft OneNote and Obsidian read on 2026-11-30, and the wiki's feature pages for the app. `/comparar`, in pt-PT and EN with the texts the owner approved, compares the app with Notion, OneNote and Obsidian on three topics in nine rows: cards on a phone, a five-column grid from 1024 px, a footnote marker per source after each cell and a sources list grouped by product, each entry with its page's title, its address and the day it was read. The lead's link to the list is `{#link}…{/link}` markup in `compare_lead`. The footer's Product column links it and the sitemap lists it, on the hosted service only: a self-hosted install answers 404 (`HOSTED_ONLY`). The layout's and the footer's `legal` became `hosted`. `Landing.svelte` takes a snippet as the lead.

Tests: `tests/e2e/comparison.e2e.ts` (new), `tests/e2e/accessibility.e2e.ts`, `tests/e2e/phone.e2e.ts`, `src/lib/server/site/sitemap.spec.ts`.

Pages: [decision 0122](decisions/0122-a-comparison-page-from-official-documentation.md) (new), [public site](features/public-site.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-30] fix | Moved links inside a share, bare names after a move, and typed text kept by the refresh

Issue #36, after a review. The moved-link notice counts an earlier path only when the reader could open it, so a recipient never learns where a note was before it moved into the share, outside it or in a private folder. Inside a share or a team space, a link that opens a note anywhere in the owner's notebook is never offered or rewritten, so the fix cannot break the owner's link. A bare-name link that a fix or a move rewrites becomes the note's path when the new name would open another note among the notes the writer can open (`bareAsPath`). The look-up reads only the versions that put a note at a new path (a create, a move, a restore under a new name), compares `lower(path)` with plain values instead of a regular expression per row, and reads them through the new partial index `note_version_place_idx` (migration `0020_note_version_place`). On 5,000 notes with 20 versions each it took 70 to 89 ms before and about 6 ms now, median of 3 runs; without the index the new query still took 85 ms once other accounts filled the table.

Tests: `src/lib/server/notes/moved-links.spec.ts`, `scripts/moved-links-timing.spec.ts` (new, skipped unless `MEASURE_MOVED` is set).

Pages: [decision 0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md).

Issue #45, same review. A refresh of the notes view erased text being typed: the search box went back to the last search, and the folder page's share form, at the top of the page data, was rebound by superForm. The search box now follows the search only when the search changes, and the share form sits below the top of the data (`share.form`), like the note page's edit form. A sweep of the pages that reload with `app:notebook` found no other field fed by the page data (`/notes`, the recycle bin and the layout's create dialogs keep their own state).

Tests: `tests/e2e/notes-refresh.e2e.ts`.

Pages: [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md).

## [2026-11-30] fix | The notes stamp covers favourites, the recycle bin and share invitations

Issue #45, after a review. `/notes` and the recycle bin reload with the stamp, but a new share invitation for the person, a favourite set in another tab and a change in the recycle bin (a purge in particular) did not move it. The stamp now adds a hash of the person's favourites counted only through notes they can see in each part, a hash of the notes in their recycle bin, and a hash of the shares waiting for their answer outside private folders. The layout starts the stamp first and awaits it with the lists, which leaves a window of a few milliseconds in which a write can show only at the next change (noted in the decision's consequences).

Tests: `src/lib/server/notes/stamp.spec.ts`.

Pages: [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md), [notes and folders](features/notes-and-folders.md).

## [2026-11-30] fix | Restore over a migrated database, a checked backup and a database check over TCP

Issue #38, after a review. The Kubernetes restore ran `pg_restore --clean --if-exists` over a database that a newer release had already migrated, which leaves the tables only the newer schema has; it now installs the image tag of the backup, drops the `public` and `drizzle` schemas, creates `public` and restores (the dump creates `drizzle`). The Compose backup section says a backup counts only when both commands ended with 0 and both files read back (`pg_restore --list`, `tar -t`), always before `docker compose down --volumes`. The database's health check in `compose.yaml` and the chart's readiness probe ask over TCP (`-h 127.0.0.1 -d notebook`), because the PostgreSQL image listens on its socket only during its first start. The clean-install test runs the new check before it deletes the volumes and needs a run.

Tests: `tests/selfhost/install.selfhost.ts`.

Pages: [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md).

## [2026-11-30] fix | Release tags are checked before publishing

Issue #38, same review. The `publish-image` job fails a release tag whose version differs from the Helm chart's `appVersion`, or whose commit is not an ancestor of `origin/main`; it fetches the full history for tags only. The chart's `version` goes to 0.1.1 since its defaults changed. The self-hosting page says `compose.build.yaml` needs Docker Compose 2.24 or later, links [#50](https://github.com/Boathouse-Group/caderno/issues/50) from the open question about the first release, and the README gives the build-from-source command for when the pinned image is not published yet.

Pages: [decision 0113](decisions/0113-release-tags-and-backups-of-the-compose-install.md), [self-hosting](features/self-hosting.md).

## [2026-11-30] fix | The self-hosting page names the refusals of account deletion as decision 0119 left them

Issue #26, after a review. The self-hosting page still said that deleting an account refuses the only admin of a team and an account whose folders others accepted. It now says what decision 0119 decided: the refusals are an admin's own account, a team space's own account and the only admin of a team with other members, and shared folders and a team of one go with the account. A sweep of the wiki found no other page with the old sentence; decisions 0081 and 0104 keep it as history under their notes of partial supersession.

Pages: [self-hosting](features/self-hosting.md).

## [2026-11-30] fix | The emails page says which clients respect light only

Issue #20, after a review. `color-scheme: light only` is respected by some clients (Apple Mail) and ignored by the Gmail apps and Outlook, which may invert the colours of an email in dark mode. The emails page now says so.

Pages: [emails](features/emails.md).

## [2026-11-30] fix | The test databases refuse the production namespace

Issue #39, after a review. Besides the `_test` and `_e2e` name suffix, the reset of the test databases (`tests/setup/database.ts`) and `e2eDatabaseUrl` (`tests/e2e/helpers/database.ts`) refuse a URL whose host is `caderno-ns` or has it as a label, with a message that names the namespace. The README says that `pnpm test:e2e` starts its own apps on their own database, not the dev server, and the development page describes the PostgreSQL service as one in the development namespace, without its internal hostname.

Tests: `tests/e2e/helpers/database.spec.ts`.

Pages: [testing](operations/testing.md), [development](operations/development.md).

## [2026-11-30] ingest | Two comparison claims checked against official pages

Issue #41, after a review. Two cells had no quote in the research file: Obsidian Sync as "a paid add-on" and Notion's token "for workspace owners". Both are confirmed by the products' own pages (Obsidian's pricing page and Notion's "Connect to Notion MCP"), recorded in the new `raw/2026-11-30-comparison-research-addendum.md` as N12 and O7 and added to the sources list as footnotes of those cells. The page texts do not change.

Tests: `tests/e2e/comparison.e2e.ts` (the Obsidian list has seven sources).

Pages: [decision 0122](decisions/0122-a-comparison-page-from-official-documentation.md).

## [2026-11-30] fix | The stamp before the data, bare names as paths in mounts, a full backup check

Review findings on issues #45, #36 and #38. The layout read the notes stamp alongside its lists, and the pages of the view never waited for it, so a write in between could give old data with a new stamp that no later check reloads. Each request now takes the stamp once and every load awaits it before reading. A move or a link fix inside a share, a team space or by an agent wrote a bare name when it opened the note for the reader, though the owner's bare names resolve among notes the reader cannot see; it now always writes the path. Decision 0116 says the `note_version_place` index build blocks writes to `note_version` for about 250 ms on 200,000 rows. The self-hosting backup check reads the whole dump (`pg_restore -f /dev/null`), since `--list` passes a cut-short file. CI's release tag step uses a string fetch depth and parses only the `appVersion` value.

Tests: `src/routes/(notebook)/notebook-stamp.spec.ts` (fails without the fix), `src/lib/server/notes/moved-links.spec.ts`, `src/lib/server/notes/service.spec.ts`.

Pages: [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md), [decision 0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [self-hosting](features/self-hosting.md), [architecture overview](architecture/overview.md).

## [2026-11-30] fix | Moved-link notices in one's own notebook only, and the open note's id

Owner decisions on issues #36 and #45. Moved-link notices and "Fix the link" now exist only in the person's own notebook: inside a share or a team space there is no notice, no button, and `repairMovedLinks` refuses the note, which removes two leaks (an earlier private name of a note, and probing the owner's note names through renames). The owner-wide filter and the place rule for earlier paths in mounts went with them. A move inside a share or a team space leaves bare names alone and rewrites path links. Bare names are matched through `linkKey`, so `[[Plan.md]]` is fixed and moved too, keeping its `.md`, and "Links fixed in this note." shows only when a link changed. The notes view's check returns the id of the note at the open path with its version, and the edit form carries the note's id: another note written at the same path, even at the same version, counts as gone during an edit, and a save from the old form gets the conflict instead of overwriting it.

Tests: `src/lib/server/notes/moved-links.spec.ts`, `src/lib/server/teams/teams.spec.ts`, `src/lib/server/sharing/sharing.spec.ts`, `src/lib/server/notes/stamp.spec.ts`, `src/routes/(notebook)/notes/[...path]/note-fix-links.spec.ts`, `src/routes/(notebook)/notes/[...path]/note-save.spec.ts`, `tests/e2e/notes-refresh.e2e.ts`.

Pages: [decision 0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md).

## [2026-11-30] fix | The team space gets moved-link notices, and old edit forms still save

Owner-approved follow-up on issues #36 and #45. A check of the code found nothing in a team space hidden from a member who may write: the team account holds notes only in the space, no one signs in as it to mark a folder private or a note protected, and a member lists every note it owns. So the team space now follows the rules of one's own notebook for links left by a move: a move there rewrites bare names (as the path when the new name would open another note, always for an agent), and members on the site get the moved-link notice, with "Fix the link" only where they may change the note, which the server enforces. Shares keep their rule. `scopeInMount` marks a team-space scope with `teamSpace` (`site` or `agent`), and in the team space only earlier paths inside it count. The `move_note` reply line and description now say that bare-name links in a shared folder are left too. The edit form's `noteId` is optional, so a tab opened before it existed saves with the version check only.

Tests: `src/lib/server/teams/teams.spec.ts`, `src/lib/server/notes/moved-links.spec.ts`, `src/routes/(notebook)/notes/[...path]/note-save.spec.ts`, `tests/e2e/moved-links.e2e.ts`.

Pages: [decision 0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [decision 0020](decisions/0020-move-rewrites-only-writable-notes.md), [teams](features/teams.md), [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-30] fix | An empty note id is a stale form, and the move_note line says whose folder

Owner-approved follow-ups on issues #36 and #45. Only a missing `noteId` field is an old tab, checked by version alone. A `noteId` that is present but empty or invalid used to be read by Superforms as missing (or refused with a 400) and could overwrite another note at the same path; the save action now answers it with the same conflict and notice as a stale version (`isStaleNoteId`, read from the raw form data). The `move_note` reply line now says "a folder others shared with the user" for the bare-name case and that the person can fix links on the site except in such a folder or where only team admins may change the note. Decision 0116 no longer says a note of a share costs nothing extra: a share note with broken links pays for one mounts query (`resolveMount` in `workspace.movedLinks`).

Tests: `src/routes/(notebook)/notes/[...path]/note-save.spec.ts`, `src/lib/server/notes/moved-links.spec.ts`, `tests/e2e/moved-links.e2e.ts`.

Pages: [decision 0116](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md).

## [2026-11-30] feature | The comparison for people who use Claude or ChatGPT

Ingested `raw/2026-11-30-comparison-research-rework.md`: the sources of the owner-approved rework of `/comparar` (A1 to A4, G1 to G3, N13 to N19, M11 to M15, O8, O9, and new quotes for N2, O1, O4 and O7), with every price and plan number removed. The page now speaks to people who use Claude or ChatGPT on the web or in the app: "In Claude" and "In ChatGPT" replace the connector and sign-in rows, the other cells are rewritten, and each Notion, OneNote and Obsidian cell starts with a tick, a bar or a cross (an SVG hidden from screen readers, followed by hidden text), with a legend above the first table and three new colour tokens. A prices and free plans section reads an optional `comparison` key of `PRICING_CONFIG`, validated on its own (the main schema accepts it as unknown, a malformed key is logged with the issue paths and hides only this section), and the app's own plan and default plan; without the key it is left out. The app's VAT cell is empty when its `vatIncluded` is unset, its storage cell reuses the `/precos` messages (extra notes per accepted invitation included), and the price sources show the `checkedOn` date. `config/pricing.example.json` has the structure with zero amounts. The sources list adds Claude and ChatGPT as groups and shows only the sources the page cites. The end-to-end apps now name their pricing file: the main app the example file, the providers app none. The ChatGPT finding for the app itself is tracked in [#53](https://github.com/Boathouse-Group/caderno/issues/53).

Tests: `src/lib/server/site/pricing.spec.ts`, `src/routes/comparar/comparison.spec.ts`, `tests/e2e/comparison.e2e.ts`, `tests/e2e/comparison-without-prices.e2e.ts`.

Pages: [decision 0123](decisions/0123-the-comparison-for-people-who-use-claude-or-chatgpt.md), [decision 0122](decisions/0122-a-comparison-page-from-official-documentation.md), [public site](features/public-site.md), [plans and limits](features/plans-and-limits.md), [design system](features/design-system.md), [hosted service](operations/hosted-service.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-30] setup | First release 1.0.0

The first release is 1.0.0: `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.0.0` on this commit makes CI publish the image `1.0.0` ([#50](https://github.com/Boathouse-Group/caderno/issues/50)). The open question about the first release leaves the self-hosting page.

Pages: [self-hosting](features/self-hosting.md).

## [2026-11-30] fix | Opening a built-in skill no longer makes a copy

Issue #56, with the owner's choice that line endings and trailing whitespace are no change. "Edit" on `/settings/skills` is a link to `/settings/skills/<name>`, which shows the shipped text with its `default-version` line in the note editor and writes nothing; the person's copy is written at the first save whose text differs from the shipped file (`sameAsDefault`), with the limit and storage refusals at that save and the text kept in the editor. A save with no change goes back to the skills page. Copies the old "Edit" made with no change go to the recycle bin once, at start-up (`returnUnchangedCopiesOnce`, recorded as `skill_copies_returned` in `operation_run`), compared with the current shipped file or the shipped file of their `default-version`, known by a hash of its text. `deleteNote` takes an `expectedVersion`. The old `edit` action only redirects to the editor.

Tests: `src/lib/server/skills/copies.spec.ts`, `src/routes/settings/skills/[name]/edit-built-in.spec.ts`, `tests/e2e/skills.e2e.ts`.

Pages: [decision 0124](decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), [decision 0106](decisions/0106-a-built-in-skill-edited-as-the-persons-own-copy.md), [skills](features/skills.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-30] feature | Skills are a folder in the notes tree

Issue #57, with the owner's answers to its open questions. The settings lose the skills tab: `/settings/skills` answers 308 to `/folder/Skills`, `/settings/skills/<name>` 308 to `/skills/<name>/edit`, and the A7 email links to the folder. The notes tree always has a root "Skills" folder, for every account, with the built-in skills (from the shipped files, never written as notes, never counted, never exported, untouched by private folders) and the person's own skills, one entry per name (the copy when it exists). A built-in skill opens read only at `/skills/<name>` with "Edit"; the editor of decision 0124 moved to `/skills/<name>/edit` with its rules unchanged. A copy's note page carries "Your copy", "Read the default", "Back to the default" and the newer-default notice. The "New skill" form is on the folder page of `Skills` and of each `<folder>/Skills` of one's own notebook. Shared skills and their acceptance stay on `/shared`, team skills in `@<team>/Skills/`, per-folder skills in their folders. The connector instructions, `list_skills`, `get_skill`, `start_session` and Skills over MCP are unchanged and their tests pass as before. Decision 0124, not yet released, is corrected in place to name these addresses and places instead of the settings page; 0124 and 0125 link each other.

Tests: `src/lib/notes/tree.spec.ts`, `src/routes/(notebook)/skills-folder.spec.ts`, `src/routes/(notebook)/skills/[name]/edit/edit-built-in.spec.ts` (moved), `tests/e2e/skills.e2e.ts`, and the skills pages in `tests/e2e/accessibility.e2e.ts`, `tests/e2e/phone.e2e.ts`, `tests/e2e/page-width.e2e.ts` and `tests/e2e/note-tree.e2e.ts`.

Pages: [decision 0125](decisions/0125-skills-as-a-folder-in-the-notes-tree.md), [decision 0124](decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), [skills](features/skills.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-30] feature | The notes sidebar moves when it collapses and opens

Issue #55. From 1024 px the button and Ctrl+\ (⌘\) move the sidebar the same way, in CSS only: its grid column narrows or widens between 18 rem and 2.5 rem in the page transition's 300 ms and curve, both ways, the note column with it, and the panel keeps its 18 rem and slides with the column's right edge, cut at its left edge, as it fades. Collapsed, the panel now stays in the layout with `visibility: hidden` instead of `display: none`, so the page keeps its height and nothing jumps at the end of a collapse or the start of an opening. `aria-expanded` changes at once, the panel is `inert` from the first moment of a collapse, and the focus rules of decision 0063 are unchanged. The layout marks the view with `data-sidebar-motion` only after a toggle on the page, so nothing moves on load, when the stored choice comes back, or after the form post without scripts; with reduced motion it changes at once.

Tests: a step with motion in `tests/e2e/notebook-view.e2e.ts`.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | The reader chooses the size of a note's text

Issue #46, with the owner's answers to its open questions. The note's action row gets a "Text size" group (`NoteSizeButtons.svelte`): "Smaller text", "Bigger text" and "Default text size" move the text between 13, 15, 17 and 19 px (15 px the default, in rem so the browser's zoom still applies), with the headings following in `em`. The size applies wherever note content is read: the note page, a built-in skill's page (which gets the same buttons, since skills now sit in the notes tree and read like notes) and the versions of both history pages; the editor, the title and every other page keep their size. The choice lives in the `note-size` cookie, which those pages' loads read so the first HTML has it; without scripts the buttons post to `/note-size`, which takes one step and goes back. Buttons at an end are `aria-disabled` and keep the focus, and a hidden status announces the size as a share of the default. The privacy policy names the new cookie. The owner approved the texts.

Tests: `src/lib/notes/note-size.spec.ts`, a text size test in `tests/e2e/notebook-view.e2e.ts`, stories in `NoteSizeButtons.stories.svelte`.

Pages: [decision 0126](decisions/0126-the-reader-chooses-the-size-of-a-notes-text.md), [notes and folders](features/notes-and-folders.md), [skills](features/skills.md), [versions and activity](features/versions-and-activity.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-30] fix | The notes sidebar moves with transforms only, and adds no height collapsed

Issue #55, after the owner tried it on the dev server: the motion was choppy, because the grid animated `grid-template-columns` (the note laid out and wrapped again on every frame) and the panel animated `clip-path` (a repaint on every frame); and a collapsed sidebar kept the hidden panel in the layout, so a short note beside a long tree had empty scroll. Now both columns take their new widths at once, so the note wraps again once per toggle; a CSS transition slides and fades the panel, and a Web Animation in the panel's time and curve slides the note column from its old place, both with transform and opacity only, while the grid clips what overhangs its sides. The panel leaves the layout at the end of a collapse (`display` with `allow-discrete`) and comes back at the start of an opening (`@starting-style`). In a Chrome trace of a long note with Mermaid diagrams at 1280 px, a toggle went from 19 layouts and about 57 paints to 3 layouts and 7 paints.

Tests: the step with motion in `tests/e2e/notebook-view.e2e.ts`.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-11-30] feature | Skills folders have a folder icon with a puzzle piece

Issue #58, with the owner's design. In the notes tree every folder that holds skills (by `isSkillsFolder`, the rule the folder page already used: the root Skills folder, a `<folder>/Skills` and the team space's `@<team>/Skills`) keeps the normal navy folder outline and gets one puzzle piece inside it, filled `sky` with a thin `navy` edge in the folder's own stroke, a child path of the Lucide folder icon. The piece is our own path (the owner chose our own drawing over copying an icon set's path, so no third-party notice is needed): a square with a round knob out of its top and right sides and a round socket into its bottom and left sides, its body scaled 0.47 and centred at (12, 12.85) of the 24 × 24 view box. The icon is decorative, so the tree's accessible names do not change, and the private lock stays after the name. No new text.

Tests: `src/lib/notes/skills.spec.ts` (new), a check of the marked rows in `tests/e2e/skills.e2e.ts`, the "Skills folders" story in `NoteTree.stories.svelte`.

Pages: [design system](features/design-system.md), [skills](features/skills.md), [notes and folders](features/notes-and-folders.md).

## [2026-11-30] ingest | The app in ChatGPT, from the owner's test and OpenAI's page

Issue #53, items 1 to 3; item 4, a listing in ChatGPT's directory, is #15. New raw source `raw/2026-11-30-chatgpt-test.md`: the owner's test (ChatGPT Free, on the web in Chrome, "Plugins", "Add", "Add custom MCP server" with OAuth; ChatGPT listed the folders and created a note; the mobile app and the other plans not tested) and OpenAI's page for custom MCP servers read again the same day (Business, Enterprise and Edu, admins and owners add it; Pro read and fetch only; web only; Free, Go and Plus not mentioned). [Decision 0127](decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md) supersedes 0123 and states the whole rule set of the comparison page, with the changed app cell and the guide. The comparison's app cell in "In ChatGPT" says yes on the web and cites C9 (the onboarding page, which records the test, with a title in each language) and G3; the app's cells keep no mark. The ChatGPT guide has a notice on the web and the plans, the tested menu names and the shared sign-in step, as the other guides. The links about the comparison's current rules now point to 0127. The other claims about ChatGPT on the site (homepage, the Demo folder's welcome note, the connector help page, the privacy policy, the guide chips) were checked and hold.

Tests: a ChatGPT case in `src/lib/onboarding/guides.spec.ts`; C9's title in each language in `tests/e2e/comparison.e2e.ts` (not run in this session).

Pages: [decision 0127](decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md), [decision 0123](decisions/0123-the-comparison-for-people-who-use-claude-or-chatgpt.md), [public site](features/public-site.md), [onboarding](features/onboarding.md), [design system](features/design-system.md), [plans and limits](features/plans-and-limits.md), [hosted service](operations/hosted-service.md), [directory listing](operations/directory-listing.md), [index](index.md).

## [2026-11-30] fix | The skills folder's puzzle piece sits lower

Issue #58, after the owner looked on the dev server: the piece sat too high. The owner's (12, 12.85) is where the centre of the whole 24 × 24 glyph lands after the 0.47 scale, which puts the centre of the piece's square at (12, 13.55); the piece keeps its square shape and scale and moves down 0.7. In the folder icon the square spans 8.7 to 15.3 by 10.3 to 16.8, and with its edge the piece spans 7.9 (the top knob) to 17.2, clear of the folder's top line (7) and bottom line (19).

Pages: [design system](features/design-system.md).

## [2026-11-30] ingest | Basic Memory joins the comparison

Issue #54. New raw source `raw/2026-11-30-basic-memory-sources.md`: Basic Memory's own site and documentation read on 2026-11-30 (B1 to B14), without prices; Claude's and OpenAI's pages already on the page (A1, G2) cover the assistants. [Decision 0127](decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md), not yet published, is corrected in place to hold the whole rule set with Basic Memory: `/comparar` compares a fifth product, Basic Memory, judged as its hosted service for the page's reader, with marks on its cells (bars in "In Claude" and "In ChatGPT", since both need the paid Cloud plan; a tick in what the assistant can do; crosses for access per connection, notes it cannot change and how you change the skills; bars for versions, hidden notes and the included skills). The pricing schema accepts an optional `comparison.products.basicmemory` with an optional `year` and `free.trialDays`; without it the other products keep their prices and Basic Memory's price cells say they are not checked yet. The example pricing file holds placeholders only.

Tests: `src/lib/server/site/pricing.spec.ts` (Basic Memory optional, no yearly price, malformed entry); `tests/e2e/comparison.e2e.ts` and `tests/e2e/comparison-without-prices.e2e.ts` cover the new column, its marks, its sources, the cards with two products a line at 1100 px and the six-column table (not run in this session).

Layout, after screenshots at 1024 px (columns of about 130 px, up to 20 lines a cell): by the owner's decision D27 the table shows only from 1280 px; from 1024 to 1279 px each row is a card with two products a line, and below 1024 px the cards are unchanged. Texts approved by the owner, with three cells shortened.

Pages: [decision 0127](decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md), [public site](features/public-site.md), [plans and limits](features/plans-and-limits.md), [index](index.md).

## [2026-11-30] fix | The consent race and the gaps in the notes view refresh

Issue #52. Each gap got a test first, and every one was real. "Allow" on `/connect` with a sign-in that turns old between the action's check and Better Auth's check of the consent answered 400 `oauth_flow_failed`; it now answers 403 `reauth`, which opens the recent sign-in's window, and removes the pending connection it made. The stamp did not cover the onboarding milestones `/notes` shows; it now does. Protecting or unprotecting a note left an open note page stale; the check now answers the note's own mark and whether the person may change it, and the page renders again when either changes. A save of a note moved or deleted elsewhere logged an error and showed the generic error; it now shows the existing "gone" notice. The sidebar toggle (and the text size buttons, the same kind of form) held the checks for 10 s; forms marked `data-in-place` no longer do. The stamp's visibility rules now come from `pathWhere` and `scopeInMount` (`placeFilters`), with the existing stamp tests passing. No new texts and no rule of [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md) or [decision 0101](decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md) changed.

Tests: `src/routes/connect/recent-sign-in.spec.ts`, `src/lib/server/notes/stamp.spec.ts`, `src/routes/(notebook)/notes/[...path]/note-save.spec.ts`, `src/lib/notes/refresh.spec.ts`; `tests/e2e/notes-refresh.e2e.ts` has a new test for the save of a gone note (not run in this session).

Pages: [connections and OAuth](features/connections-and-oauth.md), [notes and folders](features/notes-and-folders.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [architecture overview](architecture/overview.md).

## [2026-11-30] fix | A folder move and a new share no longer race

Issue #51. `createShare` ran its checks without a transaction and `renameFolder` checked in its own, so a move and a new share of the same owner could both pass before either committed and nest two shares with the same person. Both now take one transaction-level advisory lock per owner (`lockOwnerShares`) as their first statement, and `createShare` reads everything, the plan limit included, inside its transaction. A rename in place takes it too, since `createShare` compares paths it reads one after the other. The other paths cannot nest shares: `move_note` moves notes only, and accepting, declining or stopping a share never adds one to the set the rule counts. No rule and no text changed.

Tests: `src/lib/server/notes/folder-move.spec.ts` stops the first of the two on a row lock after its checks, starts the second and lets the first go on, in both orders; without the lock both succeeded and the shares nested.

Pages: [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md).

## [2026-11-30] fix | "Replace the previous one" revokes only after the new connection is allowed

Issue #52, follow-up. `createPendingOAuthConnection` revoked the connections "replace the previous one" named in the same transaction that made the new one, so an "Allow" refused afterwards (the sign-in turned old at the consent, or the flow failed) left the person with no working connection. It no longer revokes: the plan's limit still counts the replaced connections as gone, and the `allow` action calls `revokeConnections` once Better Auth has given the client its code. Better Auth's consent is its own transaction, so the two steps are not atomic; a failed revoke answers an error with the old connection still active. The notes and folders page now states the stamp's contents and its query count (four, five with a share or a team space), checked against `stamp.ts`; [decision 0118](decisions/0118-the-notes-view-refreshes-itself.md) is unchanged. No text people see changed.

Tests: `src/routes/connect/recent-sign-in.spec.ts` proves that a sign-in turning old during "Allow", an old sign-in and a failed flow keep the old connection working with "replace" ticked, that a successful "Allow" revokes it and leaves the new one pending, and that an unticked "replace" keeps it.

Pages: [connections and OAuth](features/connections-and-oauth.md), [notes and folders](features/notes-and-folders.md).

## [2026-11-30] decision | The welcome email goes from the email tick

Issue #47. The welcome email A1 was sent over SMTP inside the sign-up request. The hosted service's SMTP server was not available for a measurement, so `scripts/welcome-email-timing.spec.ts` measured a sign-up by code in-process on the test database, with the real SMTP transport, against the development MailPit, a local server answering every command after 2 s and a local server refusing every recipient. Median sign-up before and after: MailPit 123.9 ms to 78.9 ms (n = 30), the slow server 12113.1 ms to 76.8 ms (n = 5), the refusing server 98.6 ms to 77.1 ms (n = 15). After the change no email went during the sign-ups, and the next tick delivered all 56 welcome emails to MailPit once. The sign-up now sets `user_milestone.welcome_due_at` (migration `0021`) and the email tick sends A1 ([decision 0128](decisions/0128-the-welcome-email-goes-from-the-email-tick.md)). The end-to-end `signUp` helper runs the tick for the new account, and `waitForEmail` skips the welcome email unless a test asks for it. No text people see changed.

Tests: `src/lib/server/emails/welcome.spec.ts` proves that a sign-up sends nothing and the next tick sends A1 once, that three ticks at once (with and without the lock) send it once, that an SMTP server that never answers does not hold up the sign-up, that a refused send leaves the sign-up as it is and is sent by a later tick, and that an account from before gets no A1 from the tick. The end-to-end tests were not run in this session.

Pages: [emails](features/emails.md), [sign-in](features/sign-in.md), [onboarding](features/onboarding.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [decision 0128](decisions/0128-the-welcome-email-goes-from-the-email-tick.md), [index](index.md).

## [2026-11-30] decision | Payments through Stripe Billing, in test mode

Issue #14, first half. With `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, checkouts go to Stripe Checkout and Stripe Billing runs the subscriptions; its webhooks (`/stripe/webhook`) read the current subscription and write the same `subscription` states, and flow D sends the emails, whose failed-payment button opens Stripe's invoice page, with a `confirm` variant of D3 and D3T when the bank asks for a confirmation. Live keys stop the start. Amounts stay in the pricing file and go inline; only the Stripe product ids (`stripeProduct`) are configuration. Without the keys billing stays simulated, with the development tools. Migration `0022`. The owner approved the texts, with a new wording of `plan_checkout_stripe`, and answered: no pause with Stripe for now (D33), the operator script cancels the Stripe subscriptions of a deleted account like the settings and the Admin tab, with a dry run that lists them and calls nothing (D35), and cards only, set in the code (D36) ([decision 0129](decisions/0129-payments-through-stripe-billing.md)).

Proved in the Stripe sandbox with webhooks forwarded to the development server: a monthly Personal plan bought on Checkout with a test card, the row active; Checkout with cards only (the card form, Apple Pay and Link), and the subscription's invoices set to cards; a renewal by test clock; a declined renewal to past due with D3 in MailPit, whose button opens Stripe's invoice page (the card form and Link); a renewal that waits for the bank, with D3's `confirm` variant leading to Stripe's invoice page and "Try the payment again" opening it; recovery by paying the invoice; a cancellation at the period's end ending the plan; a repeated event answered as repeated; a Team plan of five seats bought on Checkout, then seven seats with Stripe's proration invoiced at once. Tests: `src/lib/server/billing/stripe-sync.spec.ts` with a fake Stripe client, `scripts/account-deletion.spec.ts` for the subscriptions a deletion lists and cancels, and `src/env.spec.ts` for the keys. The end-to-end tests were not run in this session.

Pages: [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [emails](features/emails.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [development](operations/development.md), [decision 0129](decisions/0129-payments-through-stripe-billing.md), [index](index.md).

## [2026-11-30] feature | A paid checkout the app cannot apply is refunded

Issue #14, the owner's answer D34. When Stripe confirms a checkout the app can no longer apply (the account was deleted meanwhile, or the person joined a team), the webhook refunds the payment in full through the API and then cancels the subscription, and logs a warning. One refund per payment: a payment that already has a refund gets no other, and each refund has an idempotency key. Refunding first means a failure leaves the subscription running, so Stripe's next delivery tries both again ([decision 0129](decisions/0129-payments-through-stripe-billing.md)).

Proved in the Stripe sandbox, with webhooks forwarded to the development server: a subscription paid by card for an account that does not exist was refunded in full (one refund, `succeeded`) and cancelled; the event sent again was answered as repeated and made no second refund. Tests: `src/lib/server/billing/stripe-sync.spec.ts` (a cancellation that fails after the refund, then the retry: one refund, then the cancellation; nothing refunded for an unpaid invoice).

Pages: [plans and limits](features/plans-and-limits.md), [decision 0129](decisions/0129-payments-through-stripe-billing.md).

## [2026-11-30] fix | Stripe payments: the review's findings

Issue #14, follow-up to an independent review. The image copies `scripts/stripe-cancel.ts`, which the operator's deletion script imports. The Stripe lock is a session advisory lock on a pool of its own, so twelve syncs at once no longer hang the app's pool of ten, and no transaction stays open while Stripe answers; Stripe is still read inside the lock, which keeps the order. A second paid checkout for an account or team whose plan another Stripe subscription runs is refunded and cancelled. Cancelling and switching to yearly billing run under the lock: a past-due plan ends once, as cancelled, with D7 only (also when voiding its invoice fails after Stripe cancelled it), and the reason is kept when Stripe's webhook would have come first. A Checkout return with a session id Stripe does not know goes to the plan page. The retention step deletes `stripe_event` ids after 90 days. Half a Stripe configuration stops the start before the migrations. The owner approved new first sentences of `email_d3_confirm_body` and `email_d3t_confirm_body`, which no longer call the payment a renewal, and set the sandbox dashboard (retries on days 3, 8 and 13; past due after the retries, after 15 days waiting for a confirmation and on a dispute; Stripe's customer emails and Stripe Tax off), which live mode needs too ([decision 0129](decisions/0129-payments-through-stripe-billing.md)).

Tests, each failing before its fix: `scripts/image-scripts.spec.ts` (every module the copied scripts import is copied or a production dependency), `src/lib/server/billing/stripe-sync.spec.ts` (twelve syncs at once within 15 s; a second checkout of a person and of a lapsed team refunded and cancelled; a past-due cancellation with Stripe's deletion event meanwhile and with a failed void; the reason of a cancellation and of the switch to yearly when Stripe's event comes first; the two texts), `src/routes/stripe/checkout/checkout.spec.ts`, `src/lib/server/retention.spec.ts` and `src/hooks.server.spec.ts`.

Pages: [decision 0129](decisions/0129-payments-through-stripe-billing.md), [plans and limits](features/plans-and-limits.md), [emails](features/emails.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md).

## [2026-11-30] fix | The start-up cleanup of skill copies names each copy

Issue #56, follow-up to an independent review. The start-up cleanup of unchanged built-in skill copies logged only a count. It now logs each copy it sends to the bin at info level, with the owner's id and the path and never the text, because the copy's history shows the person as the one who deleted it. [Decision 0124](decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md) and the skills page say so. [Decision 0114](decisions/0114-note-descriptions-from-the-open-knowledge-format.md), already published, is back to its published text: this batch had pointed one of its links from 0106 to 0124. No text people see changed.

Tests: `src/lib/server/skills/copies.spec.ts` (two copies binned, two log lines with the owner and the path), failing before the change.

Pages: [decision 0124](decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), [skills](features/skills.md), [decision 0114](decisions/0114-note-descriptions-from-the-open-knowledge-format.md).

## [2026-11-30] fix | Second review of batch 4: Stripe payments and the skill name

Issues #14 and #57, second independent review. Stripe: the switch to yearly billing takes back a cancellation at the period's end in Stripe too; a paid team checkout whose seats no longer cover the team (members or invitations) is refunded and cancelled; a team in past due with no open invoice gets a message on the form; a change of seats runs in Stripe under the subscription's lock and outside a database transaction, and goes back in Stripe if people joined meanwhile; an error on the return from Checkout shows "the payment went through" and a refunded payment says so; the cards-only settings are set on every sync; a payment refunded in part gets the rest, once; a VAT number takes its country's prefix only when it lacks it (EL for Greece); a new team's checkout creates no Stripe customer before the payment. Skills: a skill name with "/" or "\" is refused with the invalid-name message. Three new texts, in both languages: "payment pending", "payment refused" and "seats could not be changed now".

Tests, each failing before its fix: `src/lib/server/billing/stripe-sync.spec.ts` (every fix above), `src/routes/stripe/checkout/checkout.spec.ts` and `src/routes/(notebook)/skills-folder.spec.ts`.

Pages: [decision 0129](decisions/0129-payments-through-stripe-billing.md), [plans and limits](features/plans-and-limits.md), [teams](features/teams.md), [skills](features/skills.md).

## [2026-11-30] fix | One neutral text for a refunded checkout, and the VAT prefix rule

Issue #14. The text shown for every refunded checkout (seats, missing billing details, deleted account, already paid) said "You already had a paid plan". It is now "We could not apply this payment, so we refunded it." in English and "Não conseguimos aplicar este pagamento, por isso devolvemo-lo." in Portuguese, the owner's wording. A VAT number that starts with any member state's prefix keeps it again (GR becomes EL), and the country's prefix is added only when the number has none; a French key, two characters then nine digits, is not read as a prefix. The previous change had turned a Spanish number written for a Portuguese customer into "PTES...".

Tests: `src/lib/server/billing/stripe-sync.spec.ts` (another member state's prefix, failing before the fix), `src/lib/billing/refused-text.spec.ts` (the text in both languages, failing before the change) and `tests/e2e/plan-and-team.e2e.ts` (the plan page shows the text for `payment=refused`; not run, as browser tests wait for the dev server to stop).

Pages: [decision 0129](decisions/0129-payments-through-stripe-billing.md), [plans and limits](features/plans-and-limits.md).

## [2026-11-30] fix | End-to-end apps without Stripe

Issue #14. `playwright.config.ts` sets `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` empty for both end-to-end apps, so a local `pnpm test` simulates payments even when `.env` holds the sandbox keys.

Pages: [testing](operations/testing.md).

## [2026-11-30] setup | Release 1.1.0

The release 1.1.0 holds batch 4: `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.1.0` on this commit makes CI publish the image `1.1.0`. Its migrations `0021` and `0022` run when the app starts. Payments stay off until `STRIPE_SECRET_KEY` is set ([decision 0129](decisions/0129-payments-through-stripe-billing.md)).

Pages: none.

## [2026-11-30] fix | Tag rules as the code applies them

The notes page said tags come only from the front matter, and kept that as an open question. `extract.ts` has read inline `#tags` too since the first build. The page now states both sources, the inline tag rule and that tags keep their case, and points to [#61](https://github.com/Boathouse-Group/caderno/issues/61) for the differences from Obsidian.

Pages: [notes and folders](features/notes-and-folders.md).

## [2026-11-30] fix | Structured content repeats the text result

In claude.ai, `read_note` gave the assistant only the path, the version and the date, without the note text. claude.ai gives the model the structured content when a result has one, and the structured content of `read_note`, `get_skill`, `start_session` and `move_note` did not hold all of the text result. The structured content of every tool now has a `text` key equal to the text result, and a test calls every tool and checks it ([decision 0130](decisions/0130-structured-content-repeats-the-text-result.md)).

Pages: [MCP connector](features/mcp-connector.md), [decision 0130](decisions/0130-structured-content-repeats-the-text-result.md).

## [2026-11-30] setup | Release 1.1.1

The patch release 1.1.1 holds the fix of [decision 0130](decisions/0130-structured-content-repeats-the-text-result.md): the structured content of every tool repeats the text result. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.1.1` on this commit makes CI publish the image `1.1.1`. It has no new migrations.

Pages: none.

## [2026-11-30] feature | Obsidian's syntax and safe HTML in the reader

Issues #61, #62 and #63. The reader renders Obsidian's core syntax as Obsidian does: line breaks, highlights, Prism code, tasks with any mark, footnotes whose links work (the id prefix once, #62), inline footnotes, math as MathML, comments, heading and block anchors and links, markdown links to notes in other folders, note embeds under the link rule of decision 0115, inline tag chips, callouts with types, aliases, fold, nesting, colours and icons, plain quotes, and a box for query and Bases blocks. A short allowlist of raw HTML renders and every other tag shows as text (#63). Notes only: the legal and docs pages and the emails render with `flavour: 'document'`, and their HTML was compared before and after (all six pages in both states of the legal flag, and a corpus of every new syntax): identical apart from the footnote ids, since the #62 fix applies to documents too. Footnote headings and back-link labels follow the reader's language. The tag and link data rules are left for #66 and live query results for #65.

Pages: [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md), [decision 0132](decisions/0132-a-short-allowlist-of-html-in-notes.md), [notes and folders](features/notes-and-folders.md), [visuals](features/visuals.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-11-30] feature | A heading path chooses a repeated section

Issue #64. An assistant could not read or edit one of two sections with the same heading, such as a `### Details` under each day of a log. `section` in `read_note` and `edit_note` now also takes a heading path separated by `>` with a space on each side (`2026-11-29 > Details`), each part inside the section of the part before it at any depth, with an exact heading text first. A value that matches several headings lists the value that chooses each one and its line, and sends a heading no value can choose to `old_text`. The outline gives each heading the value to pass. The tool descriptions, the connector instructions and three built-in skills say so ([decision 0133](decisions/0133-a-heading-path-chooses-a-repeated-section.md)).

Pages: [MCP connector](features/mcp-connector.md), [skills](features/skills.md), [architecture overview](architecture/overview.md), [decision 0133](decisions/0133-a-heading-path-chooses-a-repeated-section.md), [index](index.md).

## [2026-11-30] decision | The full suite runs in CI before main

The local gates before a push are now `pnpm lint`, `pnpm check`, the wiki lint and the tests of the areas that changed. The full suite, end-to-end included, runs in CI on a branch's pull request, and `main`, the release tag and the deploy come only after that CI is green ([decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md)). AGENTS.md and the README say so too.

Pages: [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md), [development](operations/development.md), [testing](operations/testing.md), [index](index.md).

## [2026-11-30] fix | The reader stays fast and its ids stay apart

A review of the Obsidian syntax in the reader found inputs that made a render slow or fail, and names that clashed between a note and what it embeds. An inline `$` that never closes is turned down at once after a scan has run to the end of the paragraph (a 120 KB paragraph took 23 s, now under 0.1 s); tags are matched against links in one pass and no longer overflow the call stack with tens of thousands of them; allowed HTML nested deeper than 50 tags shows as text (2000 nested `<span>` made the page answer 500). Embeds have a budget of 256 KB of text per page, each embedded note is processed once per page and copied for each use, and its footnotes, link definitions, heading ids and block ids get a prefix of their own, so the host's links keep the host's targets. Heading ids carry `h-` in front, apart from footnote ids. The inline tag class is `note-tag`, so Prism's `token tag` in code blocks no longer looks like a chip, and a `%%` in the front matter no longer hides the note. The reader's CSS for inline code, footnotes and quotes leaves the legal and docs pages as they were.

Pages: [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md), [decision 0132](decisions/0132-a-short-allowlist-of-html-in-notes.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md).

## [2026-12-01] decision | Notes render in a worker, with a time limit

A second review measured notes of 250 KB that held the server's event loop for seconds, and each case has its fix and a test at that size: an unclosed `^[` (more than 100 s, now under 0.5 s, with a construct of our own instead of micromark-extension-inline-footnote), `<a ` in a block of HTML (24 s, now 30 ms) and an unclosed `<!--` there (3.3 s, now 24 ms), the comments' walk over code spans (2.6 s, now 25 ms), a paragraph of short lines (a stack overflow in remark-breaks, now a pass of our own) and an unclosed `[[` or `![[` (17 s and 39 s, now under 0.4 s; no part of a link holds `[`, in `extract.ts` too). Images, block identifiers, links and tags rebuild a parent's children once instead of splicing per node. Since a library can still be slow on an input nobody tried (micromark has such paths, on `main` too), every page that shows a note now renders it in a pool of 2 worker threads with 2 seconds of worker time per page, and a note past it, or whose render throws, shows as plain text under a notice; the renderer takes its words as text, so the worker runs it as it is, and the build adds `render-worker.js` to the server output ([decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md)).

Pages: [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md), [decision 0132](decisions/0132-a-short-allowlist-of-html-in-notes.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] feature | The built-in skills say how to format notes

`note-conventions` gets a Formatting section: the Obsidian syntax the reader shows, with a short example of each and when to use it, and what the reader does not show (images and files, search and Bases blocks, plugin syntax). It replaces the line about tables and Mermaid. `using-the-notebook` points to it. Both skills get new hashes, so a person's unchanged copy shows that a newer default exists.

Pages: [skills](features/skills.md).

## [2026-12-01] fix | The note render gets 5 seconds and less memory per worker

A third review found that the note page parses its note twice inside the render guard's limit: an ordinary note of 250 KB used 1996 ms of the 2000 ms on a fast machine, so on a slower server such notes would show as plain text where `main` rendered them. The limit per page is now 5 seconds. Two workers with 512 MB of heap each reached about 1.1 GB for the process at their peak; each now has 384 MB. Decision 0135 is corrected in place (it is not released yet) and no longer claims that a slow note never holds up another person's page: the queue is first in, first out, and the limits per person are [#73](https://github.com/Boathouse-Group/caderno/issues/73). The quadratic end-of-section search in `analyzeNote` goes to [#72](https://github.com/Boathouse-Group/caderno/issues/72).

Pages: [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] setup | Release 1.2.0

The minor release 1.2.0 holds batch 5: Obsidian's syntax and a short HTML allowlist in the reader, working footnote links, notes rendered in worker threads with a time limit, a Formatting section in the built-in skills, heading paths for repeated sections, and the gates rule of [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md). `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.2.0` on this commit makes CI publish the image `1.2.0`. It has no new migrations.

One exception to decision 0134, for this release only: the maintainers chose not to run the full suite twice, so the branch had no pull request and no branch CI. `main` was fast-forwarded to the branch head after the local gates and three independent reviews, the CI of `main` ran the full suite, the deploy came after it was green, and the tag `v1.2.0` came last, only on that green commit. Later releases follow decision 0134 as written.

Pages: none.

## [2026-12-01] fix | A render time test fits a slow CI runner

The first CI run of `main` for 1.2.0 failed on one test: 250 KB of short lines in one paragraph rendered in about 2 s on the development machine and about 7 s on the GitHub runner, past Vitest's 5 s default. The test checks that the render no longer overflows the call stack; its bounds are now 15 s per step and 30 s in all.

Pages: none.

## [2026-12-01] fix | The built-in skill page shows its text as notes do

The second CI run of `main` for 1.2.0 failed the accessibility test at 390 px: the code block of the new Formatting section in `note-conventions` scrolls sideways, and on `/skills/<name>` a keyboard could not reach it. That page printed the skill's HTML directly, while note and history pages use the `NoteHtml` component, which gives a wide code block, table or diagram `tabindex="0"` and the hint that it scrolls. The skill page now uses `NoteHtml` too. The tag `v1.2.0` goes on the first green commit.

Pages: none.

## [2026-12-01] fix | The note render gets 15 seconds

A measurement on the hosted service's node, with the 1.2.0 image and the deployment's limit of half a CPU, gave 6.2 s for an ordinary note of 100 KB and 18.6 s for one of 250 KB (targets and render), about ten times the development machine. With a limit of 5 s, notes over about 75 KB would have shown as plain text. The page limit is now 15 s, and the hosted deployment's CPU limit goes from half a CPU to 1.5, so the worker gets a whole core while the main thread answers. Both choices are marked for the owner's review. Decision 0135 is corrected in place, as it is not released yet. Keeping the rendered HTML per version is [#77](https://github.com/Boathouse-Group/caderno/issues/77) and the render's cost against 1.1.1 is [#78](https://github.com/Boathouse-Group/caderno/issues/78).

Pages: [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] decision | CI tests a commit once and builds the image beside the tests

Issue #69. A push to `main` took about 23 minutes to the image. CI now skips the tests on `main` and on a release tag for a commit that already has a green run, splits the old `checks` job into jobs side by side (Vitest in two shards, the end-to-end suite in four), builds the image beside them and pushes it from the layer cache after they pass, and checks a release tag first ([decision 0136](decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md), taken on 2026-11-30). The measured times are on the testing page. The audit of the slowest and repeated end-to-end tests has the next entry.

Pages: [decision 0136](decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md), [testing](operations/testing.md), [development](operations/development.md), [hosted service](operations/hosted-service.md), [Kubernetes](operations/kubernetes.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | A faster end-to-end suite, with the same coverage

Issue #69, the audit of the slowest and repeated end-to-end tests as the maintainers approved it. The signed-in accessibility audit has its own file and project: a setup project makes its four people once per run and saves their sessions, and its tests, one per person and width, run side by side; the signed-out audit runs its two widths side by side too. Tests whose subject is not the sign-in sign in with a new `signIn` helper, which posts the sign-in form and opens the email's link without loading either page, and some read-only pages no longer wait for the network to go idle. The screenshots of `page-width` and `phone` that check nothing are taken only with `E2E_SCREENSHOTS=1`. The settings guide opens three assistants instead of eleven and still checks that every one is a choice. The focus-ring check records each Tab stop with one listener per page. `teams`, `sharing` (the share that waits, and the declined share) and `notebook-view` lose the steps a faster test already makes; each trimmed place names that test. Two tests are removed: the favourites in a shared folder (`favourites.spec.ts`, with the card's "In @Viagem" now in `tree.spec.ts`) and the comparison in the sitemap (`sitemap.spec.ts`). The times are on the testing page.

Pages: [testing](operations/testing.md), [connections and OAuth](features/connections-and-oauth.md), [public site](features/public-site.md), [home and favourites](features/home-and-favourites.md).

## [2026-12-01] fix | The inline footnote scanner reads one more input as text

The inline footnote scanner leaves one more input as plain text. A new test runs the scanner in the production build of micromark too, which Vitest does not load.

Pages: none.

## [2026-12-01] setup | Release 1.2.1

The patch release 1.2.1 holds the fix to the inline footnote scanner in the entry above. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.2.1` on this commit makes CI publish the image `1.2.1`. It has no new migrations. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit and before the tag.

Pages: none.

## [2026-12-01] fix | The search column is set by a trigger, and search text has a limit

`note.search` is now a plain column that the trigger `note_search_set` sets from `searchText` on every insert and on every update that sets the path, the text or the column, and the search excerpt reads the same `searchText` ([decision 0141](decisions/0141-the-search-column-is-set-by-a-trigger.md), taken on 2026-12-01). Migration 0023 drops the column's generation expression, which changes only the catalogue and keeps the stored values and the index, under a 1 s lock wait; on the development server it held its lock on `note` for about 100 ms with 8,000 and with 25,000 notes, where dropping and adding the column held it for 52 s with 8,000. Search text is at most 1000 characters, in `search_notes` and in the notes service; the site sends the first 200 characters of its search box.

Follow-up changes: the migration give-up message names no number (migration 0023 waits 1 s, the others 5 s); `start_session` cuts its topic to the limit before it searches; the limit counts code points; the dump size of the plain column and the removal of the `db:push` script are in decision 0141.

Pages: [decision 0141](decisions/0141-the-search-column-is-set-by-a-trigger.md), [MCP connector](features/mcp-connector.md), [export and import](features/export-import.md), [architecture overview](architecture/overview.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md), [Kubernetes](operations/kubernetes.md), [index](index.md).

## [2026-12-01] setup | Release 1.2.2

The patch release 1.2.2 holds the change to the search column in the entry above, with migration 0023. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.2.2` on this commit makes CI publish the image `1.2.2`. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit and before the tag.

Pages: none.

## [2026-12-01] fix | The note reader logs no "ResizeObserver loop" error when its width changes

Issue #75. When a change of width made a table or diagram wide or narrow, `NoteHtml` showed or hid the line below it inside the `ResizeObserver` callback. That changed the note's height in the same frame, and the browser reported "ResizeObserver loop completed with undelivered notifications" once for each change. The reader now marks the wide blocks in the next animation frame. What the reader shows is unchanged. A new story test changes the column's width four times and checks that the page gets no error.

Pages: [architecture overview](architecture/overview.md).

## [2026-12-01] decision | CI trusts only a current green run of the same workflow

Issue #79. Every CI run records the blob of its `ci.yml` as an artifact, and `gate` skips the tests on `main` or a release tag only when every finished run of the commit succeeded and the newest ran the same `ci.yml` (`scripts/ci-gate.ts`, with a unit test on recorded API responses). `image` builds without a registry login or `packages: write`; `publish-image` is the only job that pushes. The Docker layers get the cache scope `image` and are written only where a later build reads them; the cache sizes measured on 2026-12-01 are on the testing page. The rules of `main` (an up-to-date branch, no merge commits) need a settings change, written as a proposal for the owner on the testing page.

Pages: [decision 0140](decisions/0140-ci-trusts-only-a-current-green-run-of-the-same-workflow.md), [decision 0136](decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md), [testing](operations/testing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | The gate's Node.js step installs no package cache, and the rules of main are applied

The first push to `main` with decision 0140 failed in `gate`: `actions/setup-node@v5` caches the `packageManager` of `package.json` by default, and `gate` installs no pnpm, so the step stopped before `scripts/ci-gate.ts` ran and nothing was published. The step now sets `package-manager-cache: false`. Pull request runs skip that step, so their CI did not show it. The rules of `main` proposed on the testing page are applied: an up-to-date branch, a linear history, and rebase merges only, after a check on a test branch that a fast-forward push of a tested head is still accepted.

Pages: [testing](operations/testing.md).

## [2026-12-01] decision | A note page parses its note once

Issue #78. A profile of an ordinary 250 KB note showed the 1.2.0 page parsing its note twice (targets, then render) and spending most of the rest in walks of the tree, each slowed by unist-util-visit's cost per node. The targets job now prepares each note with the page's words and title and keeps the tree in the worker for the render, the renderer uses a faster `visit` with the same order and answers, and the heading ids and KaTeX no longer walk the whole page with the library's walk. The HTML is unchanged. Through the pool the page went from 728 ms to about 315 ms for 250 KB (1.1.1: about 225 ms in process) and from 274 ms to 117 ms for 100 KB (1.1.1: 93 ms). A new test counts the parses of a page and bounds its time at 2.5 bare parses of the same note; the extra time of a job in the worker is [issue #82](https://github.com/Boathouse-Group/caderno/issues/82) ([decision 0139](decisions/0139-a-note-page-parses-its-note-once.md)).

Pages: [decision 0139](decisions/0139-a-note-page-parses-its-note-once.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | An unclosed inline footnote between text renders in linear time

Issue #73, the point on `^[` repeated and unclosed. With text between them (`^[x ` repeated), a 250 KB note took about 10 s: each `^` that opens nothing cut the plain text in two, and micromark merges such pieces with a `splice` per run, in time that grows with the square of the note. The construct in `inline-footnote.ts` now starts at a `[` that follows a `^` of plain text and moves the `^` into its marker, so a `^` no longer cuts the text. The same note renders in about 0.3 s, and the HTML is the same as before on a corpus of about 3 850 inputs. A test in `render.spec.ts` holds these cases under 30 times the time of plain text of the same size. The rules of [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md) and [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md) do not change.

Pages: none changed.

## [2026-12-01] fix | The unclosed-link render test fits a slow CI runner

The test that renders 250 KB of unclosed wikilinks and embeds took about 2 s on the development machine and 5.1 s on a GitHub runner, past Vitest's 5 s default. Its own bounds per step stay; the test as a whole gets 30 s, as the short-lines test has.

Pages: none.

## [2026-12-01] decision | Notes are parsed in a worker too

Issue #72. The parse that reads a note's front matter, title, tags, links and headings (`analyzeNote`) and the plain text of a search excerpt ran on the event loop, and some notes of 250 KB held it for seconds (33 s for unclosed inline comments, 14.5 s for a front matter of YAML tags). They now run in a second pool of 2 worker threads with 15 seconds per parse; writes parse before their transaction; a cut parse stores no front matter, tags or links and logs one line; readers that need only the front matter or the tags use the stored columns; the end-of-section search is linear, and two regular expressions with quadratic time on long runs (trailing spaces in the skills' comparison, trailing newlines in the edits) trim by hand ([decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md)). The architecture overview also had 512 MB of heap per render worker, which the code lowered to 384 MB; corrected.

Pages: [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | Pending note metadata and one worker pool

Issue #72, after a review of decision 0138. A busy parse pool erased the front matter, tags and links of another person's ordinary write, a search queued its excerpts ahead of writes, four workers went over the memory limit, moves and restores parsed inside their transactions, and a note whose links were lost was never rewritten by a move. Now renders and parses share one pool of 2 workers with a queue in priority order (writes, reads, excerpts, the background job), measured at 955 MB of peak resident size with both workers busy on dense notes against 1 744 MB for two pools; a cut parse stores the text and keeps the last metadata, marked pending (`note.meta_pending`, migration `0024_note_meta_pending`); no change inside a transaction parses; a step of the tick parses pending notes with a doubling wait; moves and the links fix rewrite pending notes from their text; `get_note_metadata` says `metadataPending`, and the outline and section errors ask to try again later. Decision 0138 was not released and is updated in place.

Pages: [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | Writes store first and parse after the commit

Issue #72, after a second review of decision 0138. Parallel `edit_note` calls on one note failed with `conflict`, one person's pending notes delayed another person's for many ticks, a folder rename read and locked every pending note once per moved note, and a refused write was parsed. Now a write stores its text inside its locked transaction with the metadata pending and the links of its text, parses after the commit and stores the metadata with a version check; a section edit parses first and section edits of a note take turns; the pool runs one job per person at a time; the job serves one note per owner per turn within a time budget and stops after 5 tries until the next write; a link rewrite that leaves the front matter keeps the metadata; a read whose parse finishes stores it; a team admin's restore parses after the team's transaction; the starter notes are parsed once on the event loop. A folder rename of 400 notes measures as on `main`. Migration `0023` blocks writes to notes while it builds its index, stated for large instances.

Pages: [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md).

## [2026-12-01] fix | Changes to a note take turns, and writes answer after 2 s of parse

Issue #72, after a third review of decision 0138. The branch now sits on release 1.2.2 and decision 0139, so its migration is `0024_note_meta_pending`. Every change of a note's text, path or version takes the note's turn in the process (`src/lib/server/notes/turns.ts`, one chain per note id, or per owner and path for a new note), so a section edit no longer fails with `conflict` while the same person sends plain edits; a test runs a loop of appends beside a section edit on a 140 KB note. A write waits at most 2 s for its parse, which goes on after the answer. The background job runs after the tick's transaction, one parse at a time with a shared person of its own, and the pool starts a background job only while another worker is idle. A search's excerpts are one job. The team settings page and a built-in skill's page render as the person who opened them. A link written `[[Old\|a]]` (in a table) is read as a link to `Old` by the move rewrite and the stored links of a pending note, as the parse reads it.

Pages: [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-12-01] fix | The inline footnote scanner handles one more input as Obsidian does

Issue #88. The scanner of inline footnotes (`inline-footnote.ts`) handles one more input as Obsidian does, in the development and the production build of micromark. Tests in `inline-footnote.spec.ts` cover it in both builds. The rules of [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md) do not change.

Pages: none changed.

## [2026-12-01] fix | Generated inputs test the reader's micromark extensions

Issue #91. A new test in the Vitest `server` project (`src/lib/markdown/generated-input.spec.ts`) sends 3 060 inputs from a seeded generator through `noteLinkTargets`, `renderNote` and `analyzeNote` in micromark's development build, so an assertion of micromark on the tokens of any extension the reader uses fails CI. It also fails on an input that takes more than a second. A failure names the seed and the index of the input. It takes about 1.8 s on the development machine.

Pages: [testing](operations/testing.md).

## [2026-12-01] fix | A newline in an inline footnote breaks its line

A newline inside an inline footnote `^[…]` was dropped, so the words on each side were joined ("first" and "second" became "firstsecond"); the original extension does the same. The parse now keeps it (`canContainEols` for `inlineFootnote` in `obsidian.ts`), and the reader breaks the line there, as a single newline does in the rest of the note. This changes the HTML of notes that have such footnotes: their words are no longer joined.

Pages: [notes and folders](features/notes-and-folders.md).

## [2026-12-01] fix | Two pending-metadata tests wait for the parse after a write

Two tests of decision 0138 in `service.spec.ts` failed on busy CI runners, in two pull requests that do not change that code: they checked the stored metadata and the "note parse cut" log right after the write, but a write answers after at most 2 s of parse and the parse may end after that. They now wait for it (`vi.waitFor`), and the test of one person's slow writes gives the other person's parse 3 s to get a worker, still less than the slow parses one after the other, so it still fails if that parse waits for them.

Pages: none.

## [2026-12-01] decision | Note names, and the addresses that reach them

Issue #68. A test of every special character, Unicode form, length, route-like name and encoding, through every operation, found NFD and NFC twins, `.MD` paths, a cap that counted `.md` sometimes, broken Unicode and invisible characters accepted, dot names lost by an import, a folder named `__data.json` without its page, and email links cut at a `?`. The rules and fixes are [decision 0137](decisions/0137-note-names-and-the-addresses-that-reach-them.md), with migration `0025_note_paths_nfc` for stored paths. From issue #70 it settles the count of the 512 cap.

Pages: [decision 0137](decisions/0137-note-names-and-the-addresses-that-reach-them.md), [notes and folders](features/notes-and-folders.md), [export and import](features/export-import.md), [MCP connector](features/mcp-connector.md), [architecture](architecture/overview.md), [index](index.md).

## [2026-12-01] fix | The paths migration logs the numbers of paths it changed

Issue #68, on the rebase onto `main` with migrations `0023_search_text` and `0024_note_meta_pending`. The paths migration is now `0025_note_paths_nfc`, with its snapshot and journal entry generated again. The migration changes no text and writes through the search trigger, and no code of the branch changes a note's path or text outside the turns of decision 0138, so nothing else moved. The migration counts the note and folder paths it changes and the names that take a suffix, and raises one notice with those two numbers when either is above zero. The migration connection writes a notice that starts with `caderno-migration: ` to the app log at info level and still drops every other one. A test runs it on rows that need a rename and checks the line and that it holds no path, owner or id.

Pages: [decision 0137](decisions/0137-note-names-and-the-addresses-that-reach-them.md).

## [2026-12-01] fix | A move's turn matches stored links in NFC

Issue #68, after a review of the pull request. `moveKeys`, which reads the notes a move takes the turn of, compared stored links in lower case only, while the move compared them in NFC and lower case. A note that links the moved note with a decomposed name (`[[café]]` written as `e` and a combining accent) was rewritten without being in the turn, the hold check failed twice and the third try skipped it. `moveKeys` now matches links in NFC as the move does, through one SQL expression shared with the move and the backlinks (`linksAnyIn`). A test moves `café.md` while `Index.md` links it in the decomposed form, and expects one transaction and `Index.md` among the rewritten notes; it ran three transactions before. The folder rename, the link fixes and the backlinks already used the shared expression or compare paths with NFC keys (`linkKey`), so nothing else changed.

Pages: [decision 0137](decisions/0137-note-names-and-the-addresses-that-reach-them.md), [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md).

## [2026-12-01] setup | Release 1.3.0

The minor release 1.3.0 holds:

- Notes are parsed in the render worker pool with a time limit, a write stores its text first and its metadata after the parse, and changes to a note take turns ([decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), migration `0024`).
- A note page parses its note once ([decision 0139](decisions/0139-a-note-page-parses-its-note-once.md)), and an unclosed inline footnote between text renders in linear time.
- Note names: every name reaches its note, unsafe names are refused, and stored paths take Unicode NFC and a lower-case `.md` ([decision 0137](decisions/0137-note-names-and-the-addresses-that-reach-them.md), migration `0025`).
- The inline footnote scanner reads one more input as Obsidian does, and a test sends generated inputs through the reader's micromark extensions.
- The note reader marks wide blocks in the next frame after a resize.
- CI trusts only a current green run of the same workflow ([decision 0140](decisions/0140-ci-trusts-only-a-current-green-run-of-the-same-workflow.md)), and the rules of `main` require an up-to-date branch and a linear history.

Visible changes:

- A newline inside an inline footnote `^[…]` now breaks its line, as in the rest of the note; before, it was dropped and the words on each side were joined.
- Migration `0025` renames a note or folder whose path in NFC, or with `.md` in lower case, is already taken: it takes " (2)", " (3)" and so on, as decision 0137 says. It logs only the number of changed and renamed paths. Rehearsed on a copy of the development database with such twins; a second run changes no row.
- A write answers after at most 2 s of parse; until the parse ends, `get_note_metadata` can answer that the metadata is pending.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.3.0` on this commit makes CI publish the image `1.3.0`. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit and before the tag.

Pages: none.

## [2026-12-01] feature | Guides named after the assistants, and a guide for terminal coding agents

Issue [#95](https://github.com/Boathouse-Group/caderno/issues/95). The Le Chat guide became Mistral Vibe (`/ligar/mistral-vibe`: Vibe Work on the web and Vibe Code, "formerly Le Chat" once), the VS Code guide became GitHub Copilot (`/ligar/github-copilot`: VS Code, Copilot CLI, Visual Studio, a token for JetBrains, Xcode and Eclipse, and the cloud agent's OAuth limit), and a new guide covers terminal coding agents (`/ligar/terminal-agents`: any agent, a token, OpenCode, Oh My Pi, Pi, Hermes Agent and herdr). The old addresses redirect with 308. These three guides show the day their steps were checked against the official documentation, 2026-12-01, from a research pass on the vendors' own pages; no client was tried against the app.

Pages: [onboarding](features/onboarding.md), [connections and OAuth](features/connections-and-oauth.md), [public site](features/public-site.md).

## [2026-12-01] fix | The notes sidebar lists every note

Issue #103, since 1.0.0. The notebook layout loaded the sidebar's notes with `listNotes(scope, { limit: 500 })`, which sorts by path and cuts at 500, while every folder was loaded: in a notebook with more than 500 notes, the folders whose paths sort after the 500th note showed none of their notes. The layout now calls `listNotePaths`, made for the tree: every visible note of the notebook and of the accepted shares (mount paths), with only the path of each note, and no cap: for 5,000 notes with paths of about 65 characters the list is about 450 KB before compression, and the responses are compressed. The sort by last change (#100) brings back the time of the last change, and loading the tree folder by folder is the plan for very large notebooks (#104). It keeps the rules of `listNotes` (scope, private folders, shares, deleted notes). `listNotes` and its other callers (the connector's `list_notes`, the folder page) keep their limits. A test inserts more than 500 notes and checks the layout's data for the note that sorts last, for a share and for deleted notes; it failed before the change.

Pages: [notes and folders](features/notes-and-folders.md).

## [2026-12-01] setup | Release 1.3.1

The patch release 1.3.1 holds:

- The assistant guides named after the assistants (#95): Mistral Vibe (formerly Le Chat), GitHub Copilot (VS Code, Copilot CLI, Visual Studio, JetBrains, Xcode and Eclipse, and the cloud agent with a token), and a new guide for terminal coding agents (OpenCode, Oh My Pi, Pi, Hermes Agent, and multiplexers such as herdr). Each shows the date its steps were checked. The old addresses `/ligar/le-chat` and `/ligar/vscode` redirect to the new ones.
- The notes sidebar lists every note (#103); before, a notebook with more than 500 notes showed some folders without their notes.

`AGENTS.md` now asks for a milestone on every issue when it is opened: a concrete batch, and "Later" only when it is unsure whether we do the issue at all.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example` and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.3.1` on this commit makes CI publish the image `1.3.1`. It has no new migrations. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit and before the tag.

Pages: none.

## [2026-12-01] fix | Less work per note page, and three rare rendering cases

Issue [#67](https://github.com/Boathouse-Group/caderno/issues/67). The new rules are in [decision 0143](decisions/0143-formula-limit-and-parallel-embed-reads.md); decisions 0131, 0132 and 0135 keep their text and say they are partly superseded.

- The link targets already come from the tree that the render then uses ([decision 0139](decisions/0139-a-note-page-parses-its-note-once.md)): `render-cost.spec.ts` counts one parse per note of a page. No change.
- The embedded notes of one level resolve their links and are read 4 at a time, and a page reads each notebook's folder flags and the reader's mounts once (`PageReads`), read at the first read of the page and kept for the deeper levels, so a share revoked or a folder made private before that read is seen; a failed read is dropped, not kept. Up to 4 reads run at once, and each one that ends starts the next. The scope checks are the same. A page of 6 embedded notes made 24 queries one after the other, and makes 13, with 4 at most at once (`note-html.spec.ts` counts them and the reads in flight, and checks that an embed the reader cannot open stays hidden).
- A heading with math gets its id from the formula's source (`h-energy-emc2`), so an old link with the old fragment no longer jumps to it. Math inside a wikilink stays its text, so `[[#Energy $E=mc^2$]]` opens the heading, and a section embed finds a heading by its words as before and, when none has them, by its slug, so a heading with math is found. A ` ```math ` block is a code block, as in Obsidian. A `summary` outside a `details` that renders loses its tags and keeps its words.
- A page draws at most 2000 formulas; the rest show their source as code. 250 KB of `$x$ ` took 2.3 s and made 12 MB of HTML on the development machine, and takes 0.8 s and makes 3.4 MB.

Pages: [decision 0143](decisions/0143-formula-limit-and-parallel-embed-reads.md), [decision 0131](decisions/0131-obsidian-syntax-in-the-reader.md), [decision 0132](decisions/0132-a-short-allowlist-of-html-in-notes.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | Turns between people in the parse pool, and bounded parse work after a write

Issue [#93](https://github.com/Boathouse-Group/caderno/issues/93), from a review of decision 0138. One person holds at most one render worker, the background parse of a note included: it counts for its shared key and for the note's last writer. The pool's queue takes turns between people in rounds, and priority orders the jobs within a round. A write's own cut parse is the note's first try, and a link rewrite keeps the tries. One write parse per note waits in the queue; the parse of a higher version takes its place, and one of an older version that comes late gives way (30 writes of a 250 KB note on a busy pool: 7.6 MB held and 30 parses before, 0.3 MB and 1 parse after). The background job rotates the first owner between passes and between the turns of a pass. A change waits at most 60 s for its turn, then fails with `busy`, and logs one line without a path; a section edit keeps its parse work within those 60 s (its retries wait for a worker only as long as a page view, and none starts without room for one more parse). A start-up cleanup of skill copies that met a busy note runs again at the next start. A closed pool counts no try. A pass of the job that ends at a busy parse counts that owner as tried, so the next pass starts with the next owner. The tries go up in SQL. Every route that can meet `busy` shows `notes_action_busy` (a zip import lists the note as not imported, with `data_import_busy`). The new rules are in the new [decision 0142](decisions/0142-turns-between-people-and-bounded-parse-work.md), which partly supersedes decision 0138; 0138 keeps its text and gains one line that points to it. No schema change.

Pages: [decision 0142](decisions/0142-turns-between-people-and-bounded-parse-work.md), [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [export and import](features/export-import.md), [index](index.md).

## [2026-12-01] decision | A worker job costs what its heap limit costs

Issue [#82](https://github.com/Boathouse-Group/caderno/issues/82). A new script, `scripts/worker-job-cost.ts`, runs the note page's two jobs on a 250 KB note in the main thread, through the pool and in a probe worker with any heap limits, and compares CPU profiles. The copy of the job data costs under 1 ms, the JIT warm-up only the first two or three jobs of a worker, and the young generation nothing. The old-generation limit of 384 MB costs all of the gap: a targets job takes 277 to 292 ms with it, 214 to 220 ms without it, and 216 ms at 2048 MB. The main thread started with the same limit takes 254 to 257 ms, against 274 to 278 ms through the pool in the same runs. The limits stay, and [decision 0144](decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md) records the numbers; decision 0139 points to it. The worker's job function moved to `run-job.ts`, so the script runs the same code on both threads, and the generated mixed note moved to `mixed-note.ts` for the cost test and the script.

Pages: [decision 0144](decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md), [decision 0139](decisions/0139-a-note-page-parses-its-note-once.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | The worker heap limits hold when the process sets its own heap size

V8's heap size flags, on the command line or in `NODE_OPTIONS`, hold for the whole process and override a worker's `resourceLimits`, so a pool worker got the process's heap size: 1048 MB instead of 432 MB under `--max-old-space-size=1000`. The pool now clears those flags once per process, before it starts its first worker. The main thread keeps its own heap limit, also after a worker started, and the workers get 432 MB with the flag on the command line, in `NODE_OPTIONS`, as `--max-heap-size` or as `--max-old-space-size-percentage`, and with only the old-generation limit set. `pool.spec.ts` checks it in a new Node process. The workers no longer follow a heap flag in either direction (a flag below 384 MB now gives them 432 MB), and the clearing reaches any other worker of the process, which the app does not start. [Decision 0144](decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md) records it, with the alternatives and why `--heap-growing-percent` is not adopted. The hosted service page works out the pod's memory (about 1.41 GB of 1536 MiB), the Kubernetes page, the self-hosting page and the chart's `values.yaml` say a container needs about 1.5 GiB, and the development page names the measurement script.

Pages: [decision 0144](decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md), [hosted service](operations/hosted-service.md), [Kubernetes](operations/kubernetes.md), [self-hosting](features/self-hosting.md), [development](operations/development.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | A slow note holds up only its reader

Issue [#73](https://github.com/Boathouse-Group/caderno/issues/73). The new rules are in the new [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), which partly supersedes decisions 0135 and 0142; both keep their text and gain one line that points to it.

- A text whose job ran out of its time in a worker is remembered for its person for 5 minutes, in the new table `render_timeout` (migration 0026, a new table and its index only). The key is the SHA-256 of the release (`APP_VERSION`), the person's id and the text, so only the same person's request finds it, and a new release starts afresh. Only a job that read that text alone, with no other text before it on the page's time, counts: a note with embeds and a team skill after another skill are not remembered. In that time the note page, the version histories, a built-in skill's page and the team settings show that text as plain text at once, without a worker. A failed lookup is logged and the page renders as usual. The tick deletes the expired rows. A job that never started for lack of time logs `RenderNoTimeLeft`.
- Every job about a stored note names its note to the pool. The note takes no turns: when a job's turn comes while a job of its note runs, it gives way only to the best job of another note that was queued before it, and starts when there is none. So two people on one slow note leave the other worker to a person whose job of another note was queued earlier, and the owner of a shared note waits only for jobs queued before theirs, however many come after it.
- The team settings page renders all team skills within one time limit and one deadline for the wait for a free worker, one after another, and shows the rest as plain text when no worker was free in time.
- The release part of the key is empty in development, in tests and in an image built without `SENTRY_RELEASE`: remembered texts then just expire after 5 minutes.
- An unclosed `^[` repeated was already linear since the 1.3.0 fix: about 0.4 s at 250 KB on the development machine. A test now holds it under 30 times the time of plain text of the same size.
- Some inline constructs, and the check for links inside labels, render in time linear in the size of the note: `linear-inline.ts` reads them with constructs of our own, each read once from left to right, that give micromark's trees, and the renderer has its own handler for footnote references. Its header names the versions of micromark's packages it follows, and a test fails when one changes. Tests compare the trees on generated inputs in both builds of micromark, check that the time of the inline constructs grows with the size of the note, and that trees of many inline nodes turn into HTML in linear time.

Pages: [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0142](decisions/0142-turns-between-people-and-bounded-parse-work.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [index](index.md).

## [2026-12-01] feature | The loading state of a note

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), first step: the loading state, before the browser render exists. `NoteLoading.svelte` takes a loading state and marks its region `aria-busy`. Past 300 ms it shows the logo's mark drawing itself in a loop, with "A carregar a nota…" ("Loading the note…") under it, in place of the old page, and announces that text once through the app's live region. With reduced motion the mark stands still. Today the notebook layout passes it the pending navigation to a note or a built-in skill. A first load shows nothing, since the server sends the page only once the note is rendered.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | The loading state of a note ends when the page is in place

Review of the loading state of a note ([#110](https://github.com/Boathouse-Group/caderno/issues/110)). The new page used to stay hidden until `navigating` ended, which is after SvelteKit restores the scroll and follows a link's heading, so a slow note opened at the top. The column now waits for a note only while the page on screen is the one the navigation started from (`waitsForNote`), and the new page is visible when SvelteKit scrolls. A note that arrives while the loading text waits in the live region cancels it, and one that arrives after it was read out takes it from the region (`clearAnnouncement`). The focus moves to the loading state when it hides the page that held it. The line's crop of the mark has a name in `brand.ts` (`MARK_LINE_VIEWBOX`), checked by `brand.spec.ts` and used by the logo too. A new end-to-end test, `tests/e2e/note-loading.e2e.ts`, delays the data of a note and checks the scroll after going back and the heading of a link.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | The old page keeps its place under the loading state

Second review of the loading state of a note ([#110](https://github.com/Boathouse-Group/caderno/issues/110)). The old page used to be `hidden`, so the document was only as tall as the loader when SvelteKit captured the scroll of the history entry, and Back returned to the top. The old page now stays in the layout, invisible (`visibility: hidden`) and `inert`, and the loading state is `position: sticky` in a layer as tall as that page, so it is in view wherever the person had scrolled. The focus rule and the announcement stay as they were. The column also compares the path and query of the page on screen (`pageKey`) and not the URL object, so a hash change or a shallow state during a navigation no longer ends the wait early. The end-to-end test leaves a scrolled note for a slow one, goes Back and checks the scroll.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-12-01] fix | The loading state of a note follows SvelteKit's arrival signal

Third review of the loading state of a note ([#110](https://github.com/Boathouse-Group/caderno/issues/110)). Comparing the page on screen with the one the navigation started from never ended the wait for a navigation to the address already on screen, so the loading state stayed until after SvelteKit restored the scroll and the focus. The layout now clears an `arrived` flag in `beforeNavigate` and sets it in `onNavigate`, which runs before the new page is put in place (`waitsForNote` takes the flag, and `pageKey` is gone). For screen readers, `aria-busy` moved to the note content alone, the visible line is `aria-hidden`, and the loading state is a named group (`aria-label`); when the focus moves to it, the live region stays quiet so the line is heard once. On a phone the note list closes in `beforeNavigate` when the target is a note. The end-to-end test scopes its locators to the note's title and content, since the sidebar also lists the note.

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-12-02] fix | The linearity tests run a small part of their inputs

The tests of the inline constructs took too long on the CI runner and slowed the tests beside them. `render.spec.ts` now reads 5 constructs at 8 KB and 32 KB, and `linear-inline.spec.ts` compares 1,540 generated inputs instead of 12,300. A new script, `scripts/inline-linearity.ts`, runs every construct at larger sizes and all the generated inputs; it is not part of the test suite. The inputs live in `src/lib/markdown/linear-inline-cases.ts`.

Pages: [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), [development](operations/development.md).

## [2026-12-02] fix | Search excerpts come from plain text stored at write time

Issue [#80](https://github.com/Boathouse-Group/caderno/issues/80). The new rules are in the new [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md), which partly supersedes decisions 0138 and 0142; both keep their text and gain one line that points to it.

- The parse that stores a note's metadata also stores its plain text, from the same tree, in the new column `note.plain_text` (migration 0027, a nullable column and the trigger `note_plain_text_clear`).
- The trigger sets `plain_text` to null when an update changes `content` and leaves `plain_text` as it was, so a write of the previous release (a rollback or a rolling update) never leaves deleted text in an excerpt. The hosted service page says to delete the `note_plain_text_filled` record after a rollback and a new upgrade.
- A search parses nothing. The excerpt job, its priority and its 3 s limits are gone. A note without stored plain text gives its markdown after the front matter, and the text form of every excerpt escapes each `*` and `\`, in a match too, so `**` marks only matches.
- A link rewrite that knows the metadata leaves the note pending, so the background job stores its plain text, and starts the tries of a note that was not pending again. A note restored from the recycle bin without a plain text comes back pending.
- The background job fills the plain text of older notes after the pending notes, within the same 10 s, without marking them pending. A cut parse gets the back-off of a pending note. The job records in `operation_run` when none is left.
- Changes read notes without the `plain_text` column.
- Measured: on 11.3 MB of real markdown the plain text adds 29 % to the `note` table and 25 % to a custom-format dump of it; `note_version` is unchanged, so the whole database grows by less.

Pages: [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md), [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [decision 0142](decisions/0142-turns-between-people-and-bounded-parse-work.md), [architecture overview](architecture/overview.md), [MCP connector](features/mcp-connector.md), [notes and folders](features/notes-and-folders.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-12-02] fix | A value the database cannot store no longer stops the background job

Part of the release 1.4.0 fixes. A value parsed from a note can hold a character that `text` and `jsonb` cannot store, for example in a front matter key or value, a tag or a link. The store failed, the note stayed pending, and the background job threw at that note on every tick, so the pending notes of other people were never parsed, and the fill of the plain text could stop the same way. The rule is in [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md).

- `metaOf` and the stored plain text replace each such character with U+FFFD (`storable`), in keys, values, arrays, tags and links. The same helper makes a string that is not well formed (a lone surrogate) well formed, because `jsonb` rejects it too.
- The job's parse of a pending note and the fill catch a failed store per note. The log has the note's id and the error, through the logger's `serializeError`, which keeps the parameters of a failed query out. The note counts a try with the existing back-off, and the pass goes on with the next note.
- The store after a write (`parseWritten`) and the site's log line of a failed note change (`siteFailure`) log the error the same way.
- A link rewrite of a note that was not pending sets its tries to zero, and only a note that was already pending keeps them.
- The text form of an excerpt also escapes `\`, and a `*` or `\` inside a match too (a match can hold a star, such as a URL path token), and the `search_notes` description says so.
- Tests: "stores nothing the database cannot hold from a parse" (the parse, the job and the fill), "goes on with the pass when one note cannot be stored" (the pending pass and the fill) and "logs the note's id and no note text when the store after a write fails".

Pages: [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md), [index](index.md).

## [2026-12-02] setup | Release 1.4.0

The minor release 1.4.0 holds the speed and fairness work of Batch 6:

- One person holds at most one render worker, the queue takes turns between people in rounds, and the parse work after a write is bounded (#93, [decision 0142](decisions/0142-turns-between-people-and-bounded-parse-work.md)).
- A slow note holds up only its reader: a text that ran out of time is remembered for its person for 5 minutes, one slow note does not take both workers, the team settings render within one budget, and some inline constructs render in linear time (#73, [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), migration `0026`).
- The embeds of a note page are read 4 at a time, a page draws at most 2000 formulas, and three rare inputs render as in Obsidian (#67, [decision 0143](decisions/0143-formula-limit-and-parallel-embed-reads.md)).
- The cost of a job in a render worker is measured, and the worker heap limits hold when the process sets its own heap size (#82, [decision 0144](decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md)).
- Search excerpts come from plain text stored at write time, and a value with a character the database cannot store no longer stops the background job (#80, [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md), migration `0027`).

Visible changes:

- A ` ```math ` fence shows as a code block, as in Obsidian; before, it showed as display math.
- A `<details>` with no end tag shows its tag as text, and a `summary` outside a `details` keeps its words without its tags; before, a stray `summary` element showed.
- Past 2000 formulas on one page, the rest show as code.
- `[[#Energy $E=mc^2$]]` links to its heading. A heading with math gets its id from the formula's source, so an old link to the old fragment no longer jumps to it.
- A note that ran out of time shows as plain text at once for the same person for 5 minutes; before, every view waited up to 15 s.
- A change that waits more than 60 s for its note's turn stores nothing and shows "A note is busy with another change. Nothing was changed. Try again in a moment."; a zip import lists such notes apart.
- Search excerpts are plain text. After the upgrade, an older note shows the text after its front matter until the background job fills it, and `search_notes` escapes the stars and backslashes of the note.

Migrations `0026` (a new table and its index) and `0027` (a nullable column and a trigger) were rehearsed on a copy of the development database: 96 ms in one transaction, `note` locked for about 8 ms, a second run applied nothing, and the queries of 1.3.1 work on the new schema.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.4.0` on this commit makes CI publish the image `1.4.0`. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit and before the tag.

Pages: none.

## [2026-12-02] decision | The browser renderer and its build

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), third step. The renderer moved to `render-core.ts`, which takes KaTeX and Prism as engines; `render.ts` gives it both on the server, and the server's HTML is unchanged. `src/lib/markdown/browser/` runs the same `renderNote` in a module worker from this origin, with `renderInBrowser` for the next step, which wires the pages. Vite builds the worker as ES modules: the first chunk is 297 KB raw and 98 KB gzip, KaTeX loads with math (124 KB gzip), and each Prism language loads in a chunk of its own with the languages that change it on the server, which `scripts/refractor-languages.ts` computes and checks. Two packages resolve to their `worker` build in the client. A corpus of 16 notes gives the same HTML as the server, byte for byte, from the built worker under Node and from the worker in Chromium; a render past its time limit stops the worker. No page uses it yet, and the Content-Security-Policy is unchanged.

Pages: [decision 0149](decisions/0149-the-browser-renderer-and-its-build.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-02] fix | The browser renderer after review

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110). The server's HTML is unchanged, except that a code block inside a Markdown fence named like an object property now renders as an unknown language instead of failing, on the server and in the browser. `stopBrowserRenderer` settles the running render as `aborted`, and an aborted call that waits leaves the queue at once. A Markdown block lists the languages of its fences ahead, so a note with them renders once, and the time limit counts all runs together. The closures check compares how each language colours a mixed sample and that each closure is closed. A reply the worker cannot read fails the render at once, and a job that throws fails its call without stopping the queue. The decision names the risk of a tab left open across a deploy.

Pages: [decision 0149](decisions/0149-the-browser-renderer-and-its-build.md), [architecture overview](architecture/overview.md).

## [2026-12-02] feature | The note page reads what the write stored

First step of issue [#110](https://github.com/Boathouse-Group/caderno/issues/110) (render notes in the browser). The rules are in the new [decision 0146](decisions/0146-the-note-page-reads-what-the-write-stored.md), which partly supersedes decisions 0135, 0138, 0139 and 0148; they keep their text and gain one line that points to it.

- A page view of a stored note runs no parse in the server's pool, and only the render is left there. The write's parse also stores the page metadata in the new column `note.page_meta` (migration 0028, a nullable column only): the title the text gives, the description, the properties in the order of the front matter, the link and embed targets apart from the note's place, and the hash of the text it came from. The page takes the targets of the note and of its stored embeds from it, from the path the note has for the reader. A pending note, or one without page metadata, is parsed as before, and the page looks the same.
- Only the write's parse and the background job's parse list the targets, in the same job as the plain text, and the worker lists them only when the analysis took less than half of the job's time limit and no earlier parse of the text was cut. A read's parse of a pending note stores its front matter, tags and links and leaves it pending for the job, unless the job has given up on it.
- One fill, `fillStoredValues`, takes the place of `fillPlainTexts`: one parse per note for the plain text and the page metadata it lacks, in batches of 500 by id with the cursor kept in the process, in turns between owners inside the batch, without marking the note pending. A cut parse counts a try with the back-off of decision 0148. A pass that reaches the end of the table records `note_plain_text_filled` and `note_page_meta_v1_filled` apart, each when no note lacks its value.
- The page metadata carries `PAGE_META_VERSION`. A value of another version counts as missing for the page, the fill and the restore, and the name of the record of the fill's end carries the version. The rule is to raise it whenever the stored shape or the parse behind it changes.
- Migration 0028 sets a 1 s lock wait on `note` around its statement, as migrations 0023 and 0027 do.
- A restore from the recycle bin brings a note back pending when it lacks the plain text or the page metadata.
- `storable` makes the page metadata storable too, and the properties come from the storable front matter. Front matter whose parsed value is much larger than its text reads as empty.
- The changes read `note` without `page_meta`, and only the note page reads it and hashes the text to check it.
- The hosted service page says what the column adds to the dumps and how the fill runs after migration 0028.

Pages: [decision 0146](decisions/0146-the-note-page-reads-what-the-write-stored.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0138](decisions/0138-notes-are-parsed-in-a-worker-too.md), [decision 0139](decisions/0139-a-note-page-parses-its-note-once.md), [decision 0148](decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-12-02] feature | The note page renders in the browser

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), fourth step. The rules are in the new [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md), which partly supersedes decisions 0135 and 0139; they keep their text and gain one line that points to it.

- The note page's load sends the markdown and `render` (the `NoteContext` of `noteRenderInput` for this reader and the page's words), and no HTML. A page view of a stored note runs no job in the pool. A remembered time-out, a note the background job gave up on, and a cut parse or `targets` job give `render: null`, and the page shows the plain text under the notice.
- `NoteBody.svelte` renders it with `renderInBrowser` and shows the plain text for `timed-out` and `failed`. `plainNoteHtml` moved to `src/lib/notes/plain-note.ts` for both sides.
- `NoteArrival` (`src/lib/notes/arrival.svelte.ts`) keeps the loading state over a note page until its first HTML, a first load included, and then does the scroll of the history entry or the fragment's heading.
- Without JavaScript the note shows as plain text, from a `noscript` element.
- The page data of a 100 KB note went from 523 KB to 102 KB (51 KB to 20 KB gzip).
- New tests: `NoteBody.svelte.spec.ts`, `arrival.svelte.spec.ts`, `tests/e2e/note-render.e2e.ts`, and cases in `note-page.spec.ts` and `note-html.spec.ts`.

Pages: [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0139](decisions/0139-a-note-page-parses-its-note-once.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [index](index.md).

## [2026-12-02] fix | Review of the note page's render in the browser

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), fourth step, after its review. [Decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md) states the new rules.

- The render worker's chunks keep their module's name in the build (`workerChunkNames` in `vite.config.ts`), so the end-to-end test blocks the KaTeX chunk in the build too.
- The note page keeps `NoteBody` mounted while the editor is open, so Save and Cancel no longer empty the note. The tab keeps the HTML of the last 4 render inputs.
- A navigation to a note page waits from `onNavigate` until the note's first HTML, so the loading state no longer goes off and on, and screen readers hear it once. A first load or a reload shows the loading state over the note's body only. A wait now ends when the page data turns the render input to null.
- A note the background job gave up on is one that is still pending; its page keeps its stored title, metadata and moved-links notice (`keptNoteMeta`).
- A render that times out or fails is reported to Sentry once per page view, without the path or the text. After a part did not load, a tab on an older release reloads once per address.
- New tests: `render-problem.spec.ts`, `rendered-html.spec.ts`, `render-job.spec.ts`, and cases in `note-page.spec.ts` (an embed of an embed through a share and a private folder, from the review), `note-parse.spec.ts`, `NoteBody.svelte.spec.ts`, `arrival.svelte.spec.ts` and `note-render.e2e.ts`.
- Owner decision: the loading state covers a note's body only, on a first load and on a navigation alike. The notebook column has no cover. On a navigation the new note's header shows as soon as its data arrives, and the old body is hidden from the start of the navigation. `NoteArrival` times one wait for both bodies, so the loading state passes on with no gap and one announcement. `waitsForNote` and the column's cover are gone.
- A wait that no note holds no longer stays on after a superseded navigation or a same-address click during a first load. A page-data reload with an equal input keeps its render in flight (`NoteBody` tracks the render key). The hidden body shows no loading state while the editor is open. The feature page's loading-state rules agree with the code.
- The renderer's core loads in the background at idle time once the notebook has loaded (`preloadRendererWhenIdle`), once per page life, with no effect on the first page's render. The limits stay.
- New tests: the report of a failed render in `NoteBody.svelte.spec.ts`, `preload.browser.spec.ts`, and cases in `NoteLoading.svelte.spec.ts`, `arrival.svelte.spec.ts`, `render-in-browser.browser.spec.ts` and `note-render.e2e.ts`.
- The start of a wait in `NoteArrival` is reactive, so a body that waited earlier no longer shows the loading state at once on a later navigation. `NoteArrival` holds the screen readers' line: one timer per wait, started with the wait and cleared when it ends, so the line is read out once for a first load, for a navigation with the focus in the body and for a handover within 100 ms. A standalone `NoteLoading` keeps its own line. The module-level "announced for" mark is gone.
- A body that mounts with its HTML during a pending navigation does not cover it. The note's body is a `flow-root` box again, so the margin of its last block (the footnotes) stays inside the box, as when it was a flex item. The body's `visibility` no longer transitions: with reduced motion every element has a 0.01 ms transition, which kept the body hidden for one frame after the loading state went. The preload can run again when its layout left before the idle callback ran. The Edit button cannot be clicked during the page transition in 1.4.0 either (the transition code is unchanged), so nothing changed there.
- The waiting body is hidden with `opacity: 0` on the loading state's content box, and no longer with `visibility: hidden`. `visibility` inherits, so with reduced motion every element under the box kept its own 0.01 ms transition and painted hidden for one frame after the loading state went. `opacity` does not inherit and the box has no transition. `inert` still keeps the body out of the accessibility tree, off the pointer and off the keyboard. A new case in `NoteLoading.svelte.spec.ts` checks that no element under the box transitions when it shows.
- Speed, tried and dropped: laying out only the blocks near the window (`content-visibility` with an idle pass) and starting the parts from a scan of the texts. The first could not return Back, Forward and a reload to the same place without holding the scroll frame by frame; the second is dropped by the owner. A history entry's scroll stays SvelteKit's, and a Back after a link to a heading in the same note returns to where that link was. The scroll `NoteArrival` does when the HTML is in place is instant, whatever the app's smooth scrolling says. See [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md), alternatives.
- New tests: two cases in `arrival.svelte.spec.ts` (the scroll of an entry placed once, and no later link navigation returned to an earlier Back) and the Back cases of `note-render.e2e.ts`.

Second review of the same step:

- The note page parses a note the background job gave up on again, as before this step (the pool's fallback, read priority, per-person fairness), unless the text ran out of time for the reader in the last 5 minutes. A successful parse ends the pending state and the note renders in the browser; a cut one shows the plain text with the stored metadata. `ParseGaveUp` is logged once per note in a process.
- The body marks its content busy only after it mounted, so the HTML from the server has no `aria-busy` for a page without JavaScript. The loading state covers the HTML on screen when the render of a changed text (a save, a refresh) passes 300 ms. The editor open means no loading line for screen readers.
- A tab that already saw a render fail shows the plain text at once on Back, Forward or a link to the same note. The reload after a deploy never happens while the editor is open, and asks again just before it. The tests of the plain-text fallback look at the body's direct children, since the browser parses the `noscript` content as elements.
- Sentry: a load failure that leads to the reload is not reported, and a failure in the worker has the error's name as a tag. Without a DSN a self-hosted instance has no trace of a browser render failure; the hosted-service and self-hosting pages say so.
- `kit.version.pollInterval` is 5 minutes, so a tab left open across a deploy goes to a full page load on its next navigation. For the release notes: tabs left open across the 1.5.0 deploy still run the old components and can fail on the new page data until they are reloaded.
- New tests: `note-body-ssr.spec.ts`, and cases in `NoteBody.svelte.spec.ts`, `arrival.svelte.spec.ts`, `render-problem.spec.ts`, `rendered-html.spec.ts`, `note-render.spec.ts` (Sentry), `render-in-browser.browser.spec.ts` and `note-page.spec.ts`.

Pages: [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [hosted service](operations/hosted-service.md), [self-hosting](features/self-hosting.md).

## [2026-12-02] fix | CI of the note page's render in the browser

- The end-to-end tests that read a note without JavaScript now expect the plain text of decision 0150: the link of a moved note and of a moved folder are checked in the text of the note, and the width test measures the column and the plain-text block. The Back test that left from the notes home no longer waits for a loading state, since that page has no note body to cover and the tab still holds the note's HTML.
- The `NoteBody` story gives the render input to the body in a template, since Storybook makes each arg reactive state and a worker's message cannot carry its proxies. The story of the time limit renders a note of plain paragraphs, and the waits stay under the test time of 15 seconds.

Pages: [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md).

## [2026-12-02] feature | History and skill pages render in the browser

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), fifth step. [Decision 0151](decisions/0151-history-and-skill-pages-render-in-the-browser.md) states the rules, and partly supersedes decisions 0135, 0139 and 0145.

- Both version histories and a built-in skill's page send the markdown and a render input with no other note, and render through `NoteBody`. A version that ran out of time for the reader a moment ago comes as plain text from the server. A version page's title is the note's stored title, with no parse.
- The team settings page sends each team skill's name, description and path, and no rendered text, which it never showed.
- No page view renders on the server. The `render` job kind, `renderInWorker`, `renderAllInWorker` and `versionPage` are gone, and the `targets` job keeps no tree. The pool keeps the parses and the note page's `targets` jobs, with its turns between people.
- `scripts/worker-job-cost.ts` measures a parse job in place of the render job.
- New tests: `history-page.spec.ts`, `team-pages-render.spec.ts`, `history-page.svelte.spec.ts`, `skill-page.svelte.spec.ts`, `tests/e2e/history-skill-render.e2e.ts`, and cases in `skills-folder.spec.ts`, `note-render.spec.ts` and `timeouts.spec.ts`.

Pages: [decision 0151](decisions/0151-history-and-skill-pages-render-in-the-browser.md), [decision 0135](decisions/0135-notes-render-in-a-worker-with-a-time-limit.md), [decision 0139](decisions/0139-a-note-page-parses-its-note-once.md), [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), [decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [versions and activity](features/versions-and-activity.md), [skills](features/skills.md), [development](operations/development.md).

## [2026-12-02] fix | Review of the history and skill pages' render in the browser

Issue [#110](https://github.com/Boathouse-Group/caderno/issues/110), fifth step, after its review and two owner decisions. [Decision 0151](decisions/0151-history-and-skill-pages-render-in-the-browser.md) states the new rules.

- Owner decision: a history page shows the version's own title. The browser's render job gives it with the HTML, by `analyzeNote`, from a part that loads on demand with the YAML reader. The heading and the tab show the note's file name until then. The back link names the note by its title now. The server sends nothing for the version's title.
- Owner decision: page views render in the browser, and the note page keeps its fallback in the pool for a note whose stored page metadata is missing or comes from another text, and for a note without stored targets, with the turns between people.
- The history pages read no memory of time-outs: the browser never reports a time-out back.
- `getVersion` reads three fields of the stored page metadata, not its targets, and takes the stored front matter `title` when that metadata comes from another text.
- The pool's workers import `render-core.ts`, so they never load KaTeX or Prism. `WIKILINK` and `INLINE_TAG` moved to `link-syntax.ts`, so the browser's renderer core does not load `extract.ts`. `noteLogId` is gone.
- New tests: `run-job-engines.spec.ts`, and cases in `render-job.spec.ts`, `rendered-html.spec.ts`, `history-page.spec.ts`, `history-page.svelte.spec.ts` and `history-skill-render.e2e.ts`.

Second review of the same step:

- `NoteArrival` moved from the notebook layout to the root layout, so the history pages find it too: a reload, an uncached Back or Forward and a heading in the address reach their place once the version is in the page, as on the note page. The note page's behaviour is the same.
- The heading of a version keeps its height when the file name gives way to the title (a test with glyphs of other fonts).
- The pool only parses now: the architecture overview, the Kubernetes and self-hosting pages, the hosted-service page and the Helm values say "parse worker" where they said "render worker".
- New tests: the scroll cases and the heading case in `history-page.svelte.spec.ts`, and a reload and a fragment step in `history-skill-render.e2e.ts` (not run locally).

Third review of the same step:

- A history page keeps the title with the key of the body that gave it, so following the link of the version on screen no longer drops it to the file name.
- A version's title shows once: the worker reads it from the render's own parse (the leading heading alone is read again as the server reads it) and renders with it as the page's title, so the body leaves out the heading that holds it. The text is parsed once for both.
- The worker sends the title before the render, so a render that fails or times out has it, and the tab keeps it with the plain text of a failed input.
- The back link keeps its fallback for a note whose parse is not stored (front matter `title`, else the file name): the first `# heading` needs a full parse. Decision 0151 says so.
- Both history routes are in `rendersNote`, so the version on screen is covered from the start of the navigation.
- New tests: cases in `render-job.spec.ts`, `render-in-browser.browser.spec.ts`, `NoteBody.svelte.spec.ts`, `rendered-html.spec.ts`, `loading.spec.ts`, `history.spec.ts` and `history-page.svelte.spec.ts`, and `team-history-page.svelte.spec.ts`.

Pages: [decision 0151](decisions/0151-history-and-skill-pages-render-in-the-browser.md), [decision 0145](decisions/0145-a-slow-note-holds-up-only-its-reader.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [versions and activity](features/versions-and-activity.md), [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] setup | Release 1.5.0

The minor release 1.5.0 moves the render of notes to the reader's browser (#110). A slow note then costs only the tab of the person who opens it, and a page view no longer takes a worker on the server:

- The note page reads the page metadata that the write stored, and a background job fills it for older notes ([decision 0146](decisions/0146-the-note-page-reads-what-the-write-stored.md), migration `0028`).
- The browser renders a note in a web worker with the same syntax, allowlist, sanitiser and limits as the server. Formulas and code colours load only when a note needs them ([decision 0149](decisions/0149-the-browser-renderer-and-its-build.md)).
- The note page renders in the browser, with a loading state past about 300 ms ([decision 0150](decisions/0150-the-note-page-renders-in-the-browser.md)).
- The version histories and the built-in skill pages render in the browser. The server's pool now only parses, and the note page keeps a server parse as a fallback ([decision 0151](decisions/0151-history-and-skill-pages-render-in-the-browser.md)).

Visible changes:

- While a note renders for more than about 300 ms, its body shows the animated logo and "Loading the note…". The title, the tags and the actions stay usable. With reduced motion the logo stands still, and screen readers hear the line once.
- On a click to another note, the header of the new note shows as soon as its data arrives, and the old note's body never shows under it.
- Back, Forward and a link to one of the last notes opened in the tab show the note at once. A note that failed to render in the tab shows as plain text at once.
- A link to a heading scrolls to it at once, without the smooth scroll.
- Without JavaScript, notes, versions and skills show as plain text.
- A version in the history shows its own title in a heading above its date.
- A slow note no longer slows the server: past 15 s of render work in the browser, it shows as plain text under its notice.

Tabs left open across the deploy run the old page code, and can show an empty note body until the reader reloads.

Migration `0028` (a nullable `jsonb` column with no default and no index) was rehearsed on a copy of the development database: 12 to 13 ms in one transaction, `note` locked for about 8 ms, a second run applied nothing, every other value stayed the same, and the queries of 1.4.0 work on the new schema.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.5.0` on this commit makes CI publish the image `1.5.0`. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: none.

## [2026-12-02] decision | The app runs more than one process

Points 1 to 5 of [#101](https://github.com/Boathouse-Group/caderno/issues/101), checked in the code first ([decision 0152](decisions/0152-the-app-runs-more-than-one-process.md)):

- Migrations take turns under the advisory lock 7100404, so two processes that start together apply each migration once.
- `setEmailLocale` reads the stored language and writes only on a change; the per-process cache in `hooks.server.ts` is gone.
- The background parse after the tick runs under its own lock, in one process at a time.
- More than one app process needs the auth secret and every setting in the environment, with no settings volume. A process lock refuses a settings-file secret beside a process with another secret, and a settings save while another process runs.
- Point 5 needed no change: a pinned `ORIGIN` needs no address proof, and a save beside another process is refused first.
- The hosted service is to run two replicas with anti-affinity, a PodDisruptionBudget and a rolling update, from manifests outside this repository. The replicas will cover deploys and the loss or drain of a node, and not a failure of the site or of the hardware both nodes depend on, which the encrypted off-site backup copy covers.

New tests: the concurrent case in `migrations.spec.ts`, `send.spec.ts`, the concurrent pass in `service.spec.ts`, the lock assertion in `engine.spec.ts`, `processes.spec.ts`, and `AUTH_SECRET_FROM_FILE` in `settings-file.spec.ts`.

Pages: [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), [architecture overview](architecture/overview.md), [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] setup | A restore runbook and a restore test

[#126](https://github.com/Boathouse-Group/caderno/issues/126). The new [restore](operations/restore.md) page gives the restore of a database from a dump for Compose and Helm, and the order for the hosted service: stop the app, keep the hashes of the accounts deleted since the dump, restore into a new database, check it, switch by renaming, delete those accounts again while the app is still stopped, start the app, check, clean up. `pnpm test:selfhost` now runs the Compose steps as written on generated data (200 people, 5 000 notes with 3 versions each, shared folders, notes in the recycle bin, two accounts deleted after the dump). Locally the dump was 34 MB, `pg_restore` took 3.9 s and the runbook 12.3 s from the stop until the app was healthy. The Helm commands follow the same steps and have not run against a cluster.

Pages: [restore](operations/restore.md), [testing](operations/testing.md), [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] setup | A rollback runbook and a line on the schema in each release

[#127](https://github.com/Boathouse-Group/caderno/issues/127). The new [rollback](operations/rollback.md) page gives the way back to the previous release for Compose and Helm: which image, the migrations that stay applied and why the previous release runs on them, when a restore is needed instead, the checks after the start, and the step after a rollback across 1.4.0. A table records, per release, whether the previous release runs on its schema (1.5.0 and 1.4.0: yes). The release steps in [self-hosting](features/self-hosting.md) now require that line in each release's notes and in the table.

Practised once, from 1.5.0 back to 1.4.0 and forward again, on a throwaway Compose install with the published images and generated data: 1.4.0 applied nothing, started healthy in 9 s, and a person signed in and read a note. The Helm steps were not practised.

Pages: [rollback](operations/rollback.md), [restore](operations/restore.md), [self-hosting](features/self-hosting.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] fix | The Helm steps of the restore and rollback pages are not practised yet

Both pages mark their Helm steps "not practised yet" and link [#128](https://github.com/Boathouse-Group/caderno/issues/128), which practises them on a throwaway cluster.

Pages: [restore](operations/restore.md), [rollback](operations/rollback.md).

## [2026-12-02] fix | The findings of the review of the batch 7 changes

- The process lock is checked and taken again when its connection broke (a restart of the database, a terminated backend), and its connection lives on `globalThis`, so a reload in development does not leak it.
- The connections that hold advisory locks (the process lock, the migrations and the lock pool) set TCP keepalives, so a dead peer frees its locks within about a minute. The migration connection is never retired.
- The migration lock is tried first, a wait is logged and ends after 2 minutes with a failed start. The process lock is taken before the migrations.
- The reparse lock stays off the lock pool.
- `hooks.locale.spec.ts` replaces the language test that passed on `main` too. `hooks.order.spec.ts`, `locks.spec.ts` and `restore-runbook.spec.ts` are new.
- The restore page: the people count leaves out team spaces, the order of the release for step 6, how to resolve a refusal with the app stopped, a security context for the Helm pod, a wait that works when no pod is left, the generated data's numbers and tables. The rollback page names the one command that starts containers.
- Compose and the chart do not support more than one process as shipped. The wording about the hosted service's replicas no longer names hardware.

Pages: [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), [architecture overview](architecture/overview.md), [restore](operations/restore.md), [rollback](operations/rollback.md), [self-hosting](features/self-hosting.md), [Kubernetes](operations/kubernetes.md), [hosted service](operations/hosted-service.md), [testing](operations/testing.md).

## [2026-12-02] fix | The process lock is kept by a timer and carries the reparse lock

- A process checks every 30 s that it still holds its process lock and takes it again when it does not, so after a restart of the database or a terminated backend another process cannot save settings, and one with another file secret cannot start, for longer than that. Before, the lock came back only when the process saved settings itself. The timer is `unref`ed, one per process on the `globalThis` slot, and cleared at shutdown.
- The connection of the process lock sets a `statement_timeout` of 5 s, so a check on a half-open connection after a failover ends; a check that fails leaves the lock marked lost until the next one succeeds.
- The reparse lock is taken and released on the process lock's connection, so a tick opens no connection (it opened one every minute, about 1,440 a day) and the pass runs on the normal pool. A process whose lock connection is lost skips the pass for that tick.
- [Decision 0152](decisions/0152-the-app-runs-more-than-one-process.md): the connection count now says what the code does (the process lock, which also carries the reparse lock), and the two replicas of the hosted service are planned, not running: the manifests are prepared and not applied. The same change is made in the [hosted service](operations/hosted-service.md) page and in the entries above.

Pages: [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] decision | App processes are tracked by a heartbeat row, and the email language is written when it changes

A design review replaced the process lock, whose edge cases two review rounds kept finding, with a simpler design. Decision 0152 is not released yet and is corrected in place.

- Each app process has a row in the new table `app_process` (migration `0029`): a random id, an HKDF fingerprint of the auth secret and `seen_at`, written after the migrations under a transaction advisory lock, kept fresh every 20 s and deleted at shutdown and before the restart after a save of the settings. A row not seen for 60 s is a process that ended. The two refusals stay: a settings-file secret beside a fresh row with another fingerprint, and a save of the settings while another process's row is fresh. A process that crashed blocks them for up to 60 s, and a refused process has already migrated.
- The dedicated connection of the process lock, its timer and its statement timeout are gone. The background parse tries its lock on a connection reserved from the lock pool (`withAdvisoryLockIfFree`), whose size goes from 4 to 5.
- The email language is no longer handled per request: `/locale` writes it for a signed-in person, and every sign-in writes the language cookie's value (`session.create.after`). `setEmailLocale` is one upsert.
- Multi-process Kubernetes manifests need a `startupProbe` longer than the 120 s migration wait, since adapter-node opens its port only after `init`. The rollback table has the next release: 1.5.0 runs on its schema.

Pages: [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), [architecture overview](architecture/overview.md), [self-hosting](features/self-hosting.md), [i18n](features/i18n.md), [Kubernetes](operations/kubernetes.md), [rollback](operations/rollback.md), [testing](operations/testing.md), [index](index.md).

## [2026-12-02] fix | The process row's waits are bounded and the migration lock stays on one connection

- The delete of the process row waits at most 1.5 s before the restart after a save of the settings and 1 s at shutdown, before the pools close, so a half-open connection cannot hold either up. The shutdown budget comment says what happens when all steps run to their bounds.
- The migration client ends itself when its connection closes, so a connection that breaks between the lock and the migrator fails the start instead of migrating on a new connection without the lock. Drizzle's migrator cannot run on a reserved connection of postgres.js.
- The background parse's try-lock has a connection of its own, created by its first call, and the lock pool for Stripe's waits is back at 4 connections, so the pass never queues behind the waits. A failed release of an advisory lock is logged and never hides the result.
- The registration of a process runs under a 10 s lock timeout. A heartbeat that puts its row back beside a fresh row with another fingerprint logs an error. `/locale` always redirects, even when the write of the email language fails.
- Decision 0152 said the registration was one short statement: it is a transaction of up to six statements under an advisory lock. The connection counts and the pool sizes are corrected there and in the architecture overview.
- `app_process` has a `host_name` column (migration `0029`, changed in place since it is not released). A process takes over the row of the same host name and fingerprint, its own previous run, so a single-process install saves right after a crash. The cases this does not cover are written in decision 0152 and [self-hosting](features/self-hosting.md).
- The message of a refused save ends with a sentence that says to try again in a minute after a restart (en and pt-pt).

Pages: [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), [architecture overview](architecture/overview.md), [self-hosting](features/self-hosting.md).

## [2026-12-02] fix | A long press on an action does not run it when the browser's click comes late

Issue [#119](https://github.com/Boathouse-Group/caderno/issues/119): the long-press check of `tests/e2e/note-layout.e2e.ts` opened the rename dialog once in CI. Chrome sends a click after a touch shorter than its own long press, in a later task than the `pointerup`. `bindHold` from `@ui-sdk/core` drops that click only until its next `setTimeout(0)`, so on a slow device or runner the click ran the action after the tooltip showed. The trace of the failed run shows the tooltip visible about 820 ms after `touchStart`, a `touchEnd` that took 78 ms, and the dialog open in the next screenshot.

- `holdForTooltip` (`src/lib/components/ui/hold-for-tooltip.ts`) wraps `bindHold` for every tooltip trigger with a long press: the note's actions, the text size buttons, the favourite star of Home and the folder page's toggles. It drops the one click of the pointer that held, whenever it comes; the next press on the trigger forgets it, and a click from the keyboard or another pointer runs.
- `hold-for-tooltip.spec.ts` runs the real `bindHold` and pins the rule: a click that comes after `bindHold`'s guard is still dropped, a short tap runs, a mouse is left alone.

Pages: [design system](features/design-system.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-02] feature | The privacy policy names the encrypted copy of the backups in Cloudflare R2

The privacy policy, in both languages, now says that an encrypted copy of the backups is kept with Cloudflare R2 in the European Union, encrypted before it leaves the company's servers so that Cloudflare cannot read it, and the Cloudflare processor entry says it stores that copy in its European Union region. Cloudflare was already one of the four processors, so their number is unchanged. Last updated: 2 December 2026. The pages that list where the hosted service keeps data say the same.

Pages: [public site](features/public-site.md), [directory listing](operations/directory-listing.md), [hosted service](operations/hosted-service.md).

## [2026-12-02] setup | Release 1.6.0

The minor release 1.6.0 lets the app run more than one process on one database ([decision 0152](decisions/0152-the-app-runs-more-than-one-process.md), migration `0029`), and adds the runbooks for a restore and a rollback:

- Migrations take turns under an advisory lock, so two processes that start together apply each migration once. A process that finds another one migrating waits up to 2 minutes, then fails its start and the platform restarts it.
- The background parse after the email tick runs in one process at a time.
- Each process keeps a row in the new table `app_process`, refreshed every 20 s and deleted when it stops, so a process knows when another one serves the same database.
- A person's email language is written when they choose a language while signed in, and at each sign-in from the language cookie ([i18n](features/i18n.md)).
- The [restore](operations/restore.md) runbook ([#126](https://github.com/Boathouse-Group/caderno/issues/126)) and the [rollback](operations/rollback.md) runbook ([#127](https://github.com/Boathouse-Group/caderno/issues/127)), with a line per release on whether the previous release runs on its schema. Their Helm steps are not practised yet ([#128](https://github.com/Boathouse-Group/caderno/issues/128)).

Visible changes:

- In the setup wizard and the Admin tab, a save of the instance settings is refused while another process of the app serves the install, with "Another process of the app serves this install, and a save here would change this process only. With more than one process, set these settings in the environment of each one. If the app restarted in the last minute, try again in a minute."
- A process whose auth secret comes from the settings file does not start while another process on the same database runs with another secret, and its log says to set the same `BETTER_AUTH_SECRET` in the environment of every process.
- A process that waits for another one's migrations logs "waiting for another process to finish its migrations".
- On a touch screen, a long press on a note's actions, the text size buttons, the favourite star of Home or the folder page's toggles shows the tooltip and no longer runs the action when the browser's click comes late ([#119](https://github.com/Boathouse-Group/caderno/issues/119)).
- On the hosted service, the privacy policy says that an encrypted copy of the backups is kept with Cloudflare R2 in the European Union, encrypted before it leaves the company's servers. A self-hosted install has no privacy policy page.

The Compose file and the Helm chart still run one process and do not support more as shipped. An install that runs more needs manifests of its own, with the same auth secret and every setting in the environment of each process ([self-hosting](features/self-hosting.md)).

Migration `0029` creates the table `app_process` (four columns, with a primary key on `id`) and changes no existing table, so it takes no lock on a table that 1.5.0 uses. 1.5.0 runs on this release's schema: it does not read `app_process` ([rollback](operations/rollback.md)).

At the deploy, 1.5.0 writes no row in `app_process`, so the first settings save after the upgrade is not refused because of the old process. After a crash, a save of the settings or a start with another settings-file secret is refused for up to 60 s, unless the process starts again on the same host name with the same secret.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.6.0` on this commit makes CI publish the image `1.6.0`. It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-09] feature | A clearer button opens the navigation on a phone

Issue [#135](https://github.com/Boathouse-Group/caderno/issues/135): on a phone, new users did not understand the button "Notes, search, new note", the only way to search, New note, New folder and the folder tree. The owner chose a new design. Closed, the button says "Open folders and notes" ("Abrir pastas e notas") with a down arrow; open, "Hide the list" ("Esconder a lista") with an up arrow. It is the primary sky button with ink text, the full width of the column, 52 px tall, with 16 px text. The panel, its contents and the layout from 1024 px do not change. `tests/e2e/note-layout.e2e.ts` checks both labels.

In the same issue the owner removed the "Your notes" title from the home page (`/notes`), which now starts at Favourites. The `h1` stays for screen readers only, so the page keeps one heading for them, and the tab title does not change. This closes the open question on whether that title should become "Home".

Pages: [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [home and favourites](features/home-and-favourites.md).

## [2026-12-10] setup | Release 1.6.1

The patch release 1.6.1 holds issue [#135](https://github.com/Boathouse-Group/caderno/issues/135):

- On a phone, the button that opens search, New note, New folder and the folder tree says "Open folders and notes" ("Abrir pastas e notas") with a down arrow, and "Hide the list" ("Esconder a lista") with an up arrow when open. It is the primary sky button, the full width of the column, 52 px tall, with 16 px text.
- The home page (`/notes`) shows no "Your notes" title and starts at Favourites.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.6.1` on this commit makes CI publish the image `1.6.1`. It has no new migrations, so 1.6.0 runs on its schema ([rollback](operations/rollback.md)). It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-10] feature | The weekly summary no longer counts open tasks

Issue [#139](https://github.com/Boathouse-Group/caderno/issues/139): the weekly summary email (B1) had a line with the number of open tasks, every `- [ ]` item in all the notes of the person. The owner removed it, because it made the email feel as if we read the person's notes. The line is gone from both locales, and `runWeeklySummary` no longer runs the query that counted the tasks. The other lines of the email do not change. `weekly.spec.ts` and `tests/e2e/lifecycle-emails.e2e.ts` check that the line is absent.

Pages: [emails](features/emails.md).

## [2026-12-10] setup | Release 1.6.2

The patch release 1.6.2 holds issue [#139](https://github.com/Boathouse-Group/caderno/issues/139):

- The weekly summary email no longer says how many open tasks the notebook has, and the server no longer counts them.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.6.2` on this commit makes CI publish the image `1.6.2`. It has no new migrations, so 1.6.1 runs on its schema ([rollback](operations/rollback.md)). It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-11] feature | The connector deletes folders

Issue [#142](https://github.com/Boathouse-Group/caderno/issues/142): the new tool `delete_folder(path, recursive?)` deletes an empty folder. A folder with content is refused with the number of notes and sub-folders, and with `recursive: true` its notes go to the recycle bin, the folders go and the reply lists the notes. It calls the site's `deleteFolder`, which now also returns the paths of the notes. The refusals for a private, protected or shared folder and for skills share one text, and no reply or error shows a path of the owner's notebook to the recipient of a share. Without `recursive` a note created at the same moment never goes to the recycle bin; as with the site's delete, it can stay live while its folder row goes. An edit of a connection takes its locks in the order a folder delete does, so the two no longer deadlock when the connection itself deletes a folder. The site behaves as before. `src/lib/server/mcp/delete-folder.spec.ts` and `src/lib/server/connections.spec.ts` prove it. The connector docs describe the tool in both languages, and they and the directory listing now say that every change to a note is kept as a version, since a deleted empty folder leaves none.

Pages: [decision 0153](decisions/0153-the-connector-deletes-folders.md), [MCP connector](features/mcp-connector.md), [notes and folders](features/notes-and-folders.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [connections and OAuth](features/connections-and-oauth.md), [architecture overview](architecture/overview.md), [directory listing](operations/directory-listing.md), [owner review](operations/owner-review.md), [index](index.md).

## [2026-12-12] setup | Release 1.7.0

The minor release 1.7.0 holds issue [#142](https://github.com/Boathouse-Group/caderno/issues/142):

- The connector has a new tool, `delete_folder(path, recursive?)`. It deletes an empty folder, refuses a folder with content with the number of notes and sub-folders, and with `recursive: true` sends every note to the recycle bin and lists them ([decision 0153](decisions/0153-the-connector-deletes-folders.md)).
- An edit of a connection and a delete of one of its folders at the same moment no longer deadlock.

An assistant that was connected before the upgrade sees the new tool after its client reads the list of tools again.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.7.0` on this commit makes CI publish the image `1.7.0`. It has no new migrations, so 1.6.2 runs on its schema ([rollback](operations/rollback.md)). It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-12] fix | Errors name the path the caller sees

- In a share or the team space, the errors of the notes service name the `@<name>/…` path, as the replies do. Codes and wording are the same, and errors in one's own notebook are unchanged.
- `actInMount` runs every call of the notes service that the workspace module and the skills make in a mount, and gives the paths of a `NoteError` the mount's form. The type of the `NoteError` constructor keeps new texts in the form this needs, and `src/lib/server/mcp/mount-paths.spec.ts` calls every tool in a share and in a team space.
- The Skills over MCP extension answers an unexpected error with the fixed text of the tools. The log has the details.
- In the settings, the card of a connection names a shared folder and the team space as the person sees them. A chosen folder the person no longer sees reads "a folder no longer available".

Pages: [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md), [connections and OAuth](features/connections-and-oauth.md), [architecture overview](architecture/overview.md).

## [2026-12-12] fix | A search in a mount matches the path the person sees

- In a share and the team space, a search matches the path below the mount and the text of the notes. The hits, their order and the cut at the limit are the same wherever the folder is in its owner's notebook. A search in one's own notebook is unchanged.
- Migration `0030` adds `note.text_words`, the words of the text without the path, set by the trigger `note_text_words_set`. A search in a mount joins them to the words of the path below it (`mountWords`). The background job fills the older notes (`fillTextWords`), at least 2 s in each pass; until then the search parses their text.
- The architecture overview says how a search reads the notes: no index serves it.
- Name filters and searches in a mount count an emoji in the path of the folder as one character, so they match the whole path below it. The notes directly in a folder are counted the same way.

Pages: [decision 0154](decisions/0154-a-search-in-a-mount-matches-the-path-the-person-sees.md), [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-12-12] setup | Release 1.7.1

The patch release 1.7.1 holds two fixes for shares and the team space:

- Every error, and the card of a connection in the settings, name a folder or note as the person sees it, `@<name>/…`.
- A search matches the path the person sees and the text of the notes ([decision 0154](decisions/0154-a-search-in-a-mount-matches-the-path-the-person-sees.md)). A search in one's own notebook is unchanged.

Migration `0030` adds the nullable column `note.text_words` and a trigger that sets it. It reads and rewrites no row, and holds its lock on `note` for milliseconds, with a lock wait of at most 1 s. The background job then fills the older notes, some thousands a minute. Until it ends, a search in a share or team space parses the text of the notes still without it, which takes about 9 s for 5,000 notes. The results are right from the first start. The column takes about as much room as the text of the notes.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.7.1` on this commit makes CI publish the image `1.7.1`. 1.7.0 runs on its schema: the trigger sets the column for its writes too, so nothing is left to do after a rollback and a new upgrade ([rollback](operations/rollback.md)). It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite ran in the CI of the branch's pull request before `main` moved to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-12] fix | The Back-scroll test waits for the recorded history entry

The end-to-end test "Back returns to the scroll of its entry" waits for the `hashchange` event after the click on a link to a heading, before it goes back ([#132](https://github.com/Boathouse-Group/caderno/issues/132)). The rule of the feature is unchanged, and so is the app.

Pages: none.

## [2026-12-12] fix | Tests that failed in CI, or ran close to their limit, depend less on its speed

Only tests change, and the app is the same.

- The `NoteLoading` tests put `performance` on the fake clock with the timers. The delay counts from `performance.now()`, and on the real clock a part of a millisecond between two reads made the fake timer fire 1 ms early ([#134](https://github.com/Boathouse-Group/caderno/issues/134)).
- The test of every operation on every accepted note name is three tests, on the site and through the connector, and the test of their folders is two. As one, the site's test waited for some 375 commits under the limit of 5 s, and the connector's for some 280 ([#134](https://github.com/Boathouse-Group/caderno/issues/134)).
- The end-to-end test of a render past the time limit answers as a real worker does, in a later task. Its answer came inside `postMessage` before, so the 30 s for loading ended the render in place of the 15 s for working, at the moment the test stopped waiting ([#138](https://github.com/Boathouse-Group/caderno/issues/138)). The test of a navigation to a note uses the same stand-in for the worker.
- A `NoteBody` test measures the time its loading state takes to show. It looked at a set moment before, which a slow runner can miss.
- Two unit tests that ran close to the limit of 5 s do less in it: the unclosed footnotes use half the text, where the code before its fix still fails, and the titles of the corpus load KaTeX and Prism with the test file ([#154](https://github.com/Boathouse-Group/caderno/issues/154)).

Pages: none.

## [2026-12-12] decision | The development names are Caderno

The owner decided to drop the old working name from everything but history ([#152](https://github.com/Boathouse-Group/caderno/issues/152)). The development role, the databases, the CI service and the test emails take the name Caderno. The development page has the steps that move an existing install and keep its data. The app is unchanged.

Pages: [decision 0155](decisions/0155-the-development-names-are-caderno.md), [decision 0054](decisions/0054-product-name-caderno.md), [decision 0075](decisions/0075-the-repository-moves-to-boathouse-group-caderno.md), [decision 0110](decisions/0110-end-to-end-tests-on-their-own-database.md), [development](operations/development.md), [testing](operations/testing.md), [index](index.md).

## [2026-12-12] fix | Deleted notes keep their path when a folder with emoji gets a new name

When a folder got a new name or a new place, its notes in the recycle bin lost characters at the start of their path below the folder when the old path of the folder held emoji ([#147](https://github.com/Boathouse-Group/caderno/issues/147)). The rename counted the old path as JavaScript does, where most emoji count as two, and PostgreSQL counts each as one. It now counts as PostgreSQL does. The live notes were always correct.

Paths that are already wrong stay as they are. The last `delete` version of such a note holds its full path at the time of the delete, so the name of the note and its place below the folder are not lost. No version records the rename of the folder, so the correct new folder must be worked out from the two paths.

Pages: [notes and folders](features/notes-and-folders.md).

## [2026-12-12] fix | The card of a connection says when it has no folder left

When the last chosen folder of a connection or an API token was deleted, its card on the connections page showed an empty badge ([#149](https://github.com/Boathouse-Group/caderno/issues/149)). It now reads "No folders" (pt-PT "Sem pastas"). The edit of the connection and the activity view never show an empty list, so they stay the same. The instructions to the assistant already said that it sees no folder.

Pages: [connections and OAuth](features/connections-and-oauth.md).

## [2026-12-12] fix | One skill that cannot be served no longer stops the Skills over MCP list

One skill that did not pass the checks of the MCP SDK made `skills/list`, `skills/get` and the read of every skill fail ([#148](https://github.com/Boathouse-Group/caderno/issues/148)).

- The front matter that the extension gets is valid YAML for any name and description: a backslash and a line break in a description arrive as written, and a name such as `2026` stays text.
- The extension gets a description over 1,024 characters cut, with an ellipsis. The tools and the site keep the full text.
- A skill that still fails is left out, with a warning that has no text of the note, and the others are served. Before, the client got the SDK's error with the name of the skill.

`/shared` shows the same raw `SKILL.md`, so the name of a skill is now between quotes there, and a line break in a description shows as `\n`.

Pages: [skills](features/skills.md), [MCP connector](features/mcp-connector.md).

## [2026-12-12] decision | One lock on the folders of an owner

A note written, moved or restored into a folder at the moment of its delete could stay live with no folder row ([#145](https://github.com/Boathouse-Group/caderno/issues/145)). A folder rename had the same gap, and a new sub-folder could stay without its parent.

- The lock that a new share and a folder rename took is now a lock on the folders of the owner, with two modes. A folder delete takes it in exclusive mode too. A new note, a note move, a restore, a team restore, the starter notes and a new folder take it in shared mode, so they still run side by side.
- What these operations decide on is read after the lock. A new place for a note is refused when the folder that gives the caller access is gone or has a new name by then.
- A new share of a folder that a delete takes at the same moment answers "Unknown folder" in place of an error of the database. This is one of the two cases of [#59](https://github.com/Boathouse-Group/caderno/issues/59). The other one, a parent folder that becomes private at the same moment, stays open.
- The read of an earlier version for a restore uses the connection of its transaction for the plan too, so it does not wait for a second one.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [decision 0153](decisions/0153-the-connector-deletes-folders.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md), [index](index.md).

## [2026-12-13] fix | A change that waits for the folder lock holds no database connection

The lock on the folders of an owner ([decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md)) was taken inside the transaction, so each change that waited for a folder delete or rename kept a connection of the pool ([#145](https://github.com/Boathouse-Group/caderno/issues/145)). A rename of 1,000 notes with 12 new notes of the same owner stopped the reads of every person for 2.6 seconds, and for 4.8 seconds with links.

- One function now takes the lock and opens the transaction. The changes of an owner stand in a line in the process, and a change that waits holds no connection. An exclusive change waits in PostgreSQL, one per owner and process.
- The wait ends after 60 seconds with the `busy` answer of the note turns. The sharing form of a folder shows it too.
- A new folder refused because the folder that gives the access is gone now says "Folder not found", not "Note not found".
- The wiki now says what happens in a rolling deploy, in the last attempt of a turn, and to a delete of an empty folder when a note comes just before it. It also says that a share that ends or a team left can empty the folders of a connection.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [architecture overview](architecture/overview.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [connections and OAuth](features/connections-and-oauth.md).

## [2026-12-13] fix | A team restore and a note change no longer stop each other

Two older faults of the same kind as [#145](https://github.com/Boathouse-Group/caderno/issues/145), found in its review.

- Admin actions locked the team's row with `FOR UPDATE`. A restore from the recycle bin of the space, or of a version of one of its notes, held that row and then waited for a folder or a note. A note change at the same moment held that folder or note and then waited to write its audit row, which refers to the team. The database ended one of the two with a deadlock. The lock is now `FOR NO KEY UPDATE`: admin actions still run one after the other, and audit rows do not wait for them.
- The rename of a team asked for a second database connection while it held the team's row. With the pool full of other actions on the same team, none could end. It now uses its own connection.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [teams](features/teams.md).

## [2026-12-13] fix | Skills over MCP: names cut at a hyphen, line separators and one log line

Corrections from the review of [#148](https://github.com/Boathouse-Group/caderno/issues/148).

- A skill whose name ends with a hyphen after its cut at 64 characters is now served, without that hyphen. Only the extension gets the shorter name, because the name is part of what a person accepted in a shared folder.
- The characters U+2028, U+2029, U+FEFF and U+007F to U+009F of a description are escaped in `SKILL.md`, because a YAML reader can take them for a line break or refuse them.
- The warning about skills left out is one line for each request, with a count and the ids of at most five notes. Before, it was one line for each skill, with a hash of the note's path.
- The digest of every `SKILL.md` changes once with this release, since the name in its front matter is now between quotes. A client that keeps an entry from before must list the skills again.

Pages: [skills](features/skills.md).

## [2026-12-13] feature | Folder changes show in the activity and in the audit log

An empty folder that an assistant or a person deleted left no trace ([#144](https://github.com/Boathouse-Group/caderno/issues/144)). Now each create, rename, move and delete of a folder is recorded with who made it ([decision 0157](decisions/0157-folder-changes-are-recorded.md)).

- A person's notebook: the new table `folder_change` (migration `0031`), kept for 30 days. The activity page shows the changes of a connection in its card, with its note changes, and the others in the new card "Other changes to folders".
- A team space: four new kinds in the audit log, on the page of the admins and in the CSV.
- The texts of the home page and of the page for teams say what the history and the audit log have.
- The privacy page does not name folder changes yet: that text is for the owner.

Pages: [decision 0157](decisions/0157-folder-changes-are-recorded.md), [versions and activity](features/versions-and-activity.md), [teams](features/teams.md), [notes and folders](features/notes-and-folders.md), [architecture overview](architecture/overview.md), [rollback](operations/rollback.md).

## [2026-12-13] fix | A change that waited reads its access again, and account deletion takes the folder lock

Corrections from the second review of [#145](https://github.com/Boathouse-Group/caderno/issues/145).

- A new note, a note move, a new folder, a folder rename and a folder delete can wait for another change of the same notebook. They went on with the access of the moment they were asked. When the share ended, the connection was revoked, or the folder was replaced by another one with the same name meanwhile, the change was still made. They now read the access again, by id, when the wait is over.
- The deletion of an account and a delete of an empty folder by the same person at the same moment could end in a deadlock, because the new record of the folder refers to the person. The same was true for a restore by an admin in the space of a team. The deletion now takes the lock on those folders first.
- Decision 0156 also says what can wait for what, which limits each attempt has, and how long a shared change can wait beside exclusive ones that never stop.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [architecture overview](architecture/overview.md), [connections and OAuth](features/connections-and-oauth.md), [folder sharing](features/folder-sharing.md).

## [2026-12-13] fix | The folder leads its notes in the audit log, and the activity page shows a path twice

Corrections from the second review of [#144](https://github.com/Boathouse-Group/caderno/issues/144).

- All events of one operation in the audit log of a team had the same time, and a random id decided their order. When more than 50 notes went with a folder, the page could show none but them. Each event now has the time of the clock, and the folder is recorded after its notes.
- The activity page could stop with an error when a connection created, deleted and created a note again at one path, because two lines had the same key. The key is now the id of the version. This fault is older than the folder changes.
- The rollback page says that the previous release shows the raw kind of the folder events.
- Deleted notes that got a wrong path before the fix of [#147](https://github.com/Boathouse-Group/caderno/issues/147) are not repaired. The versions page says which ones and what the person can do.

Pages: [decision 0157](decisions/0157-folder-changes-are-recorded.md), [versions and activity](features/versions-and-activity.md), [rollback](operations/rollback.md).

## [2026-12-13] fix | Account deletion: the order of its locks, and the time of its event

Corrections from the last review of [#145](https://github.com/Boathouse-Group/caderno/issues/145) and [#144](https://github.com/Boathouse-Group/caderno/issues/144).

- The deletion of a member's account took the lock on the team's space and then waited for the person's own folders, so a long rename there stopped the changes of the team. The own folders now come first.
- The command that deletes accounts again after a restore took the folder locks of the second account with the rows of the first one locked, and could end in a deadlock. It now takes the locks of all accounts first.
- When the person changes to another team during the wait, the deletion starts again with the lock on the space of that team.
- The event "left" of a deleted account had the time when the deletion started, so the audit log could show it before the changes the deletion waited for. It now has the time of the clock, as every other event.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [decision 0157](decisions/0157-folder-changes-are-recorded.md).

## [2026-12-13] fix | A test of the plan emails reads them in the order they were sent

Only a test changes, and the app is the same. The test of the emails at each note threshold compared their order, but read them from the database without an order. One run of the full suite got the right three emails with the last one first. The test now reads them by the time they were sent.

Pages: none.

## [2026-12-13] feature | The texts of the folder changes, approved by the owner

The owner approved the texts for [#144](https://github.com/Boathouse-Group/caderno/issues/144) on 2026-12-13, in both languages.

- The introduction of the activity page names the other changes to the person's folders.
- The account deletion page and the privacy policy say that the record of the changes a person made in other people's folders stays for up to 30 days, without their name.
- The privacy policy names the record of folder changes and its 30 days. Its date is 13 December 2026.

Pages: [decision 0157](decisions/0157-folder-changes-are-recorded.md), [export and import](features/export-import.md), [hosted service](operations/hosted-service.md).

## [2026-12-13] setup | Release 1.8.0

The minor release 1.8.0 records the changes to folders and fixes edge cases of folders and the connector:

- The activity page and the audit log of a team show each create, rename, move and delete of a folder, with who did it. The record of a person's notebook is kept for 30 days. Changes made before this release have no record ([#144](https://github.com/Boathouse-Group/caderno/issues/144), [decision 0157](decisions/0157-folder-changes-are-recorded.md)).
- A note written, moved or restored during a delete or rename of its folder no longer stays without its folder ([#145](https://github.com/Boathouse-Group/caderno/issues/145), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md)). Such a change waits for the folder change, for at most 60 s.
- A folder rename keeps the right path of its deleted notes when the old name has an emoji ([#147](https://github.com/Boathouse-Group/caderno/issues/147)). Paths that were already wrong are not repaired.
- A skill that cannot go through Skills over MCP no longer stops the list of the others ([#148](https://github.com/Boathouse-Group/caderno/issues/148)). The digest of every `SKILL.md` changes once with this release, so a client may read the skills again.
- The card of a connection with no folder left says "No folders" ([#149](https://github.com/Boathouse-Group/caderno/issues/149)).

Migration `0031` adds the table `folder_change` and its type. It reads and rewrites no row. Its foreign keys lock `user` and `connection` against writes for milliseconds, with a lock wait of at most 5 s.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.8.0` on this commit makes CI publish the image `1.8.0`. 1.7.1 runs on its schema ([rollback](operations/rollback.md)). It follows [decision 0134](decisions/0134-the-full-suite-runs-in-ci-before-main.md): the full suite runs in the CI of the branch's pull request before `main` moves to this commit.

Pages: [rollback](operations/rollback.md).

## [2026-12-13] fix | A folder delete writes its record before the folders go

A correction from the review of [#156](https://github.com/Boathouse-Group/caderno/pull/156), before the release. The delete of an empty folder in someone else's notebook could end in a deadlock with the deletion of the account of the person who asked, when that person had declined a share of the same folder before. The record of the change is now written before the folders are deleted. Decision 0156 also names the case that stays from before: the person leaves their team, or removes a member, while their account is deleted.

The tag `v1.8.0` goes on this commit.

Pages: [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md).

## [2026-12-13] decision | A change reads the access after its last wait

Every change of a note or a folder takes its locks first. Then it reads the access of the caller, and it decides on that. The suspension of an account is part of the access, and the site answers it with the notice. A move and a folder change lock the notes they touch at the start, in the order of their ids, so two of them in two processes end in no deadlock. The decision names the cost and the waits that stay after the read.

Pages: [decision 0158](decisions/0158-a-change-reads-the-access-after-its-last-wait.md) (new), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [notes and folders](features/notes-and-folders.md), [folder sharing](features/folder-sharing.md), [connections and OAuth](features/connections-and-oauth.md), [teams](features/teams.md), [admin tab](features/admin.md), [export and import](features/export-import.md), [decision 0124](decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-13] fix | The Helm steps of the restore and rollback runbooks are practised

[#128](https://github.com/Boathouse-Group/caderno/issues/128). The Helm steps ran once on a throwaway k3s cluster, with the published images 1.7.1 and 1.8.0 and generated data only (200 people, 5 000 notes). The chart was installed at 1.7.1, upgraded to 1.8.0, rolled back in both ways of the runbook and upgraded again. A dump was restored by the runbook, with two accounts deleted after it deleted again. A backup of both volumes was restored into a new release.

The steps of the two runbooks worked as written. These texts and commands changed:

- The restore of `/data` into a new release uses `tar --strip-components=1`. Without it `tar` ended with code 2, since the directory belongs to root. The page also waits for the app's pod to end before it drops the schemas.
- An upgrade with `--set image.tag` needs `--reuse-values`, or every other value goes back to its default. After a rollback the tag stays set, so the pages give the command that removes it.
- The install waits for the app before it looks for the setup code in the log.
- The Admin tab's Status shows the commit of a release, and not its number.
- The restore page has the Helm commands for an account that the dry run refuses, for a restore that ends with an error, and for the clean-up.

The chart now keeps the Secret with the database password when the release is removed. Before, a new install over the kept database volume generated another password and the app never started. The Kubernetes page has the repair for older charts.

Pages: [restore](operations/restore.md), [rollback](operations/rollback.md), [Kubernetes](operations/kubernetes.md), [index](index.md).

## [2026-12-13] decision | The order of the checks and locks of a change

Decision 0158 states the order of the checks and the locks. A path that the caller cannot see answers before any wait. The notes with a link are found for the access at the start of each turn. A folder rename takes the notes of the recycle bin with the others. The list of waits after the read names the new folder that two changes make in one process, and the rows that go with a deleted folder. The admin page names the answer of the connector, and decision 0156 names what is read for the person in their own notebook.

Pages: [decision 0158](decisions/0158-a-change-reads-the-access-after-its-last-wait.md), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [admin tab](features/admin.md), [architecture overview](architecture/overview.md).

## [2026-12-13] setup | Release 1.8.1

The patch release 1.8.1 holds one rule for the changes of notes and folders, and the Helm practice:

- Every change of a note or a folder takes its locks first, then reads the access of the caller and decides on it ([decision 0158](decisions/0158-a-change-reads-the-access-after-its-last-wait.md)).
- The Helm steps of the restore and rollback runbooks are practised, with corrected commands ([#128](https://github.com/Boathouse-Group/caderno/issues/128)). The chart keeps the Secret with the database password when a release is removed.

It has no migration. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.8.1` on this commit makes CI publish the image `1.8.1`. 1.8.0 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-13] decision | A copy of the hosted service's logs

Decision 0159: the hosted service keeps a copy of its logs on another of the company's servers for 14 days, without the detail lines of failed queries. The privacy policy, in both languages, says what the copy can contain and that it is deleted within 15 days. The policy and the account deletion page name it among what stays after an account is deleted. The owner approved the sentences. Its date stays 13 December 2026.

Pages: [decision 0159](decisions/0159-the-hosted-service-keeps-a-copy-of-its-logs.md), [hosted service](operations/hosted-service.md), [export and import](features/export-import.md), [index](index.md).

## [2026-12-13] setup | Release 1.8.2

The patch release 1.8.2 holds the sentences of the privacy policy and of the account deletion page about the copy of the logs ([decision 0159](decisions/0159-the-hosted-service-keeps-a-copy-of-its-logs.md)). Only the hosted service shows them, so nothing changes for a self-hosted install.

It has no migration. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.8.2` on this commit makes CI publish the image `1.8.2`. 1.8.1 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-13] feature | Every skill has the puzzle-piece icon

[#107](https://github.com/Boathouse-Group/caderno/issues/107). Every skill, built in or written by a person, has the puzzle piece of the skills folder's mark in place of the note icon, in the tree, on the folder page, on Home and in the settings' list of protected notes, with the size and colour of each list's note icon. Its name for screen readers is "Skill". The sparkle of the built-in skills is gone, so decision 0125 is partly superseded. `skillFolderOf` moved to `src/lib/notes/skills.ts`, one rule for the server and the browser. Covered by the stories of `NoteTree`, `NoteIcon` and `SkillIcon`, and by component tests of the folder page, of Home and of the settings' list.

Pages: [decision 0160](decisions/0160-every-skill-has-the-puzzle-piece-icon.md), [decision 0125](decisions/0125-skills-as-a-folder-in-the-notes-tree.md), [skills](features/skills.md), [design system](features/design-system.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-13] feature | A notice when a note passes 64 KB

[#99](https://github.com/Boathouse-Group/caderno/issues/99). Above 64 KB (`LARGE_NOTE_BYTES`, beside `MAX_NOTE_BYTES`) the editor shows an information box below the text with the note's size and a link, in another tab, to the advice on splitting in `note-conventions`. The answers of `write_note` and `edit_note` end with one line with the size, in the language of the account, so the assistant proposes a split. `note-conventions` keeps its advice at about 15,000 characters and says that above 64 KB a split is overdue. The cap of 256 KB and its refusal do not change.

Pages: [decision 0161](decisions/0161-a-notice-when-a-note-passes-64-kb.md), [notes and folders](features/notes-and-folders.md), [MCP connector](features/mcp-connector.md), [skills](features/skills.md), [architecture overview](architecture/overview.md).

## [2026-12-13] feature | The sidebar's width, the tree's indent and cut names

[#104](https://github.com/Boathouse-Group/caderno/issues/104). From 1024 px a handle beside the open sidebar sets its width between 16 and 28 rem, by drag or by keyboard, and the browser keeps it in a cookie that the server reads and in localStorage. The tree is indented 17 px a level for four levels and no more after. A name that the sidebar cuts shows in full on hover, set only when it is cut. The folder path of the note page wraps a folder name without spaces. Covered by the stories of `SidebarHandle` and `NoteTree`, `notebook-sidebar.svelte.spec.ts`, `note-page.svelte.spec.ts`, `sidebar.spec.ts` and `notebook-layout.spec.ts`. The privacy policy names the width.

Pages: [decision 0162](decisions/0162-the-person-sets-the-width-of-the-sidebar.md), [decision 0063](decisions/0063-the-notebook-view-and-its-sidebar.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md).

## [2026-12-13] feature | The sidebar sorts by name or by last change

[#100](https://github.com/Boathouse-Group/caderno/issues/100). A button in the first row of the sidebar's card opens a menu with two orders: by name, where accents sort beside their base letter and numbers by value, and by last change, where a folder takes the time of its newest note. The choice is saved on the account in a new table, `notebook_preference` (migration `0032`), and the layout sends the time of each note only in the order by last change. The account deletion counts the row, and the privacy policy names the choice. Covered by `tree.spec.ts`, `stamp.spec.ts`, `notebook-order.spec.ts`, `notebook-order.svelte.spec.ts`, the stories of `SortMenu` and `note-tree.e2e.ts`.

The owner approved the new texts of [#107](https://github.com/Boathouse-Group/caderno/issues/107), [#99](https://github.com/Boathouse-Group/caderno/issues/99), [#104](https://github.com/Boathouse-Group/caderno/issues/104) and [#100](https://github.com/Boathouse-Group/caderno/issues/100) on 2026-12-13, in both languages: the strings of the site, the line of `note-conventions` and the two changes of the privacy policy.

Pages: [decision 0163](decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md), [notes and folders](features/notes-and-folders.md), [home and favourites](features/home-and-favourites.md), [design system](features/design-system.md), [export and import](features/export-import.md), [architecture overview](architecture/overview.md), [hosted service](operations/hosted-service.md), [rollback](operations/rollback.md).

## [2026-12-13] fix | The last order choice is never lost, and the focus stays in the tree

A choice in the sort menu while no save runs is always posted, also when it is the order on screen, because the screen can be older than the account. A choice made while a save runs is posted when that save ends, if the save failed or sent another order. A refresh that moves the row with the keyboard focus no longer drops the focus: `NoteTree` focuses the row again, without scrolling, when the focus went to the body. Decision 0160 states the exception of a folder named `Skills` that is shared by itself. Covered by `notebook-order.svelte.spec.ts`, `notebook-focus.svelte.spec.ts` and the stories of `SortMenu`.

Pages: [decision 0163](decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md), [decision 0160](decisions/0160-every-skill-has-the-puzzle-piece-icon.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-13] fix | The open list fits a phone, and the link on splitting a note reaches its heading

On a phone the open list grew to the width of its longest name, and the page cut what did not fit: its column may now be narrower than its content, so the name is cut with an ellipsis. The link "How to split a note" opened the skill at its top, because the renderer puts `user-content-` in front of every heading's `id`: `SPLIT_ADVICE` holds the whole `id`, and its test renders the skill. Found in a look at the pages in the running app. Covered by `notebook-sidebar.svelte.spec.ts` and `skills.spec.ts`.

Pages: [decision 0161](decisions/0161-a-notice-when-a-note-passes-64-kb.md), [decision 0162](decisions/0162-the-person-sets-the-width-of-the-sidebar.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-13] feature | The person chooses where the folders go, the sort button moves beside the search, and notes line up with folders

Three requests of the owner after a review of [#100](https://github.com/Boathouse-Group/caderno/issues/100) and [#104](https://github.com/Boathouse-Group/caderno/issues/104). The sort menu has a second group of choices: the folders first (the default), last, or mixed with the notes, at every level and in both orders. It is a column with a default in `notebook_preference` (migration `0033`). A save changes only the choice the person made, and a save that fails while others wait goes again with them. `buildTree` now gives one list per level, in its final order. The sort button leaves the Home row, where people did not notice it, and sits beside the search, as tall as the field, in the folders card and in the phone's panel. The icon and the name of a note line up with those of the folders of its level. A refresh, and so each sort choice, closed the folders the person had opened: the tree now writes a folder's open state only when it changes.

Decisions 0162 and 0163 are not released yet, so both were edited. The new strings wait for the owner's approval in both languages: the name of the second group, "Folder position", and its choices "Folders first", "Folders last" and "Folders mixed with notes".

Covered by `tree.spec.ts`, `stamp.spec.ts`, `notebook-order.spec.ts`, `notebook-order.svelte.spec.ts`, `notebook-focus.svelte.spec.ts`, `notebook-sidebar.svelte.spec.ts`, the stories of `SortMenu` and `NoteTree`, `note-tree.e2e.ts` and `notebook-view.e2e.ts`.

Pages: [decision 0163](decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md), [decision 0162](decisions/0162-the-person-sets-the-width-of-the-sidebar.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [rollback](operations/rollback.md).

## [2026-12-13] feature | The sidebar sorts by creation date too

Two requests of the owner for [#100](https://github.com/Boathouse-Group/caderno/issues/100). The sort menu has a third order, by creation date, the newest first, with every position of the folders. It needs no migration. It follows the rule of the order by last change: one comparison by time, and one field, `time`, in the tree and in the layout's data, which holds the time the order uses. The orders have shorter names without the direction, so the menu is narrower, opens aligned to the end of its button at every width and has no label of two lines.

The owner approved the texts on 2026-12-13, in both languages: the three orders, "Name", "Last change" and "Creation date" ("Nome", "Última alteração", "Data de criação"), and the four of the position of the folders, "Folder position", "Folders first", "Folders last" and "Folders mixed with notes" ("Posição das pastas", "Pastas primeiro", "Pastas no fim", "Pastas entre as notas").

Covered by `tree.spec.ts`, `stamp.spec.ts`, `notebook-order.spec.ts`, `notebook-order.svelte.spec.ts`, the stories of `SortMenu` and `note-tree.e2e.ts`.

Pages: [decision 0163](decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [export and import](features/export-import.md), [index](index.md).

## [2026-12-14] setup | Release 1.9.0

The minor release 1.9.0 tidies the notes and the sidebar:

- Every skill has the same puzzle-piece icon, built in or not ([#107](https://github.com/Boathouse-Group/caderno/issues/107), [decision 0160](decisions/0160-every-skill-has-the-puzzle-piece-icon.md)).
- The editor says when a note passes 64 KB, and links to the advice on splitting it ([#99](https://github.com/Boathouse-Group/caderno/issues/99), [decision 0161](decisions/0161-a-notice-when-a-note-passes-64-kb.md)). Nothing stops a save.
- The sidebar's width can change, notes line up with the folders of their level, and a cut name shows in full on hover. On a phone the open list fits the screen ([#104](https://github.com/Boathouse-Group/caderno/issues/104), [decision 0162](decisions/0162-the-person-sets-the-width-of-the-sidebar.md)).
- The sidebar sorts by name, last change or creation date, with the folders first, last or mixed with the notes. The choices are saved on the account, and folders that a person opened stay open after a refresh ([#100](https://github.com/Boathouse-Group/caderno/issues/100), [decision 0163](decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md)).

The privacy policy names the saved order and the cookie of the sidebar's width, and its date is the day of the release.

Migration `0032` adds the table `notebook_preference`. It reads and rewrites no row. Its foreign key locks `user` against writes for milliseconds, with a lock wait of at most 5 s. Migration `0033` adds a column with a default to that table, which is new and empty.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.9.0` on this commit makes CI publish the image `1.9.0`. 1.8.2 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-14] fix | The hosted service page says what runs today

The copy of the logs has run since release 1.8.2 ([decision 0159](decisions/0159-the-hosted-service-keeps-a-copy-of-its-logs.md)), and the two app replicas were in place before it ([#101](https://github.com/Boathouse-Group/caderno/issues/101)). The page and decision 0152 still called them planned. Both also say now that the two replicas do not cover the loss of the node that runs the database. The nodes load `dm_crypt` at boot. No decision changes.

Pages: [hosted service](operations/hosted-service.md), [decision 0152](decisions/0152-the-app-runs-more-than-one-process.md).

## [2026-12-14] fix | A folder that holds a shared folder cannot become private

A folder that becomes private now takes the exclusive lock on the owner's folders and looks for shared folders below it ([#59](https://github.com/Boathouse-Group/caderno/issues/59)). It did not look for shares before, so a share could stay under a private folder, also with no other change at the same moment. The refusal is the one a move gives, and the folder page shows it.

Pages: [folder sharing](features/folder-sharing.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md).

## [2026-12-14] decision | A shared folder has a place in the recipient's folders

The core of [#98](https://github.com/Boathouse-Group/caderno/issues/98). The record of a share holds the recipient's folder that the share is in, and one function places it under the exclusive lock on the recipient's folders. What is a share now comes from the records in every place that read the `@` of a path, and the form of the path is in one module. The site and the connector offer no way to place a share yet, so nothing a person sees changes.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0021](decisions/0021-shared-folders-as-mounts.md), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-14] decision | A shared folder itself cannot become private

The refusal of [#59](https://github.com/Boathouse-Group/caderno/issues/59) now covers the shared folder itself, with the same text. Before, the private mark hid a shared folder from its recipients without a word to them. A folder that is shared and private already keeps its mark.

Pages: [folder sharing](features/folder-sharing.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md).

## [2026-12-14] decision | A share follows the name its owner gives the folder

The second piece of [#98](https://github.com/Boathouse-Group/caderno/issues/98). When the owner renames a shared folder, each recipient sees the new name and path. The old path goes on opening, the recipient's notes do not change, and accepted skills stay accepted. Migration `0035` adds the table of old names and two columns.

Decision 0164 also records the six rules of the core that the product owner accepted on 2026-12-14, with two details the page did not say: what the refusal for a folder with a hidden share in it gives away, and that a folder with a placed share cannot move into a `Skills` folder.

Pages: [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0021](decisions/0021-shared-folders-as-mounts.md), [decision 0035](decisions/0035-notes-and-folders-on-the-site.md), [decision 0156](decisions/0156-one-lock-on-the-folders-of-an-owner.md), [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-14] feature | start_session names the shared folders in a folder

The third piece of [#98](https://github.com/Boathouse-Group/caderno/issues/98). `start_session` on a folder lists the shared folders that are in it, fenced as data, and says that each one has its own rules. The path of a shared folder as the topic starts the session there, whatever other folder has that text in its path.

Pages: [MCP connector](features/mcp-connector.md), [folder sharing](features/folder-sharing.md), [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md).

## [2026-12-14] decision | The connector places shared folders

The fourth piece of [#98](https://github.com/Boathouse-Group/caderno/issues/98). The new tool `move_folder` puts a folder that other people shared in one of the person's own folders, or back at the top of the notebook. It refuses every other folder with the reason. The table of tools in the app's documentation has it in both languages.

Pages: [decision 0166](decisions/0166-the-connector-places-shared-folders.md), [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [MCP connector](features/mcp-connector.md), [folder sharing](features/folder-sharing.md), [architecture overview](architecture/overview.md), [owner review](operations/owner-review.md), [index](index.md).

## [2026-12-14] decision | Four rules of the rename and the connector are decided

The product manager decided the four questions that the rename and the `move_folder` tool of [#98](https://github.com/Boathouse-Group/caderno/issues/98) left open. Each answer is what the code does. A share renamed before the release keeps its name until the next rename. A name that makes the path too long is not taken, and nobody is told. The recipient can use an old path for an item of their own. A connection that sees a share only inside the folder that holds it cannot take it out.

Pages: [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [decision 0166](decisions/0166-the-connector-places-shared-folders.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] decision | Shared folders have an icon, and no "@" for a person

The first piece of the site for [#98](https://github.com/Boathouse-Group/caderno/issues/98). Shared folders and the team space have the folder icon with three joined nodes, and the site shows their names without the "@". Addresses, the text of links in notes and the connector keep it. Decision 0167 also records how the folder page will place a shared folder: with its present dialog, in place of the drag and drop and the "Move to" menu of the issue.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md), [design system](features/design-system.md), [notes and folders](features/notes-and-folders.md), [connections and OAuth](features/connections-and-oauth.md), [versions and activity](features/versions-and-activity.md), [teams](features/teams.md), [home and favourites](features/home-and-favourites.md), [glossary](product/glossary.md), [architecture overview](architecture/overview.md), [index](index.md).

## [2026-12-14] feature | A person places a shared folder on the site

The second piece of the site for [#98](https://github.com/Boathouse-Group/caderno/issues/98). The page of a folder other people shared has "Move", with the dialog that moves the person's own folders and no name in it. The dialog offers the top of the notebook and the person's own folders, and says first what changes for assistants at a private or a protected folder. The dialog that deletes a folder names the shared folders in it, which go back to the top. A refusal to put a share in a `Skills` folder has its own reason, `among_skills`.

Pages: [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md), [private folders and protected notes](features/private-folders-and-protected-notes.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md), [index](index.md).

## [2026-12-14] feature | The privacy policy and the connector guide name the place of a shared folder

The last piece of the site for [#98](https://github.com/Boathouse-Group/caderno/issues/98). "Your notes" in the privacy policy covers the place a person gives to a folder other people shared with them. The connector guide says where a shared folder starts, how to move it on the site and what assistants do with it in a private or a protected folder. Both are in the two languages, and the date of the policy stays as it is.

Pages: [folder sharing](features/folder-sharing.md).

## [2026-12-14] decision | A rollback turns hidden shares into invitations

1.9.0 was tested on the schema with migrations `0034` and `0035`. It starts, runs and passes its own server tests, but its assistants can open the shares that people placed in private and protected folders. The product manager decided on a required step before a rollback: a command that turns those shares back into invitations. A test reads the command from the page and proves it, and the command ran against the code of 1.9.0. The page also states the limits that have no step: writes to the old place, links, skills of renamed shares and connections limited to some folders.

Pages: [decision 0168](decisions/0168-a-rollback-turns-hidden-shares-into-invitations.md), [rollback](operations/rollback.md), [hosted service](operations/hosted-service.md), [index](index.md).

## [2026-12-14] fix | The server rules of placed shares after two reviews

Two reviews of [#98](https://github.com/Boathouse-Group/caderno/issues/98) ended, and the server has their corrections. The names of shares are compared with the recipient's folders in one query. A rename waits at most half a second for each recipient. An accepted invitation with a place gets it under the lock, with a free name, and the answer says where it is. A decline ends the place. A connection cannot delete the folder around a share that it sees only there, and the reply of `delete_folder` names the shares that went to the top. A link never gets the name of a private folder from a placement. A session finds the index of a folder that holds a large share. A `write_note` that stored its note answers so, also when the owner ends the share at that moment. The note page reads the shares once.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [decision 0166](decisions/0166-the-connector-places-shared-folders.md), [decision 0168](decisions/0168-a-rollback-turns-hidden-shares-into-invitations.md), [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md), [home and favourites](features/home-and-favourites.md).

## [2026-12-14] decision | Five answers about shared folders on the site

The product manager gave five answers after the reviews of [#98](https://github.com/Boathouse-Group/caderno/issues/98), and the site has them. "Move" is always on a shared folder, and its dialog explains when no folder can take it. The dialog names the connections limited to some folders that start or stop to see the folder. The person's own folders get no such warning yet ([#165](https://github.com/Boathouse-Group/caderno/issues/165)). Shared folders stay in name order among the others. The message after an acceptance says where the folder is. The reviews also found that the delete of a folder inside a private or protected one took its shared folders to the top without a word about assistants: the dialog now has those warnings. The folder page reads its direct notes only, so a large share in it hides none. An open note follows its share to a new place. The edit of a connection keeps a chosen share that is in a private folder.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md), [connections and OAuth](features/connections-and-oauth.md).

## [2026-12-14] fix | The operations pages for migrations 0034 and 0035

The rollback page names the required step also for an install that builds its image from source, before the checkout of the older tag, which does not have the step on its page. The hosted service page lists migrations `0034` and `0035` with their locks, and says what a pod of the previous release does with a placed share while a rolling update goes on.

Pages: [rollback](operations/rollback.md), [hosted service](operations/hosted-service.md).

## [2026-12-14] decision | Three limits of the shared folder dialogs are accepted

The product manager accepted three limits: the warnings speak of "your assistants" also when no connection sees the new place, the delete dialog does not ask again when its warnings changed, and a connection keeps a chosen share that is in a private folder. Three answers of the app that were not exact before this work have an issue of their own ([#166](https://github.com/Boathouse-Group/caderno/issues/166)).

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] fix | A stale rename form never moves a share, and the row waits of a rename follow are limited

The rename form of an own folder, opened before that folder went away, no longer places a shared folder that has its path now: a form with a name at the path of a shared folder gets the answer "not found" and changes nothing. The follow of an owner's rename limits the waits for the row of a share, and for later rows, to the wait of the recipient, so a held row no longer keeps the folders of the person closed. A wait that ends this way leaves the share marked and the other shares of that person for the next call.

Pages: [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] decision | The texts of the shared folders are approved

The product owner approved all the new and changed texts of [#98](https://github.com/Boathouse-Group/caderno/issues/98): the app in its two languages, the connector and its guide, and the sentence in the privacy policy.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md).

## [2026-12-14] decision | A delete of a folder asks again when its warnings changed

A last review found that a page older than the place of a shared folder could delete the private folder around it, and the shared folder went to the top, where assistants see it, without a word. The product manager decided that a delete asks again, as a move does. This takes back one of the three accepted limits of the same day. "Delete folder" also works without scripts now, with the form in the page.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-14] fix | Links to a placed shared folder keep the form with the @

The last review found that a placement wrote the path of the place into the links of the person's notes. Other readers with the same share could not open them and read the name of a folder that was not shared with them, and the links died when the share, an older version or a deleted note came back. The app now never writes that path: links of the form `@<name>/…` stay, and a link by a place gets that form when the share leaves the place.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [decision 0166](decisions/0166-the-connector-places-shared-folders.md), [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md), [rollback](operations/rollback.md).

## [2026-12-14] decision | Links and assistants always use the path with the @

The product owner decided that links and assistants always use `@<name>/…` for a folder that other people shared, also when it is in one of the person's own folders, and that the site shows the place. The last review had found that an assistant with the path of a place made notes in the person's own notebook after the share ended or moved, and that its links in shared notes opened for nobody. Every list, reply and refusal of the connector has the path with the `@` now, and `list_folders` says the place as data. The site refuses a new note or folder in a folder that is gone since the page loaded.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [decision 0166](decisions/0166-the-connector-places-shared-folders.md), [connector](features/mcp-connector.md), [folder sharing](features/folder-sharing.md), [notes and folders](features/notes-and-folders.md), [overview](architecture/overview.md), [rollback](operations/rollback.md).

## [2026-12-14] decision | The texts that changed after the first approval are approved

The product owner approved the nine texts that changed after the first approval of the same day: one in the move dialog and eight in the connector. All the texts of [#98](https://github.com/Boathouse-Group/caderno/issues/98) are approved now. A text that changes later needs a new approval.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md).

## [2026-12-14] fix | An old name of a shared folder is taken for the others

Another person could share a folder with the name that a shared folder had before. The paths with that name then went to the folder of the other person, for the links of the recipient and for the writes of an assistant. An old name is now taken for every other share and for a team space while it opens its share.

Pages: [decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md), [folder sharing](features/folder-sharing.md), [teams](features/teams.md).

## [2026-12-14] fix | An old page changes nothing in the folder that came to its path

A page posted only the path of its note or folder. When the person put a shared folder at that path in another tab, a delete or a move in the old page changed the notes of the other person. The forms now post the id of what the page showed, and the change is refused when another note or folder is there.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [notes and folders](features/notes-and-folders.md).

## [2026-12-14] fix | The rewrite of links reads a link as a click does

When a shared folder left its place, the rewrite took links to a note of the person's own in a folder with the same letters in another case. It also left links with a slash before the path or spaces around a name, which then opened nothing. The wiki now says that markdown links are not rewritten.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] fix | The sidebar knows the place of a note opened by its address with the @

A note of a placed shared folder that was opened by `/notes/@<name>/…` had no mark in the tree, and "New note" and "New folder" started at the top of the notebook. The sidebar now uses the path that the page loaded, and follows a new place while the person edits.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] fix | A connection cannot confirm the folder around a share

A connection that was given a shared folder on its own, and not the folder that holds it, got the notes of the share from `list_notes` on the name of that folder, and opened them by a path through it. An unknown folder gave nothing, so the answer told that the folder is there. The place of a share now counts only for a connection that sees the folder. The connector page also says the path in an error as it is, `@<name>/…` at every place.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [folder sharing](features/folder-sharing.md), [MCP connector](features/mcp-connector.md).

## [2026-12-14] fix | A move that names many connections can be confirmed

The form of a move or a delete posted its warnings as text, with a limit of 1000 characters. With the names of many connections in them the move was refused each time. The form now posts a hash of them, which the server makes.

Pages: [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md).

## [2026-12-14] fix | No link tells a connection where a share was, and a move to a folder that is gone says so

A connection that has a share and does not see the folder around it could write links with guesses of the path and give the share another place: only the right guess changed. That move now rewrites no link. In the dialog that moves a folder, a chosen folder that is gone since the page loaded could get a question that the page did not show, again at each save. The answer is now that the folder is gone.

Pages: [decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [folder sharing](features/folder-sharing.md).

## [2026-12-14] setup | Release 1.10.0

The minor release 1.10.0 is about folders that other people share with a person:

- A shared folder has its own icon everywhere on the site ([#98](https://github.com/Boathouse-Group/caderno/issues/98), [decision 0167](decisions/0167-how-a-shared-folder-looks-and-is-placed-on-the-site.md)).
- The person can put it in one of their own folders, on the site or with the connector's new tool `move_folder`. In a private folder no assistant sees it, and in a protected folder assistants only read it ([decision 0164](decisions/0164-a-shared-folder-has-a-place-in-the-recipients-folders.md), [decision 0166](decisions/0166-the-connector-places-shared-folders.md)).
- It follows the name that its owner gives it, and its old paths go on opening it ([decision 0165](decisions/0165-a-share-follows-the-name-its-owner-gives-the-folder.md)).
- A folder that becomes private at the same moment as somebody shares it never ends up both private and shared ([#59](https://github.com/Boathouse-Group/caderno/issues/59)).

The privacy policy names the place of a shared folder, and its date is the day of the release.

Migration `0034` adds a nullable column to `share`, with a foreign key to `folder` and an index. Migration `0035` adds the table `share_former_name` and two columns to `share`. They rewrite no row. They lock `share`, and `0034` locks `folder` against writes too, for milliseconds, with a lock wait of at most 1 s.

`compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.10.0` on this commit makes CI publish the image `1.10.0`. 1.9.0 runs on its schema, but a rollback to it has a required step: without it, assistants can read and change shared folders that people keep in their private and protected folders ([rollback](operations/rollback.md#required-before-190-or-older)).

Pages: [rollback](operations/rollback.md).

## [2026-12-27] feature | Links to other sites open a new tab

A link to another site in a note took the place of the notebook. It now opens a new tab, with `rel="noopener"`, and screen readers hear "(opens in a new tab)", which text copied from the note leaves out. Links between notes, footnotes and whole addresses of the same instance stay in the tab. The renderer sets the attributes after the sanitiser (`rehypeExternalLinks`). Legal pages, docs and emails do not change.

Pages: [decision 0169](decisions/0169-links-to-other-sites-open-a-new-tab.md), [notes and folders](features/notes-and-folders.md), [visuals](features/visuals.md).

## [2026-12-27] setup | Release 1.10.1

The patch release 1.10.1 holds one change of the reader: a link to another site in a note opens a new tab ([decision 0169](decisions/0169-links-to-other-sites-open-a-new-tab.md)).

It has no migration. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.10.1` on this commit makes CI publish the image `1.10.1`. 1.10.0 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-27] feature | The outline of a note

A long note had no way through it but the scroll. A round button in the bottom corner of the note now opens the list of its headings, while reading and while editing. It stays in view while the note scrolls, marks the heading in view and is not there for a note with fewer than two headings.

Pages: [decision 0171](decisions/0171-the-outline-of-a-note-opens-from-a-button.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture](architecture/overview.md).

## [2026-12-27] setup | Release 1.11.0

The minor release 1.11.0 holds one feature: a round button in the corner of a note opens the list of its headings, while reading and while editing ([decision 0171](decisions/0171-the-outline-of-a-note-opens-from-a-button.md)).

It has no migration. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.11.0` on this commit makes CI publish the image `1.11.0`. 1.10.1 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-27] feature | Editing a note looks like reading it

The editor showed raw markdown in a monospace, away from the page the person was reading. It now draws the note's markdown as the reader does, with every word in the same place, and the part the cursor is in shows its markdown, like Obsidian's live preview. Tables, diagrams, formulas and embedded notes come from the reader's renderer. The text stays the note's own markdown, and what nobody touches does not change. There is no bar of formatting buttons.

Pages: [decision 0170](decisions/0170-the-editor-shows-a-note-as-it-is-read.md), [notes and folders](features/notes-and-folders.md), [design system](features/design-system.md), [architecture overview](architecture/overview.md), [testing](operations/testing.md).

## [2026-12-27] setup | Release 1.12.0

The minor release 1.12.0 holds one feature: editing a note looks like reading it, and the part the cursor is in shows its markdown ([decision 0170](decisions/0170-the-editor-shows-a-note-as-it-is-read.md)).

It has no migration. `compose.yaml` (the default of `CADERNO_VERSION`), `.env.example`, the README and the Helm chart (`appVersion` and the chart `version`) name it, and the tag `v1.12.0` on this commit makes CI publish the image `1.12.0`. 1.11.0 runs on its schema ([rollback](operations/rollback.md)).

Pages: [rollback](operations/rollback.md).

## [2026-12-31] fix | Security advisories of the development tools

`pnpm audit` named one critical and six high advisories, all in two transitive packages that development, CI and the image's build stage install and the published image does not hold. The lockfile moves `cross-spawn` from 7.0.6 to 7.1.2 (under ESLint and the MCP client and SDK of the tests) and `ws` from 8.23.0 to 8.23.4 (under Vitest's browser mode). Both versions are inside the ranges their parents ask for, so `package.json` and `pnpm-workspace.yaml` need no override. The audit still names ten moderate and six low advisories in other packages, which this change leaves as they are. No page changes.

## [2027-01-01] fix | The medium and low security advisories

`pnpm audit` named ten moderate and six low advisories, and now names none. The lockfile moves `minimatch`, `@isaacs/nonrecursive-glob-match` and `hono` to fixed versions inside the ranges their parents ask for. Four packages had no fix for every advisory inside those ranges, so `overrides` in `pnpm-workspace.yaml` moves them, each with its advisories and the parent that holds it back: `katex`, `glob` under Sentry's bundler plugin, `postcss-selector-parser` under Tailwind's typography plugin, and `esbuild` under the deprecated loader of drizzle-kit. Each override stops applying when its parent asks for a fixed version.

KaTeX goes from 0.16.47 to 0.18.10, the version Mermaid already brought, and is the only one of them that runs in the app: on the server and in the browser renderer. The published image also holds `glob`, `minimatch` and `@isaacs/nonrecursive-glob-match`, which the server never loads, and none of the others. A comparison drew 7,332 formulas with both versions, each inline and on its own line: none that was drawn before fails, and some that showed an error are drawn, such as `\mapsfrom`. One drawing changes: an `align`, `alignat` or `gather` that ends in `\\` now has an empty last row, as in LaTeX. The built CSS is the same file by file. No page changes.

## [2027-01-01] fix | Unstable unit tests

Some unit tests failed now and then on a busy machine, CI's among them, for pull requests that had nothing to do with them ([#175](https://github.com/Boathouse-Group/caderno/issues/175)).

- "Pending metadata" in `service.spec.ts`: a component test that called `/notes-stamp` made Vitest's server start the whole app, on the test database. Its email scheduler ran once a minute, and the background job that follows each tick parsed the notes the test was counting. That server now answers 503 to anything but a file, so the app does not start.
- "Shows the fences of a code block" in `live-preview.svelte.spec.ts`: the first code block of a run makes Vite list Prism's languages in a process of its own, which takes about 2 s on a free machine and over 6 s on a busy one. The test gave it 5 s. The file now renders math and code once before its tests.
- "Stays quick" in the same file, two tests: each gave a limit to some keys together, and with thousands of tags the first key alone always takes about a third of it. A pause of the machine used up the rest. Each test now compares the median key with the same limit per key, and no key may take 5 s.
- "The words of an image over two lines" in the same file: the image was drawn between the moment the test found a word and its click, which landed on another line. Opening a text in these tests now waits until it is read and drawn. Another test checks that code is readable before it is drawn, which the old order of these tests covered.

Pages: [testing](operations/testing.md).

## [2027-01-02] fix | The cursor stays on the heading chosen while editing

Choosing a heading in the outline while editing could send the cursor back, a moment later, to the line it was on before, the first one in a note just opened. The next words went there ([#177](https://github.com/Boathouse-Group/caderno/issues/177)). `goToLine` gave the focus with the element's own `focus()`, and CodeMirror then took the browser's cursor, still in its old place, as a move by the person. It now uses the editor's `focus()`, which puts the browser's cursor in its place at once.

This was the cause of the unstable story "While editing" of `NoteOutline.svelte`. The story also opens the list once, and no longer inside a retry whose second click closed it.

Pages: [notes and folders](features/notes-and-folders.md).
