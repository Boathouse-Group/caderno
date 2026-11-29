# Owner review

Prepared on 2026-11-26 for the owner's first review of v1. It says what is built, which product decisions the PM took on the owner's behalf and still need his eyes, what is missing and why, and how to try the app.

## How to try it

- **The development server**, from another machine: follow "HTTPS for a review from another machine" in [development](development.md), then open the review address in the browser (accept the self-signed certificate warning once). Sign-in links arrive in the development MailPit.
- **The demo account** `demo@example.test` has a filled notebook (Restaurante and Pessoal). Create your own account too; any address works, since every email stays in MailPit.
- **The screenshots** of every main screen at 1440 px and 390 px are on the `screenshots` branch, with an index ([testing](testing.md)).
- The development server uses the plan limits the PM decided, from a file outside the repository ([plans and limits](../features/plans-and-limits.md)).

## What is built

Every v1 feature page in the [index](../index.md) is marked done: the notebook on the web (reader, editor, notes and folders, search, history, recycle bin, export and import), the MCP connector with its 13 tools, OAuth connections with a scope and API tokens, private folders and protected notes, skills, folder sharing with acceptance, teams with administration, audit log and trial, plans and simulated payments, the email flows, onboarding, the public site, sign-in by email link, Google or another OpenID Connect provider and passkeys, the self-hosted install with its setup wizard, Caddy and a Helm chart, and the preparation for the Claude and ChatGPT directories. An end-to-end security review and an accessibility pass are done ([architecture overview](../architecture/overview.md)).

## The ui-sdk migration and the redesign, on `main`

The owner reviewed the migration to ui-sdk and the redesign on the development server and approved them for `main` on 2026-11-27. They were built on the `ui-sdk` branch and reached `main` in one fast-forward, together with the fix for folders ticked before hydration. What they bring:

- ui-sdk components used directly, themed by our own file ([decision 0059](../decisions/0059-ui-sdk-components-with-our-own-theme.md)).
- The "Celeste, Marinho e Sol, form C" palette and the Passagem logo ([decisions 0060](../decisions/0060-marinho-e-celeste-form-c-and-the-passagem-logo.md) and [0061](../decisions/0061-celeste-marinho-e-sol-form-c.md)), the note type ([0062](../decisions/0062-note-type-one-typeface-and-15-px.md)), the notebook view ([0063](../decisions/0063-the-notebook-view-and-its-sidebar.md)) and favourites ([0064](../decisions/0064-favourites-per-person-follow-the-note.md)).
- The homepage: the hero's mini demo and the dark band ([0065](../decisions/0065-hero-mini-demo-and-the-dark-band.md)), the line and the highlighter marks ([0071](../decisions/0071-the-homepage-line-and-highlighter-marks.md)) and the three variants of the line ([0073](../decisions/0073-three-variants-of-the-line.md)).
- One page width signed in ([0066](../decisions/0066-one-page-width-for-signed-in-pages.md)), the team offer ([0067](../decisions/0067-team-offer-on-the-plan-page-and-a-team-tab-for-admins.md)), the storage cap ([0068](../decisions/0068-a-reasonable-use-storage-cap-per-account.md)), the "Subir" transition ([0069](../decisions/0069-page-transition-subir.md)), the logo line and one header on every page ([0070](../decisions/0070-the-logo-line-under-the-signed-in-header.md) and [0072](../decisions/0072-one-header-on-every-page.md)).
- The browser's language by default, stored only when chosen, and the language menu in the footer ([0074](../decisions/0074-default-language-and-the-switch-in-the-footer.md)).

Decisions 0059 to 0074 were corrected in place while they lived only on `ui-sdk`. From now on, a change to any of them is a new decision ([AGENTS.md](../../AGENTS.md)).

## Decisions the PM took, for the owner to review

Each page says "PM, to be reviewed by the owner" in its origin.

- [0019](../decisions/0019-pt-pt-voice-tu.md): pt-PT copy addresses the reader as "tu".
- [0022](../decisions/0022-first-steps-emails-are-service.md) and [0033](../decisions/0033-email-review-and-team-billing.md): which emails are service messages (sent to everyone) and which are marketing (need consent).
- [0026](../decisions/0026-team-space-and-administration.md) and [0029](../decisions/0029-team-plan-choices.md): how teams work, teams on self-hosted installs, one team per account.
- [0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md): shares wait for acceptance, external images stay blocked, lapsed teams, seat changes.
- [0038](../decisions/0038-accessibility-and-plain-language-baseline.md) and [0052](../decisions/0052-reading-type-footers-and-wide-diagrams.md): the accessibility and plain-language baseline, the reading type size and the footers.
- Also approved by the PM without a page of their own: the redacted planning handoff, fonts served by the app, the personal-use mode without SMTP ([self-hosting](../features/self-hosting.md)), the optional Caddy profile, the image published to GHCR, the review account for the directories ([sign-in](../features/sign-in.md)), and the development plan limits.

## What is missing, and why

- **Payments.** Checkout, renewals and failures are simulated; no payment provider or key exists. Stripe needs the owner's account and keys, and the prices, which stay outside the repository. Until then the hosted service turns every checkout off by configuration ([plans and limits](../features/plans-and-limits.md), [decision 0077](../decisions/0077-team-checkout-by-configuration.md)). Tracked in [#14](https://github.com/Boathouse-Group/caderno/issues/14).
- **Legal texts.** The privacy policy and the terms are final for the hosted service and published without a legal review, by the owner's decision ([public site](../features/public-site.md)). A lawyer may still read them; both texts say that an important change is announced by email before it applies.
- **Public deploy.** Nothing is deployed. It needs the hosting choice, the domain, an SMTP provider, the production secrets and the plan configuration; CI already publishes a private image.
- **The name.** The name is Caderno ([decision 0054](../decisions/0054-product-name-caderno.md)), with the domain caderno.io. The brand still comes from configuration ([decision 0011](../decisions/0011-brand-from-configuration.md)); what remains is pointing the domain at the public deploy and using the name in the directory listings.
- **Directory submissions.** Ready but not submitted; they need the public deploy, the legal texts and the owner's accounts ([directory listing](directory-listing.md)). Tracked in [#15](https://github.com/Boathouse-Group/caderno/issues/15).
- **Repository.** It moved to `Boathouse-Group/caderno` ([decision 0075](../decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)) and stays private until the owner makes it public. The contribution, security and conduct files are at its root ([README](../../README.md)).
- **A valid certificate for the review address.** The development server uses a self-signed certificate, so passkeys and MCP clients that do not trust it do not work there; a review address with a real certificate is the owner's decision.
- **Later phases.** Excalidraw ([#29](https://github.com/Boathouse-Group/caderno/issues/29)), real Google credentials ([#17](https://github.com/Boathouse-Group/caderno/issues/17)), moving folders on the site ([#27](https://github.com/Boathouse-Group/caderno/issues/27)), and several providers at once ([#31](https://github.com/Boathouse-Group/caderno/issues/31)) are not in v1.

## Related

- [Development](development.md)
- [Directory listing](directory-listing.md)
- [Plans and limits](../features/plans-and-limits.md)
