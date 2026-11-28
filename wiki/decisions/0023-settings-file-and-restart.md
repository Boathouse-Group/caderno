---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0023 The setup wizard saves a settings file, loaded as environment at start

## Context

The setup wizard of a [self-hosted](../features/self-hosting.md) install asks for the public address, outgoing email, sign-ups and the brand name, and must keep the answers. Every setting is an environment variable validated at start ([decision 0018](0018-validated-env-sveltekit-3.md)), and several are read once when the process starts: `ORIGIN` is the OAuth issuer and the MCP resource, the SMTP transport is built at import, and `PUBLIC_APP_NAME` is sent to every page. The one-command install must also work without anyone generating `BETTER_AUTH_SECRET` by hand.

## Decision

- The wizard and the admin's instance settings page (`/settings/instance`) write a JSON **settings file** (`SETTINGS_FILE`, `/data/settings.json` in the image, on its own volume), readable only by its owner because it holds secrets.
- The image starts with `node scripts/start.ts`. It reads the file, generates and saves `BETTER_AUTH_SECRET` when neither the environment nor the file has one, and starts the server with the saved values as environment. The app itself keeps reading only validated environment variables.
- **A variable set in the environment wins over the saved value.** The start script tells the app which settings are pinned (`SETTINGS_FROM_ENV`), and the app shows them read-only and never saves them. This lets Compose, Helm or any operator fix a value.
- **Saving a change restarts the app in place.** The server exits with code 75 and the start script starts it again with the new values; the page polls `/healthz` until a new process answers (its `boot` id changes) and continues, at the new public address when it changed. Without the start script (`SETTINGS_RESTART` unset) the page asks for a manual restart.

## Consequences

- Decision 0018 holds: one validated environment, one image for every deployment, no settings in the database.
- A restart takes a few seconds, and it signs nobody out (sessions live in PostgreSQL). It is the same process in Docker, Kubernetes and a bare `node scripts/start.ts`, with no restart counters or back-off.
- The settings file must be persistent. It is a volume in `compose.yaml` and a PersistentVolumeClaim in the Helm chart ([Kubernetes](../operations/kubernetes.md)). Losing it loses the generated auth secret, which signs out everyone and invalidates OAuth state.
- One process per settings file: the chart runs one replica.

## Alternatives considered

- **Settings in the database, read at runtime.** No restart, and several replicas would see one value. Rejected for now: `ORIGIN`, the SMTP transport and the brand are read at start across the code base, so every reader would change, and the validation of decision 0018 would be split between environment and database.
- **The wizard only prints the lines for a `.env` file.** No new mechanism, but the person must edit files and restart by hand, which defeats a setup wizard. Rejected.
- **Exiting and relying on the container's restart policy.** Works under Docker, but a bare process stays down and Kubernetes counts the exits as crashes with growing back-off. Rejected in favour of the start script.
