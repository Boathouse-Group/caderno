---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0018 Runtime-validated environment through SvelteKit 3 `src/env.ts`

## Context

Self-hosting needs one build, and therefore one image, that runs in every environment with different settings ([self-hosting](../features/self-hosting.md)). Bad configuration should stop the app at startup with a clear message and not surface later as a strange failure.

## Decision

Declare the environment in `src/env.ts` with SvelteKit 3's `defineEnvVars` and validate it against a schema at startup. Values are read at runtime and not baked in at build time.

## Consequences

- One image serves development, test, hosted and self-hosted deployments.
- A missing or malformed variable stops the app immediately and names the variable.
- All configuration, including the brand ([decision 0011](0011-brand-from-configuration.md)) and the hosted limits ([plans and limits](../features/plans-and-limits.md)), is declared in one place.
- Required variables are listed for developers in [development](../operations/development.md).

## Alternatives considered

- **Build-time environment imports.** Bake values into the build and force one image per environment. Rejected.
- **Unvalidated `process.env` reads.** Fail late and in unclear ways. Rejected.
