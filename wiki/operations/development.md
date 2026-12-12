# Development

Local development of the app.

## Prerequisites

- Node 22.18 or later (TypeScript files in `scripts/` run with Node's type stripping) and pnpm 12.
- PostgreSQL 16 or later, with a superuser to create the development role.
- An SMTP server that never delivers outside, for sign-in emails: a local or dedicated [MailPit](https://mailpit.axllent.org/).
- Playwright's Chromium for the end-to-end test: `pnpm exec playwright install chromium`.

## Install and configure

```sh
pnpm install
cp .env.example .env
```

Configuration is validated at startup from `src/env.ts` ([decision 0018](../decisions/0018-validated-env-sveltekit-3.md)); the app refuses to start and names the variable when a value is wrong. Required: `DATABASE_URL`, `ORIGIN`, `BETTER_AUTH_SECRET` (32+ random characters, e.g. `openssl rand -hex 32`), `SMTP_HOST`, `MAIL_FROM`. `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `PUBLIC_APP_NAME` have defaults. Never commit `.env`.

Sign-in with a provider is off unless `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are set; `OIDC_ISSUER` (unset: Google) and `OIDC_NAME` choose the provider and the button's label ([sign-in](../features/sign-in.md)). The development `.env` leaves them unset: the end-to-end tests start their own app with the test provider ([testing](testing.md)). To try it by hand, run `node tests/e2e/helpers/oidc-provider.ts` and start the app with `OIDC_ISSUER=http://127.0.0.1:5197 OIDC_CLIENT_ID=e2e-client OIDC_CLIENT_SECRET=e2e-client-secret`. Passkeys need nothing: the relying party is the host of `ORIGIN`, and `localhost` works in the browser.

Request limits are on in development too ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)). `RATE_LIMITS='{"signin_email":{"max":50,"window":60}}'` changes one, `RATE_LIMITS=off` turns them all off except the tries at a sign-in code per address (`signin_code_email`, 10 per 15 minutes), which stay on; `delete from rate_limit` in the dev database clears what was counted. `TRUSTED_PROXIES` stays unset locally (the dev server is reached directly). `BODY_SIZE_LIMIT` matters only for the built server (`vite dev` has no limit); the image and CI set `52M`.

`.env.test` is committed on purpose: it points the Vitest suite at the disposable `caderno_test` database and holds no secret. A git-ignored `.env.test.local` overrides it, for example to point the suite at a database with a password.

## Database

Create the role and two databases, one for the dev server and one that the test suite wipes on every run. `.env.example` and `.env.test` use the password `caderno_dev`. The end-to-end run creates its own, `caderno_e2e`, on the same server when it is missing ([testing](testing.md)):

```sh
createuser --createdb --pwprompt caderno
createdb -O caderno caderno_dev
createdb -O caderno caderno_test
```

In the shared development environment, the databases run in a PostgreSQL 16 service in the development namespace, with the data on a persistent volume, so they survive a replaced dev container (its manifests live outside the repository). It holds `caderno_dev`, `caderno_test` and `caderno_e2e`. `DATABASE_URL` in `.env` points at it. The service and the dev MailPit stay stopped when nobody develops: start both before `pnpm dev` or the tests.

### Move an existing install to the current names

An install made before 12 December 2026 has another role and other database names ([decision 0155](../decisions/0155-the-development-names-are-caderno.md)). These steps copy the development data to the current ones. They do not change the old role or its databases, since other projects can use the same role.

1. Stop the dev server and the tests.
2. Create the role `caderno` and the two databases, as above. Run the commands as a superuser: when your login name is not one, add `-U <superuser>`, and `-h localhost` when the server refuses the socket. In the PostgreSQL container image, the superuser is the old role.
3. Copy the data through a file outside the repository. Set `OLD_DATABASE_URL` to the `DATABASE_URL` in your `.env`. A copy that fails changes nothing in `caderno_dev`, and you can run it again:

   ```sh
   umask 077
   pg_dump --no-owner --no-privileges -f /tmp/old-dev.sql "${OLD_DATABASE_URL:?}" &&
     psql --single-transaction -v ON_ERROR_STOP=1 -q -f /tmp/old-dev.sql "postgres://caderno:caderno_dev@localhost:5432/caderno_dev"
   ```

   `caderno_dev` must be empty: when the app has already started on it, delete it and create it again. Delete the file at the end, since it holds your notes.

4. Put the new role, password and database in `DATABASE_URL`, in `.env` and in `.env.test.local` if you have one.
5. Where `.env` or `.env.local` sets them to the old test domain, change `CONTACT_EMAIL` to `team@caderno.test`, `SUPPORT_EMAIL` to `support@caderno.test` and `REVIEW_ACCOUNT_EMAIL` to `review@caderno.test`. The app makes a review account for the new address when it starts. To keep the notes of the old one, change its address first: `update "user" set email = 'review@caderno.test' where email = '<old address>'`, in `caderno_dev`.
6. Start the dev server and check that your notes are there. Then, as the old role or a superuser, delete the old databases of the project with `dropdb`. Delete the old role with `dropuser` only if nothing else uses it. In the container image it is the server's own superuser, and it stays.

The app applies the SQL migrations in `drizzle/` when it starts. After changing `src/lib/server/db/schema.ts`, generate a migration with `pnpm db:generate` and commit it. After changing the Better Auth plugins, regenerate their tables with `pnpm auth:schema`, then `pnpm db:generate`.

## Run

```sh
pnpm dev
```

The dev server listens on `http://localhost:5190` (port 3000 is often taken). `ORIGIN` must match the address clients use, because it is the OAuth issuer and the MCP resource. An MCP client connects to `<ORIGIN>/mcp`.

### HTTPS for a review from another machine

`@better-auth/mcp` refuses an `http://` resource that is not a loopback address, so a dev server reached by name from another machine needs HTTPS. With `DEV_HTTPS_CERT` and `DEV_HTTPS_KEY` set in `.env` (paths to a PEM certificate and key) and an `https://` `ORIGIN`, `pnpm dev` serves HTTPS on port 5190 on every interface and allows the host of `ORIGIN` (`devHttps` in `vite.config.ts`). Without them nothing changes; tests, builds, `vite preview` and CI never use it.

To set up such a review, with `<review-host>` standing for the name the other machine uses:

1. Make `<review-host>` reach the dev server's port 5190 from the reviewer's machine (local DNS, a private network or a VPN), and resolve to the dev server's own address on the dev server too (a line in `/etc/hosts`), so Node clients there reach the same name.
2. Make a self-signed certificate for that name and keep it outside the repository:

   ```sh
   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 365 \
     -keyout key.pem -out cert.pem -subj "/CN=<review-host>" \
     -addext "subjectAltName=DNS:<review-host>,DNS:localhost,IP:127.0.0.1"
   ```

3. In `.env`, set `ORIGIN=https://<review-host>:5190` and point `DEV_HTTPS_CERT` and `DEV_HTTPS_KEY` at the two files. Node clients (the demo script) trust the certificate through `NODE_EXTRA_CA_CERTS` set to the certificate's path.
4. The reviewer opens `https://<review-host>:5190`. The browser warns that the certificate is not trusted: open the advanced details and continue to the site. The browser remembers the choice for a while.
5. Sign in with any `@example.test` address. The sign-in email arrives in the development MailPit (its web page is at `MAILPIT_URL`): type its code on the sign-in page, or open its link in the same browser. To see a full notebook, sign in with `demo@example.test`: the `Restaurante` and `Pessoal` folders from the [demo account](#demo-account) script. To see the Admin tab, set `ADMIN_EMAIL` to your account's address in `.env.local` (git-ignored) and restart the dev server ([admin tab](../features/admin.md)).

What does not work through such an address, by choice: passkeys (browsers refuse WebAuthn on a page with a certificate error) and assistants or other MCP clients that do not trust the certificate.

A review can show the hosted service's limits: point `PLANS_CONFIG` in `.env` at a plans file kept outside the repository, so the numbers stay out of the public code. CI and the end-to-end tests use the test numbers in `config/plans.e2e.json`, which the tests' apps set themselves.

The end-to-end tests never reach the dev server: they start their own apps on `http://localhost:5192` and `http://localhost:5191`, on the `caderno_e2e` database, whatever the dev server's `ORIGIN` ([testing](testing.md)). A run with one file is `pnpm exec playwright test tests/e2e/history.e2e.ts --workers=1`.

With `PLANS_CONFIG` set, as in the development `.env` and CI, the app behaves as the hosted service and never runs the self-hosted setup wizard. Without it, a fresh database starts in setup mode and only `/setup` answers ([self-hosting](../features/self-hosting.md)). To run the production build the way the image does, `pnpm build && node scripts/start.ts`; it keeps its settings file in `data/` (ignored by git).

## Storybook

Every component in `src/lib/components/` has its stories beside it, in a `*.stories.svelte` file, shown by Storybook with the app's theme and messages ([decision 0108](../decisions/0108-storybook-for-the-components.md)).

- `pnpm storybook` serves it at `http://127.0.0.1:6190` (not Storybook's usual 6006, which other tools on a developer's machine use). The toolbar's globe switches between Português and English; the a11y panel runs axe on the open story.
- **In the shared development environment**, run `pnpm storybook:dev-server` next to `pnpm dev`: the same Storybook on `0.0.0.0:6190`, over plain HTTP, reachable through WARP at `http://devserver-caderno-storybook.devserver-ns.svc.cluster.local:6190` (the Service is created outside the repository). It runs only while the dev server runs: start it after `pnpm dev` and stop it with it, and stop both before any browser test (`pnpm test:storybook`, Playwright).
- `pnpm build-storybook` writes a static copy to `storybook-static/` (ignored by git and never in the image).
- `pnpm test:storybook` runs every story as a test in a headless browser, with axe ([testing](testing.md)). It is a browser test: stop `vite dev` and Storybook's dev server first.

To add stories for a component, create `<Component>.stories.svelte` next to it:

```svelte
<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Thing from './Thing.svelte';

	const { Story } = preview.meta({ component: Thing, args: { disabled: false } });
</script>

<Story name="Default">
	{#snippet template(args)}<Thing {...args} label={m.some_label()} />{/snippet}
</Story>
<Story name="Disabled" args={{ disabled: true }}>
	{#snippet template(args)}<Thing {...args} label={m.some_label()} />{/snippet}
</Story>
<Story
	name="English"
	globals={{ locale: 'en' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByText(m.some_label())).toBeVisible();
	}}
>
	{#snippet template(args)}<Thing {...args} label={m.some_label()} />{/snippet}
</Story>
```

- Text comes from the messages, called inside a template (or through `text(m.key)` from `#storybook/snippets.ts` for a `children` snippet), so it follows the toolbar's language; a message called in `args` would stay in the language the file loaded in. A required prop still needs a value in the meta's `args`, even when every template replaces it.
- A component that reads `$app/state` gets its page in `beforeEach` (`page.url = new URL('/notes', location.origin)`). A form that posts through `use:enhance` gets the server's answer from `formAction.mockResolvedValue(...)` (`@storybook/sveltekit/forms.mock`). `$app/env/public` comes from `.storybook/env-public.ts`.
- A dialog is drawn outside the story's root: query it with `screen` and set `parameters: { a11y: { context: 'body' } }`.
- Run `pnpm check`, the file-level lint and `pnpm test:storybook` before committing.

## Email in development

All emails sent in development go to a dedicated MailPit and never leave it. The app sends over SMTP; the default dev setup uses no TLS and no authentication (with a username set, the app requires STARTTLS, [decision 0084](../decisions/0084-smtp-credentials-only-over-tls.md)). The MailPit API (`/api/v1/`) lets the end-to-end test and the demo script read the magic link. Both look for MailPit at `http://localhost:8025`, its default web port. When it is elsewhere, set `MAILPIT_URL`: the end-to-end tests read it from the environment, `.env` or `.env.local`, and the demo script from the environment or `.env` ([sign-in](../features/sign-in.md), [emails](../features/emails.md)).

Never point a development instance at a real mail server.

### Development tools

Under `pnpm dev` (and in a build only with `DEV_TOOLS=on`, as CI sets for the end-to-end tests) two tools help test the timed emails ([emails](../features/emails.md)). `DEV_TOOLS` is `on` or `off`; any other value, `false` included, stops the start.

- `POST /dev/email-tick`, signed in, runs the email scheduler now, or as if it were the moment in a JSON body `{ "at": "2026-11-30T08:31:00Z" }` (for the Monday weekly summary). With `at` it only acts on your own account and the teams you administer. Move other dates in the database first, as the end-to-end tests do.
- "Simulate a failed payment" on `/settings/plan` for a paid plan, which starts flow D, and on `/settings/team` for admins of a paid team, which starts its team variants (D3T to D6T). Simulated billing only: hidden for a subscription Stripe runs.

To send an issue of an opt-in list, see flow H on the [emails](../features/emails.md) page.

## Payments with the Stripe sandbox

Without Stripe keys billing is simulated, as in CI and the unit tests (which set no Stripe client, whatever `.env` holds). To try real payments, in test mode only ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)):

1. In the Stripe sandbox, create one product per plan sold (the Personal plan and the Team plan) and put their ids in the private pricing file as `stripeProduct`, next to the amounts. Never in the repository.
2. Put a test-mode secret key in the git-ignored `.env` as `STRIPE_SECRET_KEY`. A live key stops the start.
3. Install the Stripe CLI and forward the webhooks to the dev server, with the key from the environment and the output kept free of secrets: `stripe listen --api-key "$STRIPE_SECRET_KEY" --forward-to https://localhost:5190/stripe/webhook --skip-verify --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.paid,invoice.payment_failed,invoice.payment_action_required`. Its signing secret is the same for the device and account; put it in `.env` as `STRIPE_WEBHOOK_SECRET`. Restart the dev server after changing either.
4. Pay on Checkout with Stripe's test cards (`4242 4242 4242 4242`, any future date and code).
5. To move a subscription through time, give its customer a test clock before the checkout (create the clock and a customer on it, then set `billing_profile.stripe_customer_id` of the account to that customer; the checkout reuses it) and advance the clock. A renewal fails with the test payment method `pm_card_chargeCustomerFail` as the subscription's default, and waits for the bank with `pm_card_authenticationRequired`. The email scheduler sends D3 within a minute, to MailPit.

The billing clock runs inside the email scheduler, which starts with the server: code changes to billing reach it only after a restart, while pages and webhooks take them at once.

## Demo account

`node --env-file-if-exists=.env scripts/seed-demo.ts` fills a demonstration notebook in Portuguese on a running app, for reviews and screenshots. It uses the real app only: it signs in with a magic link read from MailPit (a new address signs up), creates an API token named "Seed script" in the settings form, writes the notes through the MCP tools (`write_note`, then `edit_note`, so one note shows a history) and revokes the token in the settings form at the end. It prints no secret. The content is in `scripts/demo-notes.ts`: a `Restaurante` folder (index, location comparison with a Mermaid flowchart, decisions, next steps, a budget table, a menu and a skill) and a `Pessoal` folder.

Options: `--base <url>` (default `ORIGIN`, else `http://localhost:5190`; over the self-signed HTTPS of a review, run it with `NODE_EXTRA_CA_CERTS` set to the certificate), `--email <address>` (default `demo@example.test`) and `--force`. Without `--force` it writes nothing when any of the notes already exists; with it, the notes are replaced and gain versions. Use it only against a development app with MailPit, as the account's sign-in email goes there.

## Measuring the render worker

`node scripts/worker-job-cost.ts`, run alone on the machine, compares a targets job and a parse job in the main thread, through the pool and in a probe worker with any heap limits (`--profile` adds CPU profiles). It is not part of the test suite ([decision 0144](../decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md)).

`node scripts/inline-linearity.ts`, run alone on the machine, checks the inline constructs of `linear-inline.ts` in full: every construct's time at two sizes, and the trees of all the generated inputs against micromark's. The tests run a small part of it ([decision 0145](../decisions/0145-a-slow-note-holds-up-only-its-reader.md)).

## Quality gates

Before every push, locally, all at zero: `pnpm lint`, `pnpm check`, the wiki lint and the tests of the areas that changed: `pnpm test:unit --run --project server` for the server code, and the `client` project or `pnpm test:storybook` only for the components that changed ([testing](testing.md)). The full suite, `pnpm test:e2e` included, runs in CI (`.github/workflows/ci.yml`) on a pull request from a branch: lint, Vitest, Storybook and the clean-install test run in jobs side by side with the end-to-end suite in four shards, each shard with PostgreSQL and MailPit as services ([testing](testing.md#ci)). Fast-forward `main` to the branch, push the release tag and deploy only after that CI is green ([decision 0134](../decisions/0134-the-full-suite-runs-in-ci-before-main.md)). The push to `main` and the release tag skip the tests for a commit that already has a current green run of the same `ci.yml` and only build and publish the image ([decision 0136](../decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md), [decision 0140](../decisions/0140-ci-trusts-only-a-current-green-run-of-the-same-workflow.md)).

## Working with the wiki

Read `AGENTS.md` at the repository root for the schema and the maintenance rules, and [decision 0010](../decisions/0010-llm-wiki-in-the-repo.md) for the reasoning. Run `pnpm wiki:lint` while editing wiki pages.

## Related

- [Testing](testing.md)
- [Architecture overview](../architecture/overview.md)
