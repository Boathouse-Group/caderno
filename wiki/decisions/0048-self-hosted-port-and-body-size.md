---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0048 The compose app port is published on loopback, and the body limit fits the import

## Context

`compose.yaml` published the app's port on every interface, so with the https profile anyone could reach the app around Caddy, over plain http. `BODY_SIZE_LIMIT` was adapter-node's default of 512K, far below the 50 MB zip import the page promised.

## Decision

- **The app's port is published on 127.0.0.1** by default (`APP_BIND`); `http://localhost:3000` keeps working on the machine, and with the https profile every outside request goes through Caddy. `APP_BIND=0.0.0.0` publishes it everywhere, for a proxy on another machine.
- **Compose trusts Docker's private ranges as proxies** (`TRUSTED_PROXIES` default `172.16.0.0/12,192.168.0.0/16`): only Caddy and the host can reach the port. With `APP_BIND=0.0.0.0` the admin sets their proxy's address instead.
- **`BODY_SIZE_LIMIT` is `52M`** in the image, the compose file, the Helm chart (`bodySizeLimit`) and CI: 50 MB of zip and its form. It is declared in `src/env.ts`, and the import page states the smaller of the import's limit and this one (`importMaxBytes`).

## Consequences

- An ingress controller in front of the chart needs its own body limit raised (ingress-nginx: `proxy-body-size`), see [Kubernetes](../operations/kubernetes.md).

## Alternatives considered

- **Leaving the port open and documenting it.** One-command installs follow the defaults.
