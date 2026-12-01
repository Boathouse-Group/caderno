---
date: 2026-11-30
origin: engineering (issue 69, 2026-11-30)
status: accepted
---

# 0136 CI tests a commit once and builds the image beside the tests

Partly superseded on 2026-12-01 by [decision 0140](0140-ci-trusts-only-a-current-green-run-of-the-same-workflow.md): only a current green run of the same `ci.yml` lets a commit skip the tests, `publish-image` is the only job that logs in to the registry and pushes, and the Docker layers have the cache scope `image` and are written only where a later build reads them. The rest stands as decided here.

## Context

A push to `main` took about 23 minutes from the push to the published image ([#69](https://github.com/Boathouse-Group/caderno/issues/69)). One `checks` job ran lint, svelte-check, Vitest, the build and the whole end-to-end suite one after the other (lint about 3 minutes, Vitest about 4.5, the end-to-end suite about 11 on two workers), and `publish-image` built the image only after it, in about 2.5 to 4 more minutes. A release pushes `main` and the tag `vX.Y.Z` on the same commit, so the same suite ran twice at once. [Decision 0134](0134-the-full-suite-runs-in-ci-before-main.md) puts the full suite on a branch's pull request first and fast-forwards `main` to the tested branch head, so the commit that reaches `main` and the tag has already passed every check.

## Decision

- **A commit is tested once.** On a push to `main` or a release tag, the first job (`gate`) asks the Actions API, with the workflow's own `GITHUB_TOKEN` (`actions: read`), for a finished run of `ci.yml` on the same commit that concluded with success, from this repository, on a `pull_request` or a `push`. When one exists, the test jobs are skipped and the image is built and pushed at once. When none exists, or the lookup fails, the commit gets every check, as before. Pull requests and other branches always run every check. No new secret.
- **A pull request tests its head commit.** Its jobs check out the head of the branch instead of GitHub's merge with the base branch, so a green run tested exactly the commit whose SHA it reports. A head that does not contain the base cannot be fast-forwarded into it, and a merge made on `main` is a new commit that gets every check.
- **The checks run side by side.** `lint` (`pnpm lint` and `pnpm check`), `unit` (Vitest's server and client projects in two shards of test files, `--shard`), `e2e` (the end-to-end suite in four shards, Playwright's `--shard`, each shard building the app), `storybook` and `selfhost` start together after `gate`. Each shard that needs a database has its own PostgreSQL and MailPit services. The tests are the same: Playwright splits the test files by their number of tests (a file in parallel mode by its tests), and a project another one depends on runs whole in each shard that holds a test of the project that needs it: `providers` for `analytics`, and `accessibility-people`, the setup of the signed-in accessibility audit, for `accessibility`. A job named `checks`, the status the rules of `main` require, fails unless `lint`, both `unit` shards and every `e2e` shard passed; `storybook` and `selfhost` keep their own required statuses.
- **The image builds beside the tests.** The `image` job builds it at the same time as the test jobs, with the Docker layers in the GitHub Actions cache (`type=gha`). It pushes only when the run publishes and the commit already passed every check. Otherwise `publish-image` waits for every test job and pushes the same build from the cache (same Dockerfile, context and build arguments, so only the push is left). The tags stay as [decision 0113](0113-release-tags-and-backups-of-the-compose-install.md) set them.
- **The release tag check comes first.** The check that a tag `vX.Y.Z` names the Helm chart's `appVersion` and is on `main` moves from `publish-image` to `gate`, so a wrong tag stops the run before any test or build.
- **Pull requests build no image.** The `image` and `publish-image` jobs run only on a push to `main` or a release tag; `selfhost` builds the same Dockerfile on every pull request.
- **Caches.** The pnpm store (`actions/setup-node`), Chromium by Playwright's version (`actions/cache` on `~/.cache/ms-playwright`) and the Docker layers (`type=gha`, a failed write ignored). The steps every job repeats live in the composite action `.github/actions/setup`. A push to `main` that skips the tests runs a `caches` job, so `main` keeps the pnpm and Chromium caches that pull requests read.
- **Reports.** `unit`, `e2e` and `storybook` upload JSON reports with the time of each test file, kept 7 days, for audits of the suite.

## Consequences

- A push to `main` or a release tag of a commit with a green run takes the time of `gate` and one image build. A commit without one takes the time of the slowest test job plus the push. The measured times are on the [testing](../operations/testing.md#ci) page.
- `main` must receive the exact commit that passed: a fast-forward to the branch head. A merge commit, a squash, a rebase or an amended commit is a new commit and runs every check on `main`.
- When `main` and the tag are pushed together before any green run exists, both run every check, as before.
- The image build of a run that publishes uploads the client's source maps to Sentry for the commit before the tests end. If a test then fails, Sentry holds maps for a release that has no image; nothing else changes.
- A test failure on `main` can no longer be caught by the run on `main` for a commit that passed on its pull request: the pull request run is the check. A pull request whose branch is behind its base is tested without the base's newer commits; it is green but cannot be fast-forwarded until it is brought up to date, which makes a new head and a new run.
- Decision 0113's release tag check now runs in `gate`, and its "the whole CI runs on the tagged commit" holds only for a commit with no green run.

## Alternatives considered

- **Push the image by digest, untagged, before the tests, and add the tags after them.** About a minute faster than pushing from the cache, but an untagged image of untested code would be public in the package, and one would be left for every failed run. Rejected.
- **Pass the image between jobs as a file** (an artifact of the OCI archive). It avoids the second build step, but adds an upload and a download of the whole image and a tool to push an archive. Rejected for the build cache, whose worst case is the build of before.
- **Keep testing a pull request's merge with the base branch** and count its run for the head commit. A pull request into a branch that the head does not contain would test other code than the commit it reports. Rejected for testing the head itself.
- **Build the image on pull requests too.** It would show a broken Dockerfile before `main`, but `selfhost` already builds it there, and the build layer never hits the cache, since the Sentry release is the commit. Rejected.
- **Keep the tests on `main` and only parallelise them.** Simpler, but the same commit would still be tested two or three times for each release.
- **Balance the end-to-end shards by measured time.** Playwright 1.65 splits by test count; its weights are an internal variable (`PWTEST_SHARD_WEIGHTS`), and a list of files per shard would have to be kept by hand. Rejected while the slowest shard stays near the other jobs.
