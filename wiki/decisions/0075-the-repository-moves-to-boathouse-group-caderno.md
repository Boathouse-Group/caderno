---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0075 The repository moves to Boathouse-Group/caderno

Partly superseded on 2026-12-12 by [decision 0155](0155-the-development-names-are-caderno.md): the development role and databases no longer keep their old names.

## Context

[Decision 0054](0054-product-name-caderno.md) named the product Caderno and kept the repository's name, `second-brain-mcp`, under the owner's personal account. The repository is about to be published as open source by the company behind the product, and the [owner review](../operations/owner-review.md) left the move to a Boathouse Group organisation to the owner.

## Decision

The repository lives at `https://github.com/Boathouse-Group/caderno`, transferred from the owner's account. It stays private until the owner makes it public. Everything that names the repository follows it:

- The default of `PUBLIC_SOURCE_URL` (the source link of the site footer and the self-hosted page), `.env.example` and the Helm chart's `home` and `sources`.
- The image CI publishes, `ghcr.io/${{ github.repository }}`, which is now `ghcr.io/boathouse-group/caderno` ([Kubernetes](../operations/kubernetes.md)).
- The `name` in `package.json`, now `caderno`. The package is private and never published, so nothing else reads it.

This replaces the sentence of decision 0054 that kept the repository's name. Infrastructure identifiers (the development database role and names, the local checkout's folder) are not part of it and stay as they are. The raw sources keep the old name, since they are never edited.

## Consequences

- An instance that sets `PUBLIC_SOURCE_URL` keeps its own link; one that leaves it unset links to the new repository.
- A cluster that pulled the image from the old location pulls `ghcr.io/boathouse-group/caderno` from now on, with a pull secret while the package is private.
- GitHub redirects the old address to the new one, but links in the code and the wiki name the new one.

## Alternatives considered

- **Keep `second-brain-mcp` under the owner's account.** The project would be published by a person instead of the company that runs the hosted service. Rejected by the owner.
- **Keep the old repository name inside the organisation.** It no longer matches the product. Rejected.
