# Kubernetes

A small Helm chart in `deploy/helm/notebook` installs the app with its PostgreSQL on a Kubernetes cluster. It follows the same model as the Compose install ([self-hosting](../features/self-hosting.md)): the first start runs the setup wizard, and the wizard's choices live in a settings file on a persistent volume ([decision 0023](../decisions/0023-settings-file-and-restart.md)).

The chart has never been applied to a cluster by the maintainers' tooling. It is checked offline only (see "Checks" below). The hosted service runs the same image from manifests of its own ([hosted service](hosted-service.md)).

## What it creates

- A Deployment with one replica (`strategy: Recreate`; the chart does not support more replicas as shipped, since it mounts a ReadWriteOnce settings volume. More replicas need manifests of your own or an override that sets every setting and the auth secret in the environment and mounts no settings volume, see [self-hosting](../features/self-hosting.md) and [decision 0152](../decisions/0152-the-app-runs-more-than-one-process.md). Such manifests also need a `startupProbe` that allows more than the 120 s a replica may wait for another one's migrations, such as a TCP check every 5 s with `failureThreshold: 30`: adapter-node opens the port only after the `init` hook ends (its handler awaits `server.init` before the server listens), so the chart's TCP liveness probe, 20 s after the start and every 20 s, would restart a replica that waits), running as the image's `node` user (uid 1000) with `fsGroup` 1000, the settings volume at `/data`, a readiness probe on `/healthz` and a TCP liveness probe (a database outage must not restart the app).
- A PersistentVolumeClaim for `/data`, kept when the release is removed (`helm.sh/resource-policy: keep`): it holds the generated auth secret.
- A Service, and an Ingress when `ingress.enabled` is true.
- A Secret with `DATABASE_URL` and, for the bundled database, the database password. The password is `postgresql.password` when set (any characters; it is percent-encoded in `DATABASE_URL`), else the one already in the release's Secret, else a random one on a fresh install. The chart tells a reachable cluster from an offline render by looking up the release's Namespace: when it cannot ask the cluster (`helm template`, Argo CD, `--dry-run`), a generated password would change at every render while PostgreSQL keeps its first one, so the render fails with a message asking for `postgresql.password`. Set it for any GitOps flow.
- A PostgreSQL 16 StatefulSet with its own volume and a headless Service, unless `postgresql.enabled` is false and `externalDatabase.url` points at another database.

## Memory

A parse worker (the server's pool; pages render in the reader's browser) holds up to about 432 MB, and the server starts 2 of them. A container therefore needs about 1.5 GiB for dense notes, more with a larger `--max-old-space-size` for the main process ([decision 0144](../decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md)). `resources` in `values.yaml` is empty by default; set a memory limit at least that high.

## Install

CI publishes the image to the GitHub Container Registry of this repository, `ghcr.io/boathouse-group/caderno` (`ghcr.io/${{ github.repository }}` in the workflow, [decision 0075](../decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)), after every check and the clean-install test passed on that commit (decided by the PM, 2026-11-26), in the same run or in an earlier run of the same commit ([decision 0136](../decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md)). A push to `main` publishes the tags `main` (the latest commit) and `sha-<commit>`; a release tag `vX.Y.Z` publishes `X.Y.Z` ([decision 0113](../decisions/0113-release-tags-and-backups-of-the-compose-install.md)). The package is public, so no pull secret is needed. Nothing is deployed by CI.

The chart runs `ghcr.io/boathouse-group/caderno` by default, with the chart's `appVersion` as the tag: the newest release when the chart was written. `image.tag` pins another release, or a `sha-<commit>`; an image of your own sets `image.repository` and `image.tag`.

```sh
helm install notes deploy/helm/notebook \
  --set ingress.enabled=true --set ingress.host=notes.example.com --set ingress.tlsSecretName=notes-tls
kubectl logs deployment/notes-notebook | grep "SETUP REQUIRED"
```

Then open `https://notes.example.com/setup` and enter the setup code ([decision 0024](../decisions/0024-setup-code-and-first-admin.md)). Without an ingress, `kubectl port-forward service/notes-notebook 3000:80` and open `http://localhost:3000/setup`; the wizard proposes the address in the browser, so change it to the real public address before saving.

## Upgrades

A new image tag and a restart (`helm upgrade` with the new chart, or `--set image.tag=X.Y.Z`): the app applies the migrations when it starts. Back up both volumes first (see "Backups"). With `strategy: Recreate` the old pod has stopped before the new one starts, so only a session from outside the app (a `psql` session left inside a transaction, a backup) can hold a lock a migration needs. A migration waits for it at most 5 s; then none is applied, the log shows `Database migrations gave up: one waited longer than its lock timeout for a lock another session holds`, the container ends with code 1, and Kubernetes restarts it with a growing back-off (`CrashLoopBackOff`) until an attempt gets its locks ([decision 0111](../decisions/0111-migrations-run-with-a-lock-timeout.md)).

## Client addresses and request size

- `trustedProxies` sets `TRUSTED_PROXIES`: the addresses of the ingress controller's pods, usually the cluster's pod range (`10.42.0.0/16` on k3s). The app then reads the client address from the right of X-Forwarded-For, skipping those proxies. Left empty, every request counts as coming from the ingress, and all people share one set of request limits ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).
- `bodySizeLimit` (default `52M`) sets `BODY_SIZE_LIMIT`, enough for the 50 MB zip import. The ingress controller has its own limit: with ingress-nginx add the annotation `nginx.ingress.kubernetes.io/proxy-body-size: 52m` under `ingress.annotations` ([decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).

## Pinning settings

`settings` in the values sets environment variables (`ORIGIN`, `SMTP_HOST`, `SIGNUPS` and the others of the settings file). Pinned settings show read-only in the wizard and on the instance settings page. Secrets such as `SMTP_PASS` and `OIDC_CLIENT_SECRET`, or a fixed `BETTER_AUTH_SECRET`, go in a Secret of your own named by `existingSecret`; an empty key in it counts as not set (the app generates the auth secret and keeps it in the settings volume). The admin account still comes from the wizard.

## Backups

The same two parts as in Compose ([self-hosting](../features/self-hosting.md#backups)): a `pg_dump` of the database and a copy of `/data`, the settings volume with the auth secret. For a release `notes` with the bundled database (never run against a cluster, like the rest of the chart):

```sh
kubectl exec statefulset/notes-notebook-postgresql -- pg_dump -U notebook -d notebook --format=custom > caderno-db.dump
kubectl exec deployment/notes-notebook -- tar -c -f - -C /data . > caderno-data.tar
```

To restore into a new release with the same values, install the same image tag that made the backup (`image.tag` or the chart's `appVersion`), copy `/data` back while the app runs, stop the app, empty the database that its first start migrated, then restore and start the app again. `pg_restore --clean` would leave behind the tables that only a newer schema has, so the two schemas are dropped first (`pg_restore` recreates `drizzle`, and `public` is created before it). Upgrade after the restore, as any other upgrade:

```sh
kubectl exec -i deployment/notes-notebook -- tar -x -f - -C /data < caderno-data.tar
kubectl scale deployment/notes-notebook --replicas=0
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -c 'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
kubectl exec -i statefulset/notes-notebook-postgresql -- pg_restore -U notebook -d notebook < caderno-db.dump
kubectl scale deployment/notes-notebook --replicas=1
```

With `externalDatabase.url`, back up and restore that database with its own tools. To restore only the database of a release that still runs, into a new database, with the accounts deleted since the dump deleted again, follow the [restore runbook](restore.md).

## Checks

Offline only, never against a cluster:

```sh
helm lint deploy/helm/notebook
helm template notes deploy/helm/notebook --set postgresql.password=any-password
```

Without `postgresql.password`, `helm template` fails on purpose (see above); `helm lint` only reports the missing value as information.

## Open questions

None.

## Related

- [Self-hosting](../features/self-hosting.md)
- [Hosted service](hosted-service.md)
- [Testing](testing.md)
- [Architecture overview](../architecture/overview.md)
