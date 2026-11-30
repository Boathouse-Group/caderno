---
date: 2026-11-30
origin: product (owner decisions on issue #38, 2026-11-30)
status: accepted
---

# 0113 Release tags, and backups of the Compose install

## Context

`compose.yaml` built the image on the machine that installs the app, a build of several minutes that needs the whole repository. CI already published `ghcr.io/boathouse-group/caderno` from `main` with the tags `main` and `sha-<commit>`, and the hosted service deploys by `sha-<commit>` ([hosted service](../operations/hosted-service.md)). The repository and the package are now public, so an install can pull the image ([#38](https://github.com/Boathouse-Group/caderno/issues/38)). The self-hosting page also had no backup guidance for the install's two volumes.

## Decision

- **Release tags.** Pushing a git tag `vX.Y.Z` runs the whole CI (`checks`, `storybook`, `selfhost`) on the tagged commit and then publishes the image with the tag `X.Y.Z` alone. The workflow triggers on tags that match `v[0-9]+.[0-9]+.[0-9]+`, and `docker/metadata-action` adds a `type=semver,pattern={{version}}` tag. `main` and `sha-<commit>` stay as they were and are published only from `main` (`enable={{is_default_branch}}`), so a tag build never moves `main` back to an older commit or rebuilds a `sha-` tag the hosted service may run. `latest` is turned off (`flavor: latest=false`).
- **No `X.Y` tag.** A moving `X.Y` tag would let `docker compose pull` change the code an install runs without any change on the machine, and two installs with the same setting could run different releases. The app migrates its database when it starts and the migrations stay applied, so each upgrade is a step the admin takes on purpose, after a backup. Each release is therefore one tag that never moves.
- **The Compose install pins a release.** `compose.yaml` runs `ghcr.io/boathouse-group/caderno:${CADERNO_VERSION:-X.Y.Z}`, with the newest release as the default; `.env.example` shows the same value, and the Helm chart's default image is the same repository with its `appVersion` as the tag. `scripts/release-version.spec.ts` keeps the three equal. Upgrading is: set `CADERNO_VERSION` in `.env` to the new release (or `git pull`), then `docker compose pull` and `docker compose up -d`.
- **A release** is a commit on `main` that sets the new number in those three places, then the tag `vX.Y.Z` on that commit. The first number is not chosen yet; until it is, the three hold the placeholder `0.0.0`.
- **Building from source** stays possible through the override `compose.build.yaml`, which removes the image name (`!reset`) and adds `build: .`. The built image takes the Compose project's name, as before, so it never replaces a published one, and `docker compose down --rmi local` removes it.
- **The clean-install test builds the working tree.** `pnpm test:selfhost` runs `docker compose up -d --build` with `COMPOSE_FILE=compose.yaml:compose.build.yaml`, so it tests the code of its copy and never pulls the published image.
- **Backups take both volumes together:** a `pg_dump` of the database in PostgreSQL's custom format, through `docker compose exec`, and a `tar` of `/data`, the settings file with the generated auth secret, through the running app container. They restore into an empty install with `pg_restore` before the app's first start and `tar` through a one-off app container (`docker compose run --rm --no-deps`), so the files keep the image's `node` user. The commands are on the [self-hosting](../features/self-hosting.md#backups) page and the clean-install test runs them as written; the [Kubernetes](../operations/kubernetes.md) page has the same two parts through `kubectl exec`.

## Consequences

- A new install downloads the image instead of building it, and needs only `compose.yaml` and Docker.
- Until the first release replaces `0.0.0` and its tag is published, the default Compose install and the chart's default image name a tag that does not exist. Between the push of a release commit to `main` and the end of the tag's CI run, the same is true of `main`'s `compose.yaml`.
- An install that built its image moves to the published one on its next `git pull` and `docker compose up -d`, with its volumes.
- The `publish-image` job refuses a release tag whose version (the tag without its `v`) differs from `appVersion` in `deploy/helm/notebook/Chart.yaml`, or whose commit is not an ancestor of `origin/main`. It checks out the full history for tags only and runs before the login and the build, so a tag on a branch commit or on a commit that does not name its version publishes nothing. The chart's `appVersion` stands for the three places that `scripts/release-version.spec.ts` keeps equal. The chart's `version` is bumped when its defaults change.
- The release image and the `sha-<commit>` image of the same commit are two builds of the same source. Both carry the commit as `APP_VERSION` and as the Sentry release.
- A backup is two files and `.env`. A database restored without its settings file loses every session and MCP connection, as the self-hosting page says of a new auth secret.

## Alternatives considered

- **`latest` or a moving `X.Y` tag.** Simpler upgrades, but the code an install runs would change on a pull without a decision, and migrations cannot be undone by going back. Rejected by the owner for `latest`; `X.Y` rejected for the same reason.
- **Retagging the `sha-<commit>` image on a release tag** instead of building it again. The release would be the exact image `main` tested, but it needs a step of its own in the workflow and the commit to have been published from `main` first. Rejected to keep the change to the existing metadata step and a tag trigger.
- **Copying the database volume** instead of `pg_dump`. A copy of a running PostgreSQL's files is not consistent, and it ties the backup to one PostgreSQL major. Rejected.
- **`docker compose cp`** for `/data`. Files it copies into a container are owned by root, or with `--archive` by the owners they had on the host, which depend on that machine; the app runs as `node` and must write its settings file. Rejected for `tar` through the app container.
