# Wiki index

The catalogue of every page in the wiki. Caderno is a markdown notebook shared between a person and their AI assistant, with a remote MCP connector and a web reader and editor. The rules for this wiki are in [AGENTS.md](../AGENTS.md), and the changes to it are in [log.md](log.md). Immutable sources live in `raw/`.

**Reviewing v1?** Start with the [owner review](operations/owner-review.md): what is built, the ui-sdk migration and redesign now on `main`, the decisions to review, what is missing and how to try it.

## Product

- [Product overview](product/overview.md): vision, audience, what the app is and is not.
- [Glossary](product/glossary.md): the terms used across the product, wiki and code.

## Features

- [Notes and folders](features/notes-and-folders.md): markdown notes with front matter, wikilinks, folders and tags, created, renamed, moved and deleted on the site too.
- [Home and favourites](features/home-and-favourites.md): "Home" at the top of the sidebar, the start page with Favourites and Recent, and a star that marks a note for each person.
- [MCP connector](features/mcp-connector.md): the tools, economical reads, optimistic concurrency and scope enforcement.
- [Connections and OAuth](features/connections-and-oauth.md): OAuth 2.1, consent with scope, the connection record, settings, editing a connection's access and folders, and manual OAuth clients.
- [API tokens](features/api-tokens.md): scoped tokens for agents without OAuth.
- [Private folders and protected notes](features/private-folders-and-protected-notes.md): content that agents cannot see or cannot change.
- [Folder sharing](features/folder-sharing.md): sharing a folder with another user, who accepts or declines it, without re-sharing in v1.
- [Skills](features/skills.md): skills as notes, their kinds and three delivery layers, the built-in skills for note practice, and editing a built-in skill as one's own copy.
- [Teams](features/teams.md): the team plan, its space, administration, audit log and trial.
- [Versions and activity](features/versions-and-activity.md): a version per write, the recycle bin, restore and per-connection activity.
- [Export and import](features/export-import.md): zip, single note and PDF export, zip import, and deleting one's own account from the same tab.
- [Sign-in](features/sign-in.md): a sign-in email with a code and a link, Google or another OpenID Connect provider by configuration, and passkeys.
- [i18n](features/i18n.md): Portuguese (pt-PT) and English from day one, the browser's language by default, the language switch in the footer.
- [Plans and limits](features/plans-and-limits.md): the behaviour of limits, the team trial and payments, with no numbers.
- [Emails](features/emails.md): SMTP emails and the lifecycle flows A to H, their categories and how to send an issue.
- [Visuals](features/visuals.md): Mermaid in v1, Excalidraw in phase 2 ([#29](https://github.com/Boathouse-Group/caderno/issues/29)), no attachments.
- [Self-hosting](features/self-hosting.md): one-command install and a first-run setup wizard.
- [Admin tab](features/admin.md): accounts (counts only), suspension, sign-ups, admins, limits, status and the admin log, every change behind a recent sign-in.
- [Design system](features/design-system.md): the "Celeste, Marinho e Sol, form C" tokens, typography, the Passagem logo, the theme file and the ui-sdk components of the visual identity.
- [Onboarding](features/onboarding.md): milestones, the three live steps, guides per assistant, starter templates, the Demo folder of every new account, the welcome skill.
- [Public site](features/public-site.md): homepage, landing pages and how the company is presented.

## Architecture

- [Architecture overview](architecture/overview.md): the current design of the whole system.

## Decisions

- [0001 License AGPL-3.0](decisions/0001-agpl-3-open-source.md): fully open source under AGPL-3.0.
- [0002 Own storage](decisions/0002-own-storage-no-obsidian.md): Obsidian as inspiration only, no CouchDB, no Basic Memory code.
- [0003 SvelteKit](decisions/0003-sveltekit-for-app-site-and-mcp.md): one framework for the app, the site and the MCP server.
- [0004 No LLM inference](decisions/0004-no-llm-inference.md): the agent belongs to the user.
- [0005 No attachments](decisions/0005-no-attachments-text-visuals.md): no file or image hosting, visuals in text.
- [0006 Tool names](decisions/0006-keep-existing-tool-names.md): the connector keeps the existing tool names.
- [0007 Folder sharing](decisions/0007-folder-sharing-option-a.md): option A, the folder keeps its owner.
- [0008 Connections](decisions/0008-connections-per-agent-with-scope.md): one connection per agent, scope chosen at consent.
- [0009 Skills](decisions/0009-skills-as-notes-three-layers.md): skills as notes, delivered in three layers.
- [0010 LLM Wiki](decisions/0010-llm-wiki-in-the-repo.md): the wiki in the repository is the source of truth.
- [0011 Brand](decisions/0011-brand-from-configuration.md): the brand comes from configuration.
- [0012 PostgreSQL](decisions/0012-postgresql-only-store.md): PostgreSQL via Drizzle as the only store.
- [0013 Better Auth](decisions/0013-better-auth-oauth-provider.md): sign-in and the OAuth 2.1 authorization server.
- [0014 MCP SDK v2](decisions/0014-mcp-sdk-v2-sveltekit-endpoint.md): a stateless handler served from a SvelteKit endpoint.
- [0015 Paraglide](decisions/0015-paraglide-i18n.md): typed compile-time messages for i18n.
- [0016 Design system](decisions/0016-own-design-system-tailwind-v4.md): our own components on Tailwind v4 tokens (superseded by 0059).
- [0017 Markdown pipeline](decisions/0017-unified-remark-markdown-pipeline.md): one unified/remark pipeline for server and reader.
- [0018 Environment](decisions/0018-validated-env-sveltekit-3.md): runtime-validated configuration through `src/env.ts`.
- [0019 Portuguese voice](decisions/0019-pt-pt-voice-tu.md): pt-PT copy and emails address the reader as "tu".
- [0020 Links on move](decisions/0020-move-rewrites-only-writable-notes.md): a move rewrites links only where the caller may write.
- [0021 Shared folders](decisions/0021-shared-folders-as-mounts.md): shared folders appear as `@<name>` mounts, translated in one module.
- [0022 The first-steps emails are service messages](decisions/0022-first-steps-emails-are-service.md): A1 to A4 go to everyone, A5 to A9 need consent.
- [0023 Settings file](decisions/0023-settings-file-and-restart.md): the setup wizard saves a settings file, loaded as environment at start, and the app restarts to apply it.
- [0024 Setup code](decisions/0024-setup-code-and-first-admin.md): a code from the server log guards the first start, and only the wizard answers until the admin exists.
- [0025 Sign-ups by invitation](decisions/0025-self-hosted-signups-by-invitation.md): self-hosted sign-ups are invite-only unless the admin opens them.
- [0026 The team space, its administration and its trial](decisions/0026-team-space-and-administration.md): a mounted team folder, admin power stops at the team, admins edit team skills, the trial rules.
- [0027 The team space's own account](decisions/0027-team-space-owned-by-its-own-account.md): the team space is a folder of an account nobody signs in as, mounted for every member.
- [0028 Team audit log and revocation](decisions/0028-team-audit-log-and-revocation.md): an audit table written in each write's transaction, and revocation by a moment on the membership.
- [0029 Team plan choices, and teams on self-hosted installs](decisions/0029-team-plan-choices.md): the PM's review of ten team choices; teams on self-hosted, renaming allowed.
- [0030 Categories and timing of flows B, D, E, F and H](decisions/0030-categories-of-the-remaining-emails.md): which emails are marketing, who gets the team emails, no stale bursts.
- [0031 Simulated billing state](decisions/0031-simulated-billing-state.md): a subscription row, a billing clock in the email tick, and development-only tools.
- [0032 Issues queued by a script](decisions/0032-issues-queued-by-a-script.md): people write the issues of the opt-in lists; a script queues them and the app sends them.
- [0033 Team-trial email categories, pause notice, team billing and the stop after E3](decisions/0033-email-review-and-team-billing.md): the PM's answers on the remaining emails and simulated billing for paid teams.
- [0034 Team billing and the marketing pause](decisions/0034-team-billing-and-the-marketing-pause.md): a team's billing on its own account, the `lapsed` read-only state, the D1T to D6T emails, the pause read from the email log.
- [0035 Notes and folders on the site](decisions/0035-notes-and-folders-on-the-site.md): one path with the connector, folder renames in place, folder deletes to the recycle bin, the limits inside a mount.
- [0036 Sign-in with an OpenID Connect provider](decisions/0036-sign-in-with-an-openid-connect-provider.md): one provider, Google by default, every new account with a verified email, linked only on verified emails.
- [0037 Passkeys](decisions/0037-passkeys-added-by-signed-in-people.md): added by signed-in people in the settings, never creating accounts.
- [0038 Accessibility and plain language](decisions/0038-accessibility-and-plain-language-baseline.md): WCAG 2.1 AA checked by axe on every page, 44 px targets, one live region, a darker coral (since replaced by 0060), and the copy rules.
- [0039 Other people's text is data](decisions/0039-other-peoples-text-reaches-assistants-as-data.md): safe mount names, quoted labels, fenced note text, skills labelled by source, own folders first, raw skills at acceptance.
- [0040 Rate limits](decisions/0040-rate-limits-in-postgresql.md): one limiter in PostgreSQL, per client address (trusted proxies) and per subject, Better Auth's included.
- [0041 Security headers](decisions/0041-security-headers-and-content-security-policy.md): headers on every response, a nonce-based Content-Security-Policy, images in notes never loaded.
- [0042 Note size cap](decisions/0042-a-byte-cap-per-note.md): 256 KB per note on every write path, the import's per-file cap too.
- [0043 Recent sign-in for instance settings](decisions/0043-instance-settings-need-a-recent-sign-in.md): saving needs a sign-in from the last 10 minutes (superseded by 0093).
- [0044 Hidden folders answer "not found"](decisions/0044-hidden-folders-answer-writes-as-not-found.md): writes never reveal a private folder.
- [0045 Exports are form posts](decisions/0045-exports-are-form-posts.md): notebook and team exports by POST from the site, limited.
- [0046 Other people's connections stay unnamed](decisions/0046-other-peoples-connections-stay-unnamed.md): a neutral label in the owner's history and recycle bin.
- [0047 Replacing a connection](decisions/0047-replacing-a-connection-matches-the-client.md): matched by the registered client id, never the name alone.
- [0048 Self-hosted port and body size](decisions/0048-self-hosted-port-and-body-size.md): the compose port on loopback, `BODY_SIZE_LIMIT=52M` everywhere.
- [0049 Shares need acceptance, external images, lapsed teams, seats and sign-in consent](decisions/0049-share-acceptance-and-fifth-milestone-answers.md): the PM's answers in the fifth-milestone brief.
- [0050 Share acceptance as built](decisions/0050-share-acceptance-as-built.md): share states, sign-up is not a yes, the S1 email, declines remembered per folder and address, migration `0013`.
- [0051 Seat changes and lapsed-team emails](decisions/0051-seat-changes-and-lapsed-team-emails.md): seat changes keep the period with an adjustment for the days left, D6T and D8T to admins only.
- [0052 Reading type, footers and wide diagrams](decisions/0052-reading-type-footers-and-wide-diagrams.md): notes at 19 and 20 px in the same column (notes 15 px since 0062, the legal pages keep it), larger bullets (grey since 0060), checkbox-only tasks, a short footer in the app, wide diagrams scroll at their natural size.
- [0053 Pricing page with four plans](decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md): Free, Personal, Team (self-service trial) and Enterprise; amounts only in the hosted pricing file, team rules from `src/lib/teams.ts` (from `PLANS_CONFIG` since 0079).
- [0054 Product name Caderno](decisions/0054-product-name-caderno.md): the name is decided, the domain is caderno.io, and the brand still comes from configuration (the repository's name superseded by 0075).
- [0055 A missing resource means the MCP endpoint](decisions/0055-a-missing-resource-means-the-mcp-endpoint.md): a token request without `resource` is for `<ORIGIN>/mcp`, for every client.
- [0056 Manual OAuth clients, per person](decisions/0056-manual-oauth-clients-per-person.md): created, rotated and deleted in the settings through Better Auth, client routes closed over HTTP, anonymous DCR.
- [0057 Discovery at the root, and one MCP address](decisions/0057-discovery-at-the-root-and-one-mcp-address.md): the authorization server metadata also at the bare root; `/mcp` without a slash.
- [0058 No client credentials grant](decisions/0058-no-client-credentials-grant.md): only the authorization code and refresh token grants, in discovery, at the token endpoint and at registration.
- [0059 ui-sdk components with our own theme](decisions/0059-ui-sdk-components-with-our-own-theme.md): ui-sdk used directly in pages, no `web.css`, the theme in `theme.css`, the layer order, the exact beta pin, dialogs and confirmations first.
- [0060 Marinho e Celeste, form C, and the Passagem logo](decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md): white, ink, navy and sky, 1 px lines, 8 and 10 px corners, one soft shadow, the contrast table, and the logo with its variants, small mark and email PNG (colour roles and small mark superseded by 0061).
- [0061 Celeste, Marinho e Sol, form C](decisions/0061-celeste-marinho-e-sol-form-c.md): sky primary with ink text, navy for links, emphasis and the highlighted card, sun for tags and chips, the new contrast table, and the crop of the loop as the small logo.
- [0062 Note type](decisions/0062-note-type-one-typeface-and-15-px.md): one typeface inside a note, DM Sans for its text, headings and title (the title an assumption, one token to flip back), Fraunces everywhere else; notes at 15 px with a line height of 1.6, the legal pages and the editor unchanged.
- [0063 The notebook view and its sidebar](decisions/0063-the-notebook-view-and-its-sidebar.md): note, folder, search, recycle bin and shared in one route group at their old addresses, a sidebar that collapses from 1024 px (button, Ctrl+\, a cookie and localStorage, a form post without scripts), the note's actions under its title.
- [0064 Favourites per person, following the note](decisions/0064-favourites-per-person-follow-the-note.md): a `favourite` table by note id (migration `0014`), access checked on every read, deleted when access ends, site only, not exported.
- [0065 The hero's mini demo and the homepage's dark band](decisions/0065-hero-mini-demo-and-the-dark-band.md): the conversation and its note beside the title from 1024 px, below the buttons on a phone; the open-source section in ink with white text, "Sempre." in sun (a sun mark with ink text since 0071), a sky button and a white focus ring.
- [0066 One page width for signed-in pages](decisions/0066-one-page-width-for-signed-in-pages.md): every signed-in page at the notebook's 1280 px, settings cards at the full width, fields capped by what is typed in them.
- [0067 The team offer on the plan page](decisions/0067-team-offer-on-the-plan-page-and-a-team-tab-for-admins.md): both ways up in the plan card, the team's trial and purchase in a window (`?team` without scripts), members leave from the plan card, the Team tab only for admins.
- [0068 A reasonable-use storage cap](decisions/0068-a-reasonable-use-storage-cap-per-account.md): an optional `storageBytes` per plan, off by default and on self-hosted, an indexed sum of every note an account owns, growth refused above it, never shown.
- [0069 The page transition "Subir"](decisions/0069-page-transition-subir.md): only the content area moves, the old page fading out in 120 ms and the new one rising 12 px in 300 ms, the header's marker sliding; inside a section only the inner area enters; none with reduced motion or without the View Transitions API.
- [0070 The logo line under the signed-in header](decisions/0070-the-logo-line-under-the-signed-in-header.md): the grey separator replaced by the mark drawn across the screen (navy hand with two loops, sky steps of one width rising to the right, 2.5 px non-scaling stroke, 24 px), 12 px under the row and 18 px above the page; on every page since 0072.
- [0071 The homepage's line and highlighter marks](decisions/0071-the-homepage-line-and-highlighter-marks.md): the logo's line across the homepage (under the title, in the demo, a band edge to edge, through the three steps, the history's writers, the dark band) at a constant 4 px, sun and sky marks behind a title's keywords from Paraglide markup, the symbol on the last band, the name huge under the homepage's footer (the line's drawings and the band superseded by 0073).
- [0072 One header on every page](decisions/0072-one-header-on-every-page.md): one `SiteHeader.svelte` for the site and the app, signed in or not, 92 px with the logo line and no grey separator, only the items changing; `scrollbar-gutter: stable` so short and long pages share their edges (the language switch moved to the footer by 0074).
- [0073 Three variants of the line](decisions/0073-three-variants-of-the-line.md): short in the hero's mini demo only (the mock-up's drawing, steps alternating between two heights; no line under the title), long across the screen (the header and the dark band), and one continuous line behind the three steps' circles, with a window on it beside each number on a phone; never unified; the band after the hero removed.
- [0074 The default language, and the language switch in the footer](decisions/0074-default-language-and-the-switch-in-the-footer.md): without a choice the browser's language when it is ours in any region (pt-BR opens in pt-pt), else English, the stored choice always winning and stored only when the person chooses it, through Paraglide's strategies; the switch in every footer a menu of links (a label, a button with the current language, a list that opens upwards), each language named in its own, with or without scripts.
- [0075 The repository moves to Boathouse-Group/caderno](decisions/0075-the-repository-moves-to-boathouse-group-caderno.md): the source link, the chart, the image at `ghcr.io/boathouse-group/caderno` and the package name follow it; private until the owner makes it public.
- [0076 Expired personal data deleted by the tick](decisions/0076-expired-personal-data-deleted-by-the-tick.md): the email tick's `retention` step deletes sessions and verification rows past their end and request counters past their window, as the privacy policy promises.
- [0077 The team checkout by configuration](decisions/0077-team-checkout-by-configuration.md): `teams.checkout` in `PLANS_CONFIG`, off when absent; without it only the trial is offered (no trial either since 0080), so the hosted service runs with no simulated payment.
- [0078 The hosted service says it opens soon](decisions/0078-the-hosted-service-says-it-opens-soon.md): with plans and invite-only sign-ups, the sign-in page, the provider refusal and the "link sent" screen say that the service opens soon; a self-hosted install keeps "by invitation" (the "link sent" line worded for the email by 0085).
- [0079 The team plan's numbers in the configuration](decisions/0079-team-numbers-in-configuration.md): `teams.minSeats` (1 when absent) and `teams.trial` (days and seats; absent, no trial) in `PLANS_CONFIG`, placeholders in the repository, every text that states them reading them from there.
- [0080 No team trial without the team checkout](decisions/0080-no-team-trial-without-the-team-checkout.md): with `teams.checkout` off, no page offers the trial and the server refuses it; the pricing card and `/equipas` lead to the business contact.
- [0081 Account deletion on request](decisions/0081-account-deletion-by-an-operator-script.md): `scripts/delete-account.ts`, a dry run by default and one transaction with `--delete`, refusing the cases that need a product decision (partly superseded by 0104).
- [0082 The trial emails follow the trial's length](decisions/0082-the-trial-emails-follow-the-trial-length.md): the delays of flow F are for 30 days and shrink in proportion in a shorter trial, F23 states the days left.
- [0083 The privacy policy and the terms only on the hosted service](decisions/0083-privacy-policy-and-terms-only-on-the-hosted-service.md): `/privacidade` and `/termos` answer 404 without `PLANS_CONFIG`, and no footer, page or document links them.
- [0084 SMTP credentials only over TLS](decisions/0084-smtp-credentials-only-over-tls.md): with an SMTP user and without implicit TLS the transport requires STARTTLS, so a stripped offer fails the send instead of leaking the password.
- [0085 Sign-in by a code in the email](decisions/0085-sign-in-by-a-code-in-the-email.md): one email with a 6-digit code first and the link second, both for 10 minutes and once, 3 tries per code, the same gate, the `emailOTP` routes closed over HTTP, our own limits on typed codes.
- [0086 Real icon URLs, and brand icons from configuration](decisions/0086-real-icon-urls-and-brand-icons-from-configuration.md): `/favicon.ico` and the other icons served by a route at real URLs for crawlers, and `APP_ICON_DIR` to replace them on a self-hosted install (`robots.txt` served by a route since 0103).
- [0087 Error reports and server logs in Sentry](decisions/0087-error-reports-and-server-logs-in-sentry.md): on only with `PUBLIC_SENTRY_DSN`, nothing a person wrote and no address or email in any event or log, warnings and errors as logs and error lines as issues, no tracing or replay, the browser through `/erros`, one release per commit with source maps uploaded in the image build and never served, an email per new issue, and a clean exit after SIGTERM.
- [0088 Admins in a table, and the configured admin](decisions/0088-admins-in-a-table-and-the-configured-admin.md): the `admin` table, `ADMIN_EMAIL` at start and at sign-in, never the last admin (an advisory lock), an email to every admin, not Better Auth's admin plugin.
- [0089 The Admin tab shows counts and logs every action](decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md): no note text, titles or folder names, the account actions, deletion with the script's code, `admin_action` in each action's transaction (the deleted account's id cleared since 0104).
- [0090 A suspended account signs in and only exports](decisions/0090-a-suspended-account-signs-in-and-only-exports.md): the notice and the export, one central check in the request hook, 403 for its connections and tokens, nothing deleted.
- [0091 Sign-ups held in the database](decisions/0091-sign-ups-held-in-the-database.md): `SIGNUPS` and `SIGNUP_ALLOW` only the first value, every rule reads the saved value.
- [0092 Admins without limits, NO_LIMITS and plans by hand](decisions/0092-admins-without-limits-no-limits-and-plans-by-hand.md): all through `getPlan`, `NO_LIMITS` only in the environment, a plan's end date read on the fly.
- [0093 A recent sign-in in a window](decisions/0093-a-recent-sign-in-in-a-window-with-an-email-code.md): every action of the Admin tab, a passkey or the sign-in code by email in a window, then the action goes on; supersedes 0043.
- [0094 The status section and email send failures](decisions/0094-the-status-section-and-email-send-failures.md): `APP_VERSION`, the database, the last dump in `operation_run`, failures kept 30 days, totals.
- [0095 Editing a connection in place](decisions/0095-editing-a-connection-in-place.md): access and folders of a connection or token changed in the settings, at the next request with the same token, a recent sign-in only to add access, each change in the activity view by folder id.
- [0096 A connection's activity kept for 30 days](decisions/0096-connection-activity-kept-30-days.md): the tick's `retention` step deletes `connection_usage` and `connection_change` rows older than the activity view's period, one constant for both.
- [0097 Product analytics and session replay in PostHog](decisions/0097-product-analytics-and-session-replay-in-posthog.md): on only with `PUBLIC_POSTHOG_KEY`, the slim SDK with no external loading, memory persistence and no cookies, every text, input and content attribute masked in recordings, route ids for every URL, the browser through `/eventos`, an HMAC of the account id, and a server event for sign-ups refused while sign-ups are closed.

- [0098 New access needs a recent sign-in](decisions/0098-new-access-needs-a-recent-sign-in.md): both passkey registration routes refused to a session older than 10 minutes in Better Auth's hook, the same rule for a new API token and a new manual client, the recent sign-in's window on the pages (consent and rotation added by 0101).
- [0099 Only the configured admin and the first-setup admin change the installation settings](decisions/0099-only-the-configured-and-first-setup-admins-change-the-installation-settings.md): the email server and provider section is hidden from other admins, and the log row names the groups changed.
- [0100 Limits on the analytics proxy, and a rebuilt elements chain](decisions/0100-limits-on-the-analytics-proxy-and-a-rebuilt-elements-chain.md): 1 MiB bodies, 20 requests in flight, null-body statuses, `$elements_chain` rebuilt from the kept elements.
- [0101 Consent and a new client secret need a recent sign-in, and a new passkey sends an email](decisions/0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md): "Allow" at `/connect` and a manual client's new secret behind the recent sign-in's window (Better Auth's consent route too, "Cancel" never), and the service email P1 after a passkey is stored; supersedes 0098 in part.
- [0102 Improvements are tracked as GitHub issues](decisions/0102-improvements-are-tracked-as-github-issues.md): every improvement we want is an issue in the repository, the wiki links to it while the work is not done, and vulnerabilities follow the security policy.
- [0103 A sitemap, and robots.txt served by a route](decisions/0103-a-sitemap-and-robots-txt-served-by-routes.md): `/sitemap.xml` from `PUBLIC_ROUTES` on `ORIGIN`, one address per page, the legal pages only on the hosted service; `/robots.txt` still allows everything and names the sitemap; supersedes 0086 in part.
- [0104 A person deletes their own account in the settings](decisions/0104-a-person-deletes-their-own-account-in-the-settings.md): "Your data" leads to a page that offers the export, says what goes and stays, and deletes with the script's code after a recent sign-in, the typed email and a second question; refusals as advice, the goodbye page and a service email; every deletion also clears the sign-in code, the saved allow list's entry, the setup address and the account's id in the admin log, and keeps a labelled SHA-256 of the id for 30 days to delete it again after a backup restore (`--redelete-from-hashes`); supersedes 0081 and 0089 in part.
- [0105 Built-in skills for note practice, and the playbook pointer](decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md): `note-conventions` with one primary note per topic, MOCs and sub-notes past about 15,000 characters and reading the MOC first; the new `session-start-playbook`; `save-session-decisions` integrating, propagating and keeping "Where the work is"; a playbook is the note named `Playbook` directly in the folder, locked and accepted like a skill, and `start_session` names it by path as data.
- [0106 A built-in skill edited as the person's own copy](decisions/0106-a-built-in-skill-edited-as-the-persons-own-copy.md): "Edit" makes `Skills/<name>.md` from the shipped file with its `default-version`, the copy replaces the built-in skill everywhere under one label, it counts like any note, "Back to the default" moves it to the recycle bin, and a changed shipped file shows "a newer default exists" without merging.
- [0107 A Demo folder for every new account](decisions/0107-a-demo-folder-for-every-new-account.md): written at sign-up in the account's language and once, with the configured brand; `is_template` so it never counts toward the note limit, `is_demo` so the three steps and templates still show; not for existing accounts, and the first assistant session not steered.
- [0108 Storybook for the components](decisions/0108-storybook-for-the-components.md): Storybook 11.0.0-rc.1 (the first line with SvelteKit 3), Svelte CSF stories beside every component in both languages, the app's theme and Vite config, SvelteKit's modules mocked and `$app/env/public` from a file, `pnpm test:storybook` with axe apart from `pnpm test`, nothing in the image; `/design` stays the visual identity's page.
- [0109 Assistants do not manage favourites](decisions/0109-assistants-do-not-manage-favourites.md): the connector gets no favourite tools and shows no favourites; #33 is closed as not planned.
- [0110 End-to-end tests on their own database](decisions/0110-end-to-end-tests-on-their-own-database.md): both end-to-end apps start on `cais_e2e`, emptied and migrated by the first app's command, the main one on port 5192 beside the dev server; the saved sign-ups' copy and the deletion of test accounts go.
- [0111 Migrations run with a lock timeout](decisions/0111-migrations-run-with-a-lock-timeout.md): the migrations run on a connection of their own with a 5 s `lock_timeout`, so one that cannot get its lock fails the start, which the platform retries, while the old pod keeps serving; the app's pool has no lock timeout.
- [0112 Starter notes written in one transaction](decisions/0112-starter-notes-written-in-one-transaction.md): the Demo folder and the starter vaults are written in one transaction with the rules of `writeNote`, which takes the Demo from about 80 ms to 37 ms of the sign-up, still complete on the first page.
- [0113 Release tags, and backups of the Compose install](decisions/0113-release-tags-and-backups-of-the-compose-install.md): a tag `vX.Y.Z` publishes the image `X.Y.Z` after the whole CI, the Compose install pulls the release `CADERNO_VERSION` names (no `latest`, no `X.Y`), `compose.build.yaml` builds from source, and a backup is a `pg_dump` plus a `tar` of `/data`.
- [0114 Note descriptions from the Open Knowledge Format](decisions/0114-note-descriptions-from-the-open-knowledge-format.md): only OKF's `description` (spec 0.3 at `527e81aff5`, read 2026-11-29), returned by `search_notes` under the connection's scope and nothing for a note without one, shown under the title on the note page and in the site's search, and asked for by `note-conventions`; no `type`, OKF `status`, OKF links or `index.md`/`log.md`.
- [0115 Links to notes the reader cannot open look like links to missing notes](decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md): one rule for private folders, connection folders, shares and team spaces; one resolver for the site and the connector, in the note's own notebook (the owner's, limited to the mount, as `@mount/…`), with no 500-note cap; `get_note_metadata` splits links into `resolved` and `unresolved`; a new tooltip and no action on the missing link.
- [0116 Links left by a move are fixed on the site](decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md): a notice at the top of a note whose link opens nothing and names an earlier path of a note the reader can open, from the version history in one query; "Fix the link" rewrites that one note as a site change, only where the person may change it; the same fixed line in every `move_note` reply.
- [0117 Folders move on the site](decisions/0117-folders-move-on-the-site.md): "Rename or move" on the folder page, a form post that works without JavaScript; no shared folder under a private one and no nested shares with the same person, refused in the service; warnings for leaving a private folder and entering a shared one, confirmed before the move; the path cap as the only depth bound.
- [0118 The notes view refreshes itself](decisions/0118-the-notes-view-refreshes-itself.md): a check when the tab comes back and every 30 s while visible, paused while hidden, with a dialog open or a post pending; a stamp of what the person can see, scoped to each share and team space; the editor never touched, the conflict shown at once, a "gone" notice instead of a 404.
- [0119 Account deletion takes shared folders and a team of one](decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md): folders others accepted go with the owner's account, counted first; a team of one goes with its space; the only admin of a team with members is refused; each team left logs "Left (account deleted)" and keeps the name and email.

## Operations

- [Development](operations/development.md): local setup, Storybook, email in development and quality gates.
- [Testing](operations/testing.md): Vitest, Playwright, the Storybook tests and the wiki lint.
- [Directory listing](operations/directory-listing.md): readiness for the Claude and ChatGPT directories, listing texts and test cases, and what a Google Connected Console listing would need.
- [Owner review](operations/owner-review.md): the state of v1 for the owner's review, the ui-sdk migration and redesign on `main`, the PM decisions to check and what is missing.
- [Kubernetes](operations/kubernetes.md): the Helm chart, how to install it, pin settings and check it offline.
- [Hosted service](operations/hosted-service.md): how caderno.io is run, the configuration it sets and why, error reports, product analytics, the tick, backups and deleting an account on request.
