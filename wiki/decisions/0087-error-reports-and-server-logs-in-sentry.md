---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0087 Error reports and server logs in Sentry, off without a DSN

## Context

The hosted service had no way to learn about errors except reading the pod logs. The owner decided to send server and browser errors and the server's logs to Sentry (Functional Software, Inc.), in its EU region, with readable stack traces and one email per new issue. Notes are private, so nothing a person wrote may reach Sentry: no note content, titles or paths, no IP address and no email address. A self-hosted install must stay silent unless its admin configures its own Sentry.

## Decision

1. **Off without a DSN.** `PUBLIC_SENTRY_DSN` (validated by `parseSentryDsn` in `src/env.ts`) turns it on. Unset or empty, `hooks.server.ts` never imports `src/lib/server/sentry.ts`, `hooks.client.ts` never imports `src/lib/sentry/browser.ts` (a separate chunk, so pages load no Sentry code) and exports no `handleError`, `sentryHandle` is not in `handle`, and `/erros` answers 404. The DSN is public by nature, so one public variable serves the server and the browser, which receives it only when it is set.
2. **SDK and setup.** `@sentry/sveltekit` 11 (SvelteKit 3, Vite 8, Svelte 5), set up by hand. The server SDK starts when `hooks.server.ts` loads, before the first request; there is no `instrumentation.server.ts`, since there is no tracing. `sentryHandle` comes first in `handle` and writes the release into each page; `handleErrorWithSentry` wraps our `handleError` on both sides, so unexpected errors and 5xx errors are reported and 4xx are not.
3. **What is collected.** `dataCollection` is off in every category (user, cookies, headers, bodies, query strings, database values, local variables; v11 replaced `sendDefaultPii` with it). Every event, breadcrumb and log then goes through `src/lib/sentry/scrub.ts`: paths become route ids (`/notes/[...path]`, `/convite/[code]`, unknown paths `/[unknown]`) from a list a unit test keeps equal to `src/routes`; query strings and fragments go; emails, IPv4 and IPv6 addresses and anything in double quotes (where our errors name paths and section titles) are replaced in every text; fields such as `to`, `subject`, `text`, `title`, `content`, `email`, `ip` and a `path` that is not a URL path are replaced; events lose `user` and keep only the request's method and URL; local variables are dropped from frames; click and key-press breadcrumbs are dropped (they name what is on the page). The two log lines that carry a secret (the setup code, and the personal-use mode's emails) never leave the server.
4. **Logs.** Pino's lines reach Sentry Logs through `pinoIntegration` at `warn`, `error` and `fatal`: the info lines are routine and many, and some name what a person did. They are the lines after our serializers, so the values of a failed query are already gone.
5. **No tracing, no Session Replay.** Spans carry URL paths, route parameters, headers and query text as attributes, and v11 streams them as they finish: scrubbing every attribute of every span is a large surface for little gain at this size. No `tracesSampleRate`, the browser leaves out `BrowserTracing` and its per-page session, and the build strips the tracing and replay code. Turning tracing on later needs a decision and a span scrubber.
6. **The browser reports through the app.** The browser SDK's `tunnel` is `/erros` on the same origin, so `connect-src 'self'` stays and ad blockers do not drop the reports. `src/lib/server/sentry-tunnel.ts` takes envelopes up to 1 MB, reads the DSN in the envelope header and forwards only an envelope for the configured DSN's host, public key and project, to that project's envelope endpoint, with no cookie, address or browser header of the person, and passes back Sentry's `retry-after` and `x-sentry-rate-limits`. Another DSN is 403, no DSN 400, too large 413. The limit `error_report_ip` (60 a minute per client address) applies. Sentry therefore sees the server's address, never the person's.
7. **Releases and source maps.** The release is the commit: CI passes `SENTRY_RELEASE=${{ github.sha }}`, the commit of the image's `sha-` tag, as a build argument, and the Vite plugin gives it to the server and, through a meta tag `sentryHandle` writes, to the browser. The org token reaches the build only as a BuildKit secret mount (`sentry_auth_token`) in the one `RUN` that builds, so it is in no layer, cache entry or log; with it, the plugin emits hidden source maps, uploads them for the release and deletes them, and the Dockerfile deletes any map left in `build/client`, which the server serves. Without the token (pull requests, forks, self-hosted builds) nothing is uploaded and the build passes. The plugin adds no load instrumentation, no build-time instrumentation and sends no telemetry.
8. **Alerts.** One issue alert rule in the Sentry project, "a new issue is created", emails the owner. The project's default rule only covered high-priority issues and went to issue owners.
9. **Shutting down.** Adapter-node emits `sveltekit:shutdown` after closing the server on SIGTERM or SIGINT; `shutDownOnSignal` (`src/lib/server/shutdown.ts`) then stops the email scheduler, closes the PostgreSQL pool and closes Sentry (sending what is queued), so the process exits by itself instead of waiting for the platform to kill it.
10. **The privacy policy** names Sentry as a processor and what it receives.

## Consequences

- Errors and warnings of the hosted service reach Sentry with the commit they came from; stack traces are readable once CI has uploaded the maps of that commit.
- A new route has to be added to `ROUTE_IDS` in `scrub.ts`; the unit test fails otherwise.
- An error message that quotes a value loses it in Sentry, also when it was harmless. The server's own log keeps the full line.
- The geography Sentry shows for an event is the server's, since it sees only the server's address.
- A self-hosted admin can send their install's errors to their own Sentry by setting `PUBLIC_SENTRY_DSN`; the same scrubbing applies.

## Alternatives considered

- **The SDK's own managed tunnel (`serveTunnelIntegration`).** It checks the DSN but not with our request limits, our body size limit or our choice of what to forward. Rejected for a route of our own.
- **Sending browser events straight to `*.ingest.de.sentry.io`.** Needs a wider `connect-src` and loses reports to ad blockers. Rejected.
- **Tracing at a low sample rate.** Rejected for now (see point 5).
- **Uploading the source maps in a CI step from the build output.** It needs the build output outside the image and a second build or an artifact; the secret mount keeps one build and the token out of the image. Rejected.
- **A private `SENTRY_DSN` passed to the browser by the layout.** The client hooks start before any layout data; a public variable is simpler and a DSN is not a secret.
