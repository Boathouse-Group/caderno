---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0001 License AGPL-3.0 and fully open source

## Context

The product handles personal notes and sits between people and their assistants. People who host it, and people who read the code, need to trust it. The company behind it, Boathouse Group, also operates a hosted service.

## Decision

The whole code base is released under the GNU Affero General Public License v3.0 and is fully open source. There is no closed edition. The full license text is in `LICENSE`.

## Consequences

- Anyone can self-host the complete product ([self-hosting](../features/self-hosting.md)).
- Anyone who runs a modified version as a network service must offer its source to the users of that service.
- Third-party code must be compatible with AGPL-3.0. Code from projects under incompatible licenses is not copied in ([decision 0002](0002-own-storage-no-obsidian.md)).
- Limits on the hosted service are configuration, and a self-hosted instance has none ([plans and limits](../features/plans-and-limits.md)).

## Alternatives considered

- **A permissive license (MIT, Apache-2.0).** Allows a competitor to run a closed hosted fork. Rejected.
- **An open-core model with closed features.** Conflicts with self-hosting as a first-class path. Rejected.
