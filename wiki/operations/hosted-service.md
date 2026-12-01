# Hosted service

Boathouse Group runs the hosted service at https://caderno.io from the published image, on its own Kubernetes cluster behind a Cloudflare tunnel. The deployment manifests, the plans file and the pricing file live in a private repository; this page says what that deployment sets and why, without the values. For running the image on any other cluster, see [Kubernetes](kubernetes.md).

## Image

- `ghcr.io/boathouse-group/caderno:sha-<commit>`, a commit of `main` whose checks passed, never the moving `main` tag ([Kubernetes](kubernetes.md), [decision 0075](../decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)). The package is public: pulling it needs no pull secret. The release tags `X.Y.Z` are for self-hosted installs ([decision 0113](../decisions/0113-release-tags-and-backups-of-the-compose-install.md)).
- An upgrade is a new tag and a restart: the app applies the migrations in `drizzle/` when it starts. The image's command is `node scripts/start.ts`.
- **A start whose migration cannot get a lock fails, and Kubernetes retries it.** The migrations run on a connection of their own with a 5 s `lock_timeout` ([decision 0111](../decisions/0111-migrations-run-with-a-lock-timeout.md)). When something holds a lock on the table a migration changes for longer than that (a long transaction of the old pod, the nightly dump, a `psql` session left inside a transaction), the pending migrations roll back and none is applied. The pod's log shows `Database migrations gave up: one waited longer than its lock timeout for a lock another session holds. None was applied, and the server does not start; the next start tries again.`, with `canceling statement due to lock timeout` (`55P03`) as its last cause, and Sentry gets it as an issue. The process ends with code 1 before it opens its port, `scripts/start.ts` ends with the same code, and Kubernetes restarts the container with a growing back-off (`CrashLoopBackOff` between attempts). The new pod never becomes ready, so the old one keeps serving, and each attempt holds up the queries on that one table for at most 5 s. The first attempt that gets its locks applies the migrations and the rollout goes on. If the attempts keep failing, look for the holder from the database's pod (`select pid, state, xact_start, left(query, 60) from pg_stat_activity where xact_start < now() - interval '1 second'`; migration 0023 waits at most 1 s for each lock, the other migrations at most 5 s), and wait for it or end it (`select pg_terminate_backend(<pid>)`). A rollout started during the nightly dump waits for the dump to end.
- **A rollback to an image older than migration `0016` needs a manual check.** The migration stays applied, but the older image does not read its tables: suspended accounts (`user_suspension`) can use the service again, and the admins and the sign-ups saved in the Admin tab (`admin`, the saved sign-up settings) are ignored. Before such a rollback, list the suspensions (`select user_id, suspended_at from user_suspension`); after it, check them again, and roll forward as soon as the cause is fixed.
- **Migration `0024` blocks writes to notes while it builds an index.** It creates the partial index `note_meta_pending_idx` without `CONCURRENTLY`, inside the migration's transaction. The index starts empty, but the build reads the whole `note` table, and writes to notes wait until it ends. On a large instance (self-hosted or hosted), run that upgrade at a quiet time ([decision 0138](../decisions/0138-notes-are-parsed-in-a-worker-too.md)).

## Configuration

- `ORIGIN=https://caderno.io`. It is the OAuth issuer and the MCP resource, so changing it breaks every connection.
- `BETTER_AUTH_SECRET` comes from the secret store. It signs the sessions and encrypts the keys of Better Auth's JWT plugin, so it must survive every restart; with it in the environment, `scripts/start.ts` never generates one.
- `PLANS_CONFIG` and `PRICING_CONFIG` name the plans file and the pricing file, mounted read-only ([plans and limits](../features/plans-and-limits.md)). No plan has `checkout`, and the `teams` section holds the team keys (`memberPlan`, `minSeats`, `maxSeats`, `trial`) without `checkout`, so nothing in the app simulates a payment or starts a team ([decision 0077](../decisions/0077-team-checkout-by-configuration.md), [decision 0079](../decisions/0079-team-numbers-in-configuration.md), [decision 0080](../decisions/0080-no-team-trial-without-the-team-checkout.md)). The pricing file gives the amounts the pricing page shows, and, under `comparison`, the other products' prices and free-plan numbers the comparison page shows with the date they were read ([decision 0127](../decisions/0127-the-comparison-with-the-app-tested-in-chatgpt.md)). With the team checkout off, the app warns once at start if teams in trial or ended exist, since they cannot buy or change seats.
- With `PLANS_CONFIG` set the app is the hosted service: the setup wizard never runs (`setupRequired()` in `src/lib/server/instance/setup.ts`). `ADMIN_EMAIL` names the owner's account, which is always an admin and sees the Admin tab (`/settings/admin`, [admin tab](../features/admin.md), [decision 0088](../decisions/0088-admins-in-a-table-and-the-configured-admin.md)); other admins are added there.
- `SIGNUPS=invite-only` and `SIGNUP_ALLOW` with the people who may sign up. They are the first value only: once an admin saves the sign-ups in the Admin tab, the database wins and these change nothing ([decision 0091](../decisions/0091-sign-ups-held-in-the-database.md)). Unset, sign-ups are open where plans exist. With invite-only the sign-in page says that the service opens soon ([decision 0078](../decisions/0078-the-hosted-service-says-it-opens-soon.md)).
- `NO_LIMITS` stays unset (off). `on` lifts every plan limit for everyone, shown read-only in the Admin tab; admins never have limits anyway ([decision 0092](../decisions/0092-admins-without-limits-no-limits-and-plans-by-hand.md)).
- `APP_VERSION` comes from the image (the commit it was built from) and shows in the Admin tab's Status.
- `DEV_TOOLS=off`. A build already has them off when unset; the explicit value documents it, and the app warns at start if they are on.
- `REVIEW_ACCOUNT_EMAIL` and `REVIEW_ACCOUNT_PASSWORD` unset: no account signs in with a password ([sign-in](../features/sign-in.md)).
- `CONTACT_EMAIL` receives the business contact form, where the pricing page's team card leads while the team checkout is off; without it the form is hidden.
- `SUPPORT_EMAIL` is the support address the connector documentation names and the Reply-To of every email to people; without it the page has no support section and replies go to `MAIL_FROM`.
- `EMAIL_SCHEDULER` stays unset (on) in at least one instance (see the tick below).
- `BODY_SIZE_LIMIT` keeps the image's value, enough for the zip import ([decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).
- `PUBLIC_SENTRY_DSN` is the DSN of the Sentry project, in Sentry's EU region (see "Error reports" below).
- `PUBLIC_POSTHOG_KEY` is the project key of the PostHog project and `PUBLIC_POSTHOG_HOST` is `https://eu.i.posthog.com`, PostHog's EU cloud (see "Product analytics" below). A project key is public, so both sit in the ConfigMap, never in this repository.

### Client addresses

- The tunnel's connector runs as pods in the cluster and is the only proxy in front of the app. `TRUSTED_PROXIES` is the address range those pods get their addresses from, and a network policy lets only the connector's pods reach the app, so no other pod with an address in that range can send a forged X-Forwarded-For.
- Cloudflare's edge appends the visitor's address to X-Forwarded-For, after whatever the visitor sent, and the connector passes the header on. `resolveClientIp` (`src/lib/server/rate-limit/client-ip.ts`) believes the header only when the connection comes from a trusted proxy and reads it from the right, skipping trusted addresses, so the first untrusted address from the right is the visitor. The app does not read `CF-Connecting-IP`. Request limits and session records use that address ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).

### Memory and storage

- The container has a memory limit, and `NODE_OPTIONS=--max-old-space-size=<MiB>` keeps V8's heap below it, so the server collects garbage before the kernel stops it. `scripts/start.ts` passes its environment to the server it starts, so the option reaches both processes. The option sets the heap of each process's main thread only. The server's 2 render workers keep their own limits of 384 MB of old generation and 32 MB of young generation each, whatever the option says, so the memory limit must leave room for the main heap and for both workers. In the hosted pod that is the main heap of 448 MB (plus its young generation), 2 x 432 MB for the workers and about 50 MB for the start script: about 1.41 GB against the limit of 1536 MiB. That leaves little room for off-heap buffers ([decision 0144](../decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md)).
- No settings volume. The settings file is written only when the start script generates an auth secret or someone saves the wizard or the instance settings, and none of these happens here; a missing file reads as no saved settings.

## Payments through Stripe

Not set on the hosted service yet: live payments and open sign-ups are the second half of [#14](https://github.com/Boathouse-Group/caderno/issues/14), and the app refuses live keys today ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)). What the deployment and the Stripe account need once a later decision allows it:

- `STRIPE_SECRET_KEY` (a restricted key is enough) and `STRIPE_WEBHOOK_SECRET` from the secret store, both or neither. Each plan sold has `stripeProduct` in the pricing file, next to its amounts, and `checkout` on in the plans file.
- **Webhook endpoint** `https://caderno.io/stripe/webhook`, on API version `2026-11-18.endive`, with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed` and `invoice.payment_action_required`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.

Dashboard settings the owner sets, which the app cannot check. The sandbox has them since 2026-11-30, and live mode needs the same ones before it takes a payment:

- **Card payment retries** (Billing, revenue recovery): on days 3, 8 and 13, the last one before day 14. The app keeps the plan for 14 days and cancels the subscription itself on day 14.
- **If all retries fail:** leave the subscription past due (neither cancel it nor mark it unpaid), so the app's day 14 decides. If Stripe cancels earlier, the webhook ends the plan at that moment.
- **A payment that needs the customer's confirmation for 15 days:** leave the subscription past due. The app's day 14 comes first.
- **Disputes:** leave the subscription past due.
- **Customer emails off:** all the emails about subscriptions (failed payments, payments that need the customer's confirmation, upcoming renewals, expiring cards, finalized invoices and credit notes), receipts of successful payments, and refunds. Flow D sends every billing email ([emails](../features/emails.md)).
- **Tax:** Stripe Tax off; the app sends automatic tax off. The legal invoices are issued outside Stripe.
- **Payment methods:** nothing to set. The app allows only cards on Checkout and on each subscription's invoices, whatever the dashboard enables; Stripe still shows Apple Pay and Link, which pay by card.
- **Branding:** the business name and icon that Checkout and the invoice page show.

## Error reports

Server and browser errors, the server's error and fatal log lines (as issues too, so background failures such as the MCP tools and the email scheduler also trigger the new-issue email), and the server's warnings and errors as logs, go to a Sentry project in Sentry's EU region, which the privacy policy names ([decision 0087](../decisions/0087-error-reports-and-server-logs-in-sentry.md)). The browser sends its reports to `/erros` on the app, which forwards them only to that DSN, in envelopes of at most 256 KB, and gives Sentry 10 seconds to answer.

- **Release.** Each event carries the commit of the image it ran in: the image build in CI passes the commit of the `sha-` tag as `SENTRY_RELEASE`.
- **Source maps.** The repository's Actions secret `SENTRY_AUTH_TOKEN` (an org token with the `org:ci` scope) is mounted as a BuildKit secret in the image build only, which uploads the client's source maps for the release (the commit) by URL prefix, `~/_app/`, and deletes every map before the image layer is written. Debug IDs are not used: the files go up as they are served (the CLI's `--no-rewrite`; with rewriting it adds a snippet as a new first line, which shifts every position of the map by one line and puts Sentry code in the chunk), and the served chunks hold no Sentry code. Only the client emits source maps. After the build, `scripts/check-build.ts` fails the image build if a `.map` is left anywhere in `build/` or a client chunk holds the debug-ID snippet. A build without the token uploads nothing and sends nothing to Sentry. The first CI image build is the check that an event resolves to source lines. The DSN is read at start, never at build time: the one public image holds no key of ours. On a push to `main` or a release tag the image build runs beside the tests, so a commit whose tests then fail can have maps in Sentry and no image ([decision 0136](../decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md)).
- **Alert.** One issue alert rule in the project emails the owner for each new issue.
- **What Sentry receives.** Technical error reports and log lines with route ids instead of paths, and no note content, title, path, IP address or email address, and no parameter list of a failed database query. Events reach Sentry from the app's own address, the browser's through `/erros` too, so Sentry never sees a visitor's address.
- **Not built.** No tracing and no Session Replay.
- **On SIGTERM** the email scheduler stops at once (a tick in progress is awaited for up to 3 seconds, then given up on), the server drains its open requests for up to `SHUTDOWN_TIMEOUT`, then the database pool closes (up to 2 seconds) and Sentry and PostHog send what they hold, side by side (up to 2 seconds), and the process ends by itself. A timer set when the server has drained ends the process 4.5 seconds later, with code 1 if a step had not finished, so a stuck step cannot hold it. With the 45 s grace period and the 10 s `preStop` sleep, a full 30 s drain leaves about 5 s for the last steps.
- **An unhandled promise rejection** is reported and ends the process with code 1, as Node does by default.

## Product analytics

Page views, clicks and session replays go to a PostHog project in PostHog's EU cloud, which the privacy policy names ([decision 0097](../decisions/0097-product-analytics-and-session-replay-in-posthog.md)). The browser sends them to `/eventos` on the app, which forwards them to PostHog, so PostHog never sees a visitor's address and the Content-Security-Policy stays at `connect-src 'self'`.

- **What PostHog receives.** Route ids instead of paths, no query strings and no page titles; recordings with every text and input masked and only layout and styling attributes; clicks by element and position, without text or attributes; no console logs, network requests, exceptions or heatmaps, whatever the project's settings say. A signed-in browser is known by an HMAC of the account id.
- **Nothing in the browser.** No cookie and no storage: the SDK keeps its state in page memory, so each full page load starts a new anonymous session.
- **Refused sign-ups.** While sign-ups are closed, the server counts each refused attempt as `signup_refused_closed`, with the way in (email or provider), the page and the language, a new random id and no person profile.
- **Retention.** The privacy policy says events are kept 1 year and session recordings 30 days: set both in the PostHog project's data retention settings, and check them again if the project is replaced.
- **Limits on the proxy.** Bodies of at most 1 MiB (413 above) that arrive within 10 seconds (408 after), at most 20 requests forwarded at once per replica (503 with `retry-after` above) ([decision 0100](../decisions/0100-limits-on-the-analytics-proxy-and-a-rebuilt-elements-chain.md)).
- **Project settings.** Session replay has to be on in the PostHog project's settings: a recording starts only when the project and the app both allow it. The masking and every other switch come from the app's options, which win over the project's.

## Database

PostgreSQL 16 on an encrypted volume. The encryption key is also kept outside the cluster, so the volume stays readable if the cluster is lost. `DATABASE_URL` comes from a secret.

## Email

The SMTP variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) come from a secret, for the email provider the privacy policy names. `SMTP_HOST` is never left unset: without it the app writes every email, sign-in links included, to its log ([emails](../features/emails.md)).

The provider's login is always sent encrypted: with `SMTP_USER` set, `SMTP_SECURE=false` (port 587) makes the app require STARTTLS, so a send fails rather than sending the login in clear text if the provider's STARTTLS offer is missing or stripped, and `SMTP_SECURE=true` (port 465) is TLS from the start ([decision 0084](../decisions/0084-smtp-credentials-only-over-tls.md)). A failing send after a provider change is the first thing to check against this.

## The periodic tick

The email scheduler runs one tick a minute under a PostgreSQL advisory lock, so any number of instances may run it ([architecture overview](../architecture/overview.md)). The timed emails include the welcome email of each new account, which the sign-up leaves to the tick ([decision 0128](../decisions/0128-the-welcome-email-goes-from-the-email-tick.md)). Besides the timed emails, the end of trials and the billing clock, its `retention` step deletes expired sessions, sign-in links and request counters ([decision 0076](../decisions/0076-expired-personal-data-deleted-by-the-tick.md)), email send failures older than 30 days ([decision 0094](../decisions/0094-the-status-section-and-email-send-failures.md)), and a connection's daily counts and access changes older than 30 days ([decision 0096](../decisions/0096-connection-activity-kept-30-days.md)). After a tick, the instance that ran it parses again the notes whose metadata is pending, because their parse took too long at the write (the `note metadata` step, outside the tick's transaction and lock, [decision 0138](../decisions/0138-notes-are-parsed-in-a-worker-too.md)). The privacy policy's periods for a session's IP address and browser and for request counts rely on the tick, and so do the welcome email and pending metadata, so at least one instance must run without `EMAIL_SCHEDULER=off`. With the scheduler off everywhere, a pending note stays pending until a later write parses it in time.

## Backups

Two layers, both on encrypted volumes on the company's own servers in Portugal, as the privacy policy says:

- **A nightly logical dump.** A job runs `pg_dump -Fc` shortly before the volume backups, writes to a temporary name, reads the whole archive back with `pg_restore` and only then gives it its final name, so a half-written dump never counts. It keeps two weeks of dumps and removes old ones only after a successful new one. After each successful dump it inserts a row (time and size) into `operation_run`, which the Admin tab's Status shows as the last daily dump; a failed insert leaves the dump as it is ([decision 0094](../decisions/0094-the-status-section-and-email-send-failures.md)).
- **Dump size from 1.2.2.** The search column of `note` is a plain column from release 1.2.2, so the dump holds its values with the data and the nightly dumps grow by about 2.5 times (a review measured 10.5 MB growing to 26.4 MB in custom format on 40 MB of markdown). A restore copies the values instead of computing them ([decision 0141](../decisions/0141-the-search-column-is-set-by-a-trigger.md)).
- **Nightly volume backups** of the database's volume and of the dump volume, kept for a week. They copy the encrypted blocks, so they are as encrypted as the volumes and need the same key to restore.

**The 30-day promise.** A deleted row leaves the database at once and each copy when the last backup holding it expires. The dumps and the volume backups together take a few weeks at worst, inside the 30 days, and the margin covers failed nights, which keep older copies a day longer. Blocks freed inside an encrypted volume can keep old bytes until they are overwritten, unreadable without the key.

**Restores.** A dump restores with `pg_restore` into an empty database; a volume backup restores to a new encrypted volume with the same key. A restore brings back the accounts deleted since that backup, by any path (the settings, the Admin tab or the script). Every deletion writes a one-way hash of the account's id into `deleted_account`, kept 30 days ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md)), but the restored database holds that table as it was at the backup. So:

1. **Before the restore**, export the hash table from the live database, from the database's pod: `pg_dump --data-only --inserts --on-conflict-do-nothing -t deleted_account <database> > deleted-accounts.sql`. It holds hashes and times only.
2. Restore, and keep the app from serving people until step 4 is done, so a restored account cannot sign in.
3. **After the restore**, load the table back: `psql <database> < deleted-accounts.sql` (rows the backup already had are skipped).
4. Dry run of the re-delete, which changes nothing: `kubectl exec deploy/<app> -- node scripts/delete-account.ts --redelete-from-hashes`. It prints each restored account with what goes and what it refuses. Then the same command with `--delete`, which deletes them all again in one transaction, with the same deletion and refusals, or nothing.
5. Delete `deleted-accounts.sql`.

**Encrypted volumes at boot.** The nodes open encrypted volumes with `cryptsetup`, which needs the kernel's `dm_crypt` module. Today the kernel loads it on demand at the first encrypted attach; each node should load it at boot (`/etc/modules-load.d/dm_crypt.conf` with the line `dm_crypt`) and keep `cryptsetup` installed, so the storage layer's environment check passes and an attach after a reboot does not depend on module autoloading.

## Deleting an account on request

A person deletes their own account in the settings ("Your data", then "Delete my account"), at once, with the same code and the same refusals ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md), [export and import](../features/export-import.md)). The privacy policy names that page and also lets people write to the privacy address from the account's email address, with the promise to delete the account and everything in it within 30 days. For a request by email, an admin deletes the account from the Admin tab (type the account's email, then confirm), which runs the same code as the script and shows the same refusals ([decision 0089](../decisions/0089-the-admin-tab-shows-counts-and-logs-every-action.md)), or an operator runs `scripts/delete-account.ts` inside the running image ([decision 0081](../decisions/0081-account-deletion-by-an-operator-script.md)):

1. Check that the request comes from the account's address: reply to that address and wait for the answer, since a sender line can be forged.
2. Dry run, which changes nothing: `kubectl exec deploy/<app> -- node scripts/delete-account.ts --email <address>`. It prints the account, a count of everything that goes with it (the folders other people accepted and how many people, and a team where the account is the only member), what stays, the cases that need a decision first, and the running Stripe subscriptions that would be cancelled (the dry run never calls Stripe).
3. If it refuses, nothing can be deleted yet: see the refusals below. Otherwise run the same command with `--delete`. It deletes everything in one transaction, or nothing, then cancels those Stripe subscriptions; with any, it needs `STRIPE_SECRET_KEY` (test mode) and without it deletes nothing. A cancellation that fails is named, for the dashboard ([decision 0129](../decisions/0129-payments-through-stripe-billing.md)).
4. Answer the person, within the 30 days.

The same command works in a Compose install (`docker compose exec app node scripts/delete-account.ts …`) and from a checkout (`node --env-file-if-exists=.env scripts/delete-account.ts …`). It needs `DATABASE_URL`, or the `DB_HOST` variables of the Compose install.

**What goes.** The account and every row that references it: notes (the recycle bin included) with their versions, folders, the shares the person made and received, favourites, connections and API tokens with their activity, manual OAuth clients, OAuth tokens and consents, sessions, passkeys, sign-in methods, the email log and preferences, milestones, the plan, the subscription and billing profile (a running Stripe subscription is cancelled in Stripe after the deletion), invitation records, the team membership and the team trial record. Folders other people accepted go for them too, as "Stop sharing" does: their shares, the folder choices of their connections and tokens, their favourites there and what they wrote in those folders; they get no email. A team where the account is the only member goes with it: the team space's own account is deleted in the same transaction, with the team, its space and notes, its invitations, its audit log and its subscription and billing profile (its Stripe subscription is cancelled too) ([decision 0119](../decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md)). Rows that hold the email without referencing the account go too: shares and team invitations addressed to it, remembered declines, pending sign-in links and codes, and request counters whose key holds the email, the account's id or the id of one of its connections, in any case. The address leaves the sign-up allow list the Admin tab saved, with a "Sign-ups saved" row in the admin log in counts (an address only `SIGNUP_ALLOW` names stays), and the setup wizard's address when it is this one. Other people's connections made through the person's manual OAuth clients are revoked, as deleting such a client does ([decision 0056](../decisions/0056-manual-oauth-clients-per-person.md)).

**What stays.** Versions the person wrote in other people's notes (a shared folder or a team space) stay with those notes, without the author. The team audit log keeps its rows, which copy the person's name and email ([decision 0028](../decisions/0028-team-audit-log-and-revocation.md)), and gets a `member_left` row with the detail "account deleted" for each team the person leaves, shown as "Left (account deleted)"; the dry run counts both. The admin log keeps its rows about the account without its id, as "a deleted account", with the action and its counts ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md)). The privacy policy says the first two, the data kept at PostHog, which stays under its pseudonymous identifier until its retention ends, and the email provider's sending logs, kept for 1 month with no previews stored (Brevo's retention rule; "What stays", in the account deletion bullet). The deletion leaves a one-way hash of the account's id in `deleted_account` for 30 days, only to delete the account again after a restore (see "Backups"); the policy says so too, and the tick deletes older rows. The server's logs and the backups are outside the script; the backups lose the account within the 30 days (see "Backups").

**What it refuses**, with a message and exit code 1 (the settings page shows the same cases with what to do first):

- A team space's own account, which goes only with its team.
- An admin of the installation (the `admin` table): remove it from the admins first.
- The only admin of a team that has other members: make one of them an admin first. A team where the account is the only member goes with it.

Folders other people accepted no longer stop a deletion ([decision 0119](../decisions/0119-account-deletion-takes-shared-folders-and-a-team-of-one.md)).

## Open questions

- A link to the Portuguese complaints book (Livro de Reclamações) on the hosted service only: [#19](https://github.com/Boathouse-Group/caderno/issues/19).

## Related

- [Admin tab](../features/admin.md)
- [Kubernetes](kubernetes.md)
- [Plans and limits](../features/plans-and-limits.md)
- [Sign-in](../features/sign-in.md)
- [Teams](../features/teams.md)
- [Folder sharing](../features/folder-sharing.md)
- [Architecture overview](../architecture/overview.md)
