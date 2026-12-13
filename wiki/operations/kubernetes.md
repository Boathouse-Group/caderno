# Kubernetes

A small Helm chart in `deploy/helm/notebook` installs the app with its PostgreSQL on a Kubernetes cluster. It follows the same model as the Compose install ([self-hosting](../features/self-hosting.md)): the first start runs the setup wizard, and the wizard's choices live in a settings file on a persistent volume ([decision 0023](../decisions/0023-settings-file-and-restart.md)).

The automated checks of the chart are offline only (see "Checks" below). Its install, upgrade, backup and restore were practised by hand once on a throwaway cluster (see "Practised" below). The hosted service runs the same image from manifests of its own ([hosted service](hosted-service.md)).

## What it creates

- A Deployment with one replica (`strategy: Recreate`; the chart does not support more replicas as shipped, since it mounts a ReadWriteOnce settings volume. More replicas need manifests of your own or an override that sets every setting and the auth secret in the environment and mounts no settings volume, see [self-hosting](../features/self-hosting.md) and [decision 0152](../decisions/0152-the-app-runs-more-than-one-process.md). Such manifests also need a `startupProbe` that allows more than the 120 s a replica may wait for another one's migrations, such as a TCP check every 5 s with `failureThreshold: 30`: adapter-node opens the port only after the `init` hook ends (its handler awaits `server.init` before the server listens), so the chart's TCP liveness probe, 20 s after the start and every 20 s, would restart a replica that waits), running as the image's `node` user (uid 1000) with `fsGroup` 1000, the settings volume at `/data`, a readiness probe on `/healthz` and a TCP liveness probe (a database outage must not restart the app).
- A PersistentVolumeClaim for `/data`, kept when the release is removed (`helm.sh/resource-policy: keep`): it holds the generated auth secret.
- A Service, and an Ingress when `ingress.enabled` is true.
- A Secret with `DATABASE_URL` and, for the bundled database, the database password. The password is `postgresql.password` when set (any characters; it is percent-encoded in `DATABASE_URL`), else the one already in the release's Secret, else a random one on a fresh install. The chart tells a reachable cluster from an offline render by looking up the release's Namespace: when it cannot ask the cluster (`helm template`, Argo CD, `--dry-run`), a generated password would change at every render while PostgreSQL keeps its first one, so the render fails with a message asking for `postgresql.password`. Set it for any GitOps flow. With the bundled database, the Secret is kept when the release is removed, like the volumes: PostgreSQL keeps its password in its volume, and a new install with the same name reads the password from the Secret.
- A PostgreSQL 16 StatefulSet with its own volume and a headless Service, unless `postgresql.enabled` is false and `externalDatabase.url` points at another database.

## Memory

A parse worker (the server's pool; pages render in the reader's browser) holds up to about 432 MB, and the server starts 2 of them. A container therefore needs about 1.5 GiB for dense notes, more with a larger `--max-old-space-size` for the main process ([decision 0144](../decisions/0144-a-worker-job-costs-what-its-heap-limit-costs.md)). `resources` in `values.yaml` is empty by default; set a memory limit at least that high.

## Install

CI publishes the image to the GitHub Container Registry of this repository, `ghcr.io/boathouse-group/caderno` (`ghcr.io/${{ github.repository }}` in the workflow, [decision 0075](../decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)), after every check and the clean-install test passed on that commit (decided by the PM, 2026-11-26), in the same run or in an earlier run of the same commit ([decision 0136](../decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md)). A push to `main` publishes the tags `main` (the latest commit) and `sha-<commit>`; a release tag `vX.Y.Z` publishes `X.Y.Z` ([decision 0113](../decisions/0113-release-tags-and-backups-of-the-compose-install.md)). The package is public, so no pull secret is needed. Nothing is deployed by CI.

The chart runs `ghcr.io/boathouse-group/caderno` by default, with the chart's `appVersion` as the tag: the newest release when the chart was written. `image.tag` pins another release, or a `sha-<commit>`; an image of your own sets `image.repository` and `image.tag`.

```sh
helm install notes deploy/helm/notebook \
  --set ingress.enabled=true --set ingress.host=notes.example.com --set ingress.tlsSecretName=notes-tls
kubectl rollout status deployment/notes-notebook
kubectl logs deployment/notes-notebook | grep "SETUP REQUIRED"
```

The second command waits until the app answers; before that, the log has no setup code yet. The app's pod may restart a few times while PostgreSQL starts for the first time.

The commands on this page use the namespace of your current `kubectl` context. For another one, add `--namespace <name>` to each `helm` and `kubectl` command.

Then open `https://notes.example.com/setup` and enter the setup code ([decision 0024](../decisions/0024-setup-code-and-first-admin.md)). Without an ingress, `kubectl port-forward service/notes-notebook 3000:80` and open `http://localhost:3000/setup`; the wizard proposes the address in the browser, so change it to the real public address before saving.

## Upgrades

Back up both volumes first (see "Backups"). Then upgrade with the new release's chart, or set another image on the chart you have. The app applies the migrations when it starts:

```sh
# The new release's chart, which runs its own release. Your values stay.
helm upgrade notes deploy/helm/notebook
# Or another image, with your other values as they are.
helm upgrade notes deploy/helm/notebook --reuse-values --set image.tag=X.Y.Z
kubectl rollout status deployment/notes-notebook
```

- `--set` without `--reuse-values` puts every other value back to the chart's default, the ingress too. If you keep your values in a file, pass it with `-f` each time instead.
- An `image.tag` you set stays set. A later `helm upgrade` with a newer chart and no option says it succeeded and keeps the old image. To go back to the chart's own release, remove the tag (Helm 3.14 or later):

  ```sh
  helm upgrade notes deploy/helm/notebook --reset-then-reuse-values --set image.tag=
  ```

- `helm history` shows the chart's release under `APP VERSION`, and not the image. To see the image that runs: `kubectl get deployment/notes-notebook -o jsonpath='{.spec.template.spec.containers[0].image}'`.

With `strategy: Recreate` the old pod has stopped before the new one starts, so only a session from outside the app (a `psql` session left inside a transaction, a backup) can hold a lock a migration needs. A migration waits for it at most 5 s; then none is applied, the log shows `Database migrations gave up: one waited longer than its lock timeout for a lock another session holds`, the container ends with code 1, and Kubernetes restarts it with a growing back-off (`CrashLoopBackOff`) until an attempt gets its locks ([decision 0111](../decisions/0111-migrations-run-with-a-lock-timeout.md)).

## Client addresses and request size

- `trustedProxies` sets `TRUSTED_PROXIES`: the addresses of the ingress controller's pods, usually the cluster's pod range (`10.42.0.0/16` on k3s). The app then reads the client address from the right of X-Forwarded-For, skipping those proxies. Left empty, every request counts as coming from the ingress, and all people share one set of request limits ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).
- `bodySizeLimit` (default `52M`) sets `BODY_SIZE_LIMIT`, enough for the 50 MB zip import. The ingress controller has its own limit: with ingress-nginx add the annotation `nginx.ingress.kubernetes.io/proxy-body-size: 52m` under `ingress.annotations` ([decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).

## Pinning settings

`settings` in the values sets environment variables (`ORIGIN`, `SMTP_HOST`, `SIGNUPS` and the others of the settings file). Pinned settings show read-only in the wizard and on the instance settings page. Secrets such as `SMTP_PASS` and `OIDC_CLIENT_SECRET`, or a fixed `BETTER_AUTH_SECRET`, go in a Secret of your own named by `existingSecret`; an empty key in it counts as not set (the app generates the auth secret and keeps it in the settings volume). The admin account still comes from the wizard.

## Backups

The same two parts as in Compose ([self-hosting](../features/self-hosting.md#backups)): a `pg_dump` of the database and a copy of `/data`, the settings volume with the auth secret. For a release `notes` with the bundled database:

```sh
kubectl exec statefulset/notes-notebook-postgresql -- pg_dump -U notebook -d notebook --format=custom > caderno-db.dump
kubectl exec deployment/notes-notebook -- tar -c -f - -C /data . > caderno-data.tar
```

Check that both files read back. Each command must end with code 0:

```sh
kubectl exec -i statefulset/notes-notebook-postgresql -- pg_restore -f /dev/null < caderno-db.dump
tar -tf caderno-data.tar
```

To restore into a new release with the same values, install the same image tag that made the backup (`image.tag` or the chart's `appVersion`), copy `/data` back while the app runs, stop the app, empty the database that its first start migrated, then restore and start the app again. `pg_restore --clean` would leave behind the tables that only a newer schema has, so the two schemas are dropped first (`pg_restore` recreates `drizzle`, and `public` is created before it). Upgrade after the restore, as any other upgrade:

```sh
kubectl rollout status deployment/notes-notebook
kubectl exec -i deployment/notes-notebook -- tar -x --strip-components=1 -f - -C /data < caderno-data.tar
kubectl scale deployment/notes-notebook --replicas=0
while [ -n "$(kubectl get pods -l app.kubernetes.io/instance=notes,app.kubernetes.io/component=app -o name)" ]; do sleep 2; done
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -c 'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
kubectl exec -i statefulset/notes-notebook-postgresql -- pg_restore -U notebook -d notebook < caderno-db.dump
kubectl scale deployment/notes-notebook --replicas=1
kubectl rollout status deployment/notes-notebook
```

`--strip-components=1` skips the archive's entry for `/data` itself. On a Kubernetes volume that directory belongs to root, so without the option `tar` restores the files, then fails with `Cannot change mode` and code 2. The `while` line waits until the app's pod is gone, so nothing uses the database while its schemas are dropped.

**An install over the volumes of a removed release.** `helm uninstall` keeps both volumes. The chart of release 1.8.0 and of older releases deletes the Secret with the database password, so a new install with the same name and no `postgresql.password` generates another one. The app then never starts, and its log shows `password authentication failed for user "notebook"`. Give the database the new password:

```sh
kubectl exec statefulset/notes-notebook-postgresql -- sh -c 'psql -U notebook -d notebook -c "ALTER ROLE notebook PASSWORD \$\$$POSTGRES_PASSWORD\$\$"'
kubectl rollout restart deployment/notes-notebook
```

To start with an empty database instead, delete its volume after `helm uninstall` and before the new install. This deletes every note in it: `kubectl delete pvc data-notes-notebook-postgresql-0`.

With `externalDatabase.url`, back up and restore that database with its own tools. To restore only the database of a release that still runs, into a new database, with the accounts deleted since the dump deleted again, follow the [restore runbook](restore.md).

## Checks

Offline only. No automated check runs against a cluster:

```sh
helm lint deploy/helm/notebook
helm template notes deploy/helm/notebook --set postgresql.password=any-password
```

Without `postgresql.password`, `helm template` fails on purpose (see above); `helm lint` only reports the missing value as information.

## Practised

Once, on 2026-12-13, on a throwaway cluster of one node (k3s 1.37.3, Helm 3.22.1) on the maintainers' development server, with the published images and generated data only ([#128](https://github.com/Boathouse-Group/caderno/issues/128)):

- The chart 1.7.1 was installed, the setup wizard completed, and the chart upgraded to 1.8.0. The rollback and the restore into a new database have their own records in [rollback](rollback.md#practised) and [restore](restore.md#practised-with-helm).
- A backup of both volumes (200 generated people, 5 000 notes, a dump of 40 MB) was restored into a new release in an empty namespace. The main tables and the settings file were the same as in the backup, and a generated person signed in and read a note. `pg_restore` took 88 s on a disk limited to 30 MB/s.
- The practice corrected these commands: the `tar` of the restore (it ended with code 2), the wait for the app's pod before the schemas are dropped, the waits after an install and a start, and `--set image.tag` in an upgrade (it removed every other value). The corrected restore then ran once from start to end.
- The practice found that the chart lost the database password on an uninstall. The chart now keeps the Secret. With that change, an uninstall and an install with the same name started with the same data.

Not covered: an ingress, `externalDatabase.url`, `existingSecret`, a real mail server, a storage class other than k3s's `local-path`, and a cluster of more than one node.

## Open questions

None.

## Related

- [Self-hosting](../features/self-hosting.md)
- [Hosted service](hosted-service.md)
- [Testing](testing.md)
- [Architecture overview](../architecture/overview.md)
