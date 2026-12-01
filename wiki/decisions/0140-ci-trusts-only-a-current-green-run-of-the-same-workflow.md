---
date: 2026-12-01
origin: engineering (issue 79, 2026-12-01)
status: accepted
---

# 0140 CI trusts only a current green run of the same workflow

## Context

[Decision 0136](0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md) lets a push to `main` or a release tag skip the tests when the commit has a green run of `ci.yml`. Two reviews of that work found gaps ([#79](https://github.com/Boathouse-Group/caderno/issues/79)). `gate` accepted a green run of any age, so a release tag could publish a commit whose later run on `main` failed. It did not check which `ci.yml` the green run used: a pull request's run reads the workflow from the merge of its head with its base, which differs from the head when the head does not contain the base. The `image` job held `packages: write` and logged in to the registry on every run, also when it pushed nothing. The Docker layer cache shared the 10 GB Actions cache with the pnpm store and Chromium with no scope.

The REST and GraphQL APIs of a workflow run give its workflow `path` and `workflow_id` but no commit or blob of the workflow file. GraphQL's `repositoryFileUrl` names the head commit, also for a pull request, so it does not show the merge's file.

The Actions cache, measured on 2026-12-01 with `gh cache list`: 189 entries, 7.99 GB of 10 GB. Docker layers 5.31 GB in 177 entries: 4.05 GB on `main` (12 builds since 2026-11-28, about 340 MB of new layers each, since the build layers change with every commit), 1.12 GB on three release tags, which no other ref can read, and 0.15 GB of a measurement on a pull request. The pnpm store 2.06 GB in 9 entries, one per lockfile (195 to 240 MB, only the newest in use). Chromium 0.61 GB, 307 MB on `main` and on one pull request.

## Decision

- **Every run records its `ci.yml`.** `gate` reads the git blob of `.github/workflows/ci.yml` at the workflow's commit (`GITHUB_WORKFLOW_SHA`: the commit of a push, the merge commit of a pull request) through the contents API, and uploads an artifact named `ci-workflow-<blob>`. A failed record fails nothing; that run is then never trusted.
- **Only a current green run counts.** On a push to `main` or a release tag, `scripts/ci-gate.ts` lists the finished runs of `ci.yml` on the commit, from this repository, on a `push` or a `pull_request`, and leaves out cancelled and skipped runs and the run itself. The tests are skipped only when every one of those runs succeeded and the newest (the highest run id) has the record of the same blob as this run. A failed or timed-out run, a run that is running again (a re-run, `run_attempt` above 1, whose earlier attempt may have failed), more runs than one page of 100 lists, a newest run with another `ci.yml` or without a record, no run, or a failed lookup each give every check, as before. A first attempt still running is left out, because a release pushes `main` and its tag together. The script has a unit test on recorded API responses (`scripts/ci-gate.spec.ts`).
- **Only the job that pushes can push.** `image` builds beside the tests into the layer cache, with no registry login and no `packages` permission, and runs only when the commit has no current green run. `publish-image` is the only job with `packages: write` and the login: for a commit with a current green run it builds and pushes at once after `gate`; otherwise it waits for `image` and every test job and pushes from the cache. It names the results it accepts, since it also runs when those jobs are skipped.
- **The Docker layers have a scope and are written only where they are read.** Their cache scope is `image`. `image` writes them for `publish-image` of the same run, and `publish-image` writes them only on `main`, for the next build of `main`. A release tag of a commit with a current green run writes none, since no other ref can read a tag's cache. Tag runs read `main`'s entries.
- **The cache size stays under GitHub's eviction.** The `type=gha` cache of BuildKit has a scope, a mode and a timeout, but no size limit. GitHub removes an entry not read for 7 days and, over the limit, removes entries by last access, oldest first. The pnpm store and Chromium in use are read by every run that tests and by `caches` on `main`; the Docker layers of an older commit are never read again. So eviction takes stale Docker layers and old pnpm stores first.

## Consequences

- Every run records its blob, the pull request run of this change too. So the first push to `main` after this change skips the tests when it is the head of that pull request, and it is the first real run of `scripts/ci-gate.ts` on a push; its `gate` log is worth a look. If the script fails there, `gate` fails and nothing is published. The first image build with the scope `image` finds no cache. The entries under the old scope `buildkit` expire after 7 days.
- A release tag on a commit whose run on `main` failed runs every check again: a flaky failure gets a new chance, a real one stops the image. A cancelled run says nothing about the code and is left out.
- A pull request whose branch does not contain its base runs with the merged `ci.yml`. When that file differs from the head's, a fast-forward of `main` to the head runs every check.
- A run that skips the tests takes `gate` (now with Node and a checkout, a few seconds more) and `publish-image`, as `image` did before.
- The rules of `main` still accept a pull request that is behind `main`, and the merge button still allows merge, squash and rebase merges. The workflow cannot change that: a status stays green when the base moves on. The settings that would close it are a proposal for the owner on the [testing](../operations/testing.md#proposal-for-the-rules-of-main) page. Without them a merge commit, a squash or a rebase on `main` is a new commit with no green run, so it gets every check and no untested image is published.

## Alternatives considered

- **Record the workflow in the run's name** (`run-name` with `github.workflow_sha`). It would change the title of every run in the Actions list. Rejected.
- **Compare against the green run's commit through the API.** No field of a run gives the merge commit of a pull request run. Rejected.
- **Fail a pull request run whose merged `ci.yml` differs from the head's.** It would block pull requests into a branch that changed the workflow, for a case that only matters when the head reaches `main`. Rejected for the record and the check on `main`.
- **The Docker layers in the registry** (`type=registry`). It keeps them out of the Actions cache, but every build would need `packages: write` and the cache would be a public tag of the package. Rejected.
- **Delete stale Docker entries after each build** (`gh cache delete`, with `actions: write`). A hard bound, but a write permission and our own rule of which entries are stale, while GitHub's eviction already removes them first. Rejected.
- **`mode=min`** for the layer cache. It keeps only the final image's layers, so the dependency install of the build stage would run in every build. Rejected.
