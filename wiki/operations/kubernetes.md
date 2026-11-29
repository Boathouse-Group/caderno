# Kubernetes

A small Helm chart in `deploy/helm/notebook` installs the app with its PostgreSQL on a Kubernetes cluster. It follows the same model as the Compose install ([self-hosting](../features/self-hosting.md)): the first start runs the setup wizard, and the wizard's choices live in a settings file on a persistent volume ([decision 0023](../decisions/0023-settings-file-and-restart.md)).

The chart has never been applied to a cluster by the maintainers' tooling. It is checked offline only (see "Checks" below). The hosted service runs the same image from manifests of its own ([hosted service](hosted-service.md)).

## What it creates

- A Deployment with one replica (`strategy: Recreate`), running as the image's `node` user (uid 1000) with `fsGroup` 1000, the settings volume at `/data`, a readiness probe on `/healthz` and a TCP liveness probe (a database outage must not restart the app).
- A PersistentVolumeClaim for `/data`, kept when the release is removed (`helm.sh/resource-policy: keep`): it holds the generated auth secret.
- A Service, and an Ingress when `ingress.enabled` is true.
- A Secret with `DATABASE_URL` and, for the bundled database, the database password. The password is `postgresql.password` when set (any characters; it is percent-encoded in `DATABASE_URL`), else the one already in the release's Secret, else a random one on a fresh install. The chart tells a reachable cluster from an offline render by looking up the release's Namespace: when it cannot ask the cluster (`helm template`, Argo CD, `--dry-run`), a generated password would change at every render while PostgreSQL keeps its first one, so the render fails with a message asking for `postgresql.password`. Set it for any GitOps flow.
- A PostgreSQL 16 StatefulSet with its own volume and a headless Service, unless `postgresql.enabled` is false and `externalDatabase.url` points at another database.

## Install

CI publishes the image to the GitHub Container Registry of this repository, `ghcr.io/boathouse-group/caderno` (`ghcr.io/${{ github.repository }}` in the workflow, [decision 0075](../decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)), after every push to `main` whose checks and clean-install test passed (decided by the PM, 2026-11-26). Tags: `main` (the latest) and `sha-<commit>` (pin this one). The package is private while the repository is private, so the cluster needs a pull secret for `ghcr.io` (a token with `read:packages`) in `imagePullSecrets`. Nothing is deployed by CI.

```sh
helm install notes deploy/helm/notebook \
  --set image.repository=ghcr.io/boathouse-group/caderno --set image.tag=sha-<commit> \
  --set imagePullSecrets[0].name=ghcr-pull \
  --set ingress.enabled=true --set ingress.host=notes.example.com --set ingress.tlsSecretName=notes-tls
kubectl logs deployment/notes-notebook | grep "SETUP REQUIRED"
```

Then open `https://notes.example.com/setup` and enter the setup code ([decision 0024](../decisions/0024-setup-code-and-first-admin.md)). Without an ingress, `kubectl port-forward service/notes-notebook 3000:80` and open `http://localhost:3000/setup`; the wizard proposes the address in the browser, so change it to the real public address before saving.

## Upgrades

A new image tag and a restart: the app applies the migrations when it starts. With `strategy: Recreate` the old pod has stopped before the new one starts, so only a session from outside the app (a `psql` session left inside a transaction, a backup) can hold a lock a migration needs. A migration waits for it at most 5 s; then none is applied, the log shows `Database migrations gave up: one waited more than 5s for a lock another session holds`, the container ends with code 1, and Kubernetes restarts it with a growing back-off (`CrashLoopBackOff`) until an attempt gets its locks ([decision 0111](../decisions/0111-migrations-run-with-a-lock-timeout.md)).

## Client addresses and request size

- `trustedProxies` sets `TRUSTED_PROXIES`: the addresses of the ingress controller's pods, usually the cluster's pod range (`10.42.0.0/16` on k3s). The app then reads the client address from the right of X-Forwarded-For, skipping those proxies. Left empty, every request counts as coming from the ingress, and all people share one set of request limits ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).
- `bodySizeLimit` (default `52M`) sets `BODY_SIZE_LIMIT`, enough for the 50 MB zip import. The ingress controller has its own limit: with ingress-nginx add the annotation `nginx.ingress.kubernetes.io/proxy-body-size: 52m` under `ingress.annotations` ([decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).

## Pinning settings

`settings` in the values sets environment variables (`ORIGIN`, `SMTP_HOST`, `SIGNUPS` and the others of the settings file). Pinned settings show read-only in the wizard and on the instance settings page. Secrets such as `SMTP_PASS` and `OIDC_CLIENT_SECRET`, or a fixed `BETTER_AUTH_SECRET`, go in a Secret of your own named by `existingSecret`; an empty key in it counts as not set (the app generates the auth secret and keeps it in the settings volume). The admin account still comes from the wizard.

## Checks

Offline only, never against a cluster:

```sh
helm lint deploy/helm/notebook
helm template notes deploy/helm/notebook --set image.repository=registry.example.com/notebook \
  --set postgresql.password=any-password
```

Without `postgresql.password`, `helm template` fails on purpose (see above); `helm lint` only reports the missing value as information.

## Open questions

- Backups of the two volumes.

## Related

- [Self-hosting](../features/self-hosting.md)
- [Hosted service](hosted-service.md)
- [Testing](testing.md)
- [Architecture overview](../architecture/overview.md)
