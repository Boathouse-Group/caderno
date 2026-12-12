---
date: 2026-11-26
origin: product (owner decision 2026-11-26)
status: accepted
---

# 0054 Product name Caderno

Partly superseded on 2026-11-28 by [decision 0075](0075-the-repository-moves-to-boathouse-group-caderno.md): the repository no longer keeps its name, it moved to `Boathouse-Group/caderno`. The name, the domain and the brand from configuration stand as decided here.

Partly superseded on 2026-12-12 by [decision 0155](0155-the-development-names-are-caderno.md): the development role, the databases and the test emails take the name Caderno too.

## Context

The product went by the working name Cais, and [decision 0011](0011-brand-from-configuration.md) kept the name out of the code because it was provisional. The owner has now chosen the final name and registered the domain caderno.io. "Caderno" is the Portuguese word for a notebook, which is what the app is.

## Decision

The product is called Caderno. The default of `PUBLIC_APP_NAME`, the setup wizard and settings form default, `.env.example`, the CI environment, the test environment and the documentation all say Caderno. The wiki and the README may use the name in prose. Code still takes every user-visible brand string from configuration, as decision 0011 requires, so a self-hosted instance can set its own name. This decision replaces the part of decision 0011 that called the name provisional and asked for prose without it. The repository keeps its name, `second-brain-mcp`. Infrastructure identifiers such as the development database role and names (`cais`, `cais_dev`, `cais_test`) and the development server's Service name are not brand text and stay as they are.

## Consequences

- A fresh install, the examples and the test fixtures show Caderno. An instance whose settings file already holds a name keeps that name.
- The domain caderno.io, the public deploy and the directory listings use the name; pointing the domain at the deploy is still to do.
- Wiki prose may say "Caderno", "the app" or "the notebook".
- Decision 0011 stays in force for configuration, and the Cais name no longer appears outside history (the log, the raw sources and the infrastructure identifiers above).

## Alternatives considered

- **Keep Cais.** It was a placeholder with no domain behind it. Rejected.
- **Hard-code Caderno in code and messages.** Brings back the rename cost and removes the self-hosters' own name. Rejected.
