---
date: 2026-11-30
origin: engineering (2026-11-30)
status: accepted
---

# 0134 The full suite runs in CI before main

## Context

The quality gates asked for the full suite on the development machine before every push: `pnpm lint`, `pnpm check`, `pnpm test:unit --run`, `pnpm test:storybook` and `pnpm test:e2e`. The shared development machine has little memory. Browser tests cannot run while the dev server runs ([testing](../operations/testing.md)), so each full run stopped the review on the dev server, and the end-to-end suite took a long time with one worker. CI already runs the full suite on every pull request, with a production build, on a machine of its own. A push to `main` publishes the image, so `main` must only receive work that passed the full suite.

## Decision

- **Local gates, before every push, all at zero:** `pnpm lint`, `pnpm check`, the wiki lint and the tests of the areas that changed. These are the server tests of the changed code, and the `client` project or `pnpm test:storybook` only for the components that changed. No full end-to-end run on the development machine.
- **The full suite runs in CI on a branch.** The work goes to a branch and a pull request. CI runs on pull requests, on `main` and on release tags only, so a branch needs its pull request for CI to run.
- **`main` only after a green CI.** When the branch's CI is green, `main` is fast-forwarded to the branch head and pushed, then the release tag. The deploy comes after the image of that push is published.

## Consequences

- The dev server can stay up during a review, and the local gates take minutes.
- A failure in a part nobody changed shows first in CI, on the branch, before `main`.
- [AGENTS.md](../../AGENTS.md), [development](../operations/development.md), [testing](../operations/testing.md) and the README state the rule.

## Alternatives considered

- **The full suite locally before every push**, as before. It blocked the dev server for every run and repeated what CI does.
- **Push to `main` and rely on its CI.** A push to `main` publishes the image, so a failure would reach the published image before anyone saw it.
