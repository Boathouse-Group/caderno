# Restore

How any install brings its database back from a dump and knows that the app works on the result: the Compose install, the Helm chart and the hosted service. The dump is the one the backup steps make (`pg_dump --format=custom`, see [self-hosting](../features/self-hosting.md#backups), [Kubernetes](kubernetes.md#backups) and [hosted service](hosted-service.md#backups)).

## Before you start

- **Which release.** Run the release that made the dump, or a newer one: the app applies the newer migrations when it starts. Steps 6 and 7 run with the dump's own release, and an upgrade follows once the restore is checked. An older release than the dump's may not run on its schema ([rollback](rollback.md)).
- **What a restore brings back.** Everything as it was at the dump. Writes made since then are lost, and so are the deletions: accounts deleted since the dump come back, and the steps below delete them again before anyone can sign in ([decision 0104](../decisions/0104-a-person-deletes-their-own-account-in-the-settings.md)).
- **The settings volume.** A self-hosted install keeps its auth secret in `/data/settings.json` unless `BETTER_AUTH_SECRET` is set in the environment. Restoring only the database keeps the install's current secret, which is what the people signed in now use. To move to another machine, restore the settings archive too (see "An empty install" below).
- **Where.** Into a new database next to the live one, then a switch by renaming. The live database stays untouched until the switch, and stays as `notebook_before_restore` after it, until you drop it.

## Compose

Run next to `compose.yaml`, with the dump in `caderno-db.dump`. The database keeps running; only the app stops.

1. **Stop the app**, so nothing writes and the databases can be renamed:

   ```sh
   docker compose stop app
   ```

2. **Keep the hashes of the accounts deleted since the dump**, from the live database. The file holds one-way hashes and times only:

   ```sh
   docker compose exec -T db pg_dump -U notebook -d notebook --data-only --inserts --on-conflict-do-nothing -t deleted_account > deleted-accounts.sql
   ```

3. **Restore into a new database.** `--exit-on-error` stops at the first error, which leaves only the new database to drop:

   ```sh
   docker compose exec -T db createdb -U notebook notebook_restore
   docker compose exec -T db pg_restore -U notebook -d notebook_restore --exit-on-error < caderno-db.dump
   ```

4. **Check it**: the number of people (team spaces have an account of their own, with an id that starts `team_`, and the Admin tab's Status leaves them out, so this does too) and of notes, and the time of the last write, which should be just before the dump:

   ```sh
   docker compose exec -T db psql -U notebook -d notebook_restore -c 'select count(*) as people from "user" where left(id, 5) <> $$team_$$' -c 'select count(*) as notes, max(updated_at) as last_write from note'
   ```

5. **Switch** the two databases by name:

   ```sh
   docker compose exec -T db psql -U notebook -d postgres -v ON_ERROR_STOP=1 -c 'ALTER DATABASE notebook RENAME TO notebook_before_restore' -c 'ALTER DATABASE notebook_restore RENAME TO notebook'
   ```

6. **Delete again what was deleted after the dump**, while the app is still stopped, so a restored account never signs in. Load the hashes, then a dry run that lists each account with what goes and what it refuses, then the deletion, in one transaction:

   ```sh
   docker compose exec -T db psql -U notebook -d notebook -v ON_ERROR_STOP=1 < deleted-accounts.sql
   docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes
   docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes --delete
   ```

   The script reads the restored database as the dump left it, before the app has applied any migration, so run steps 6 and 7 with the release that made the dump (`CADERNO_VERSION`) and upgrade after the check of step 8. A newer release's script may expect tables or columns that the dump's schema lacks.

   A dry run that refuses an account (an admin, the only admin of a team with other members) stops here, with the account's id in its output. The Admin tab needs the running app, which would let the restored accounts sign in, so resolve the case in the restored database with `psql` instead, then run the dry run again:

   ```sh
   # An admin: remove the row.
   docker compose exec -T db psql -U notebook -d notebook -c "delete from admin where user_id = '<account id>'"
   # The only admin of a team with other members: make another member an admin.
   docker compose exec -T db psql -U notebook -d notebook -c "update team_member set role = 'admin' where team_id = '<team id>' and user_id = '<other member id>'"
   ```

7. **Start the app**, which waits until its health check passes. With the https profile, add `--profile https`:

   ```sh
   docker compose up -d --wait
   ```

8. **Check after the start**: `docker compose logs app` shows `database migrations applied` and no error; `http://localhost:3000/healthz` answers 200; an admin signs in, and the Admin tab's Status shows the commit of the release (`git rev-list -n 1 vX.Y.Z`) and as many accounts as step 4 counted people, less the accounts step 6 deleted.

9. **Clean up** once you trust the result: delete `deleted-accounts.sql`, and drop the old database.

   ```sh
   rm deleted-accounts.sql
   docker compose exec -T db psql -U notebook -d postgres -c 'DROP DATABASE notebook_before_restore'
   ```

**An empty install** (a new machine, or after `docker compose down --volumes`) has no live database to keep: restore both the dump and the settings archive into it with the steps in [self-hosting](../features/self-hosting.md#backups), then run step 6 with a `deleted-accounts.sql` exported from the old database, if it still answers.

## Helm

For a release `notes` with the bundled database, in the namespace of your current `kubectl` context, with the dump in `caderno-db.dump`. These commands follow the Compose steps one for one. With `externalDatabase.url`, run the same SQL against that database with its own tools.

```sh
# 1. Stop the app.
kubectl scale deployment/notes-notebook --replicas=0
while [ -n "$(kubectl get pods -l app.kubernetes.io/instance=notes,app.kubernetes.io/component=app -o name)" ]; do sleep 2; done
# 2. Keep the hashes of the accounts deleted since the dump.
kubectl exec statefulset/notes-notebook-postgresql -- pg_dump -U notebook -d notebook --data-only --inserts --on-conflict-do-nothing -t deleted_account > deleted-accounts.sql
# 3. Restore into a new database.
kubectl exec statefulset/notes-notebook-postgresql -- createdb -U notebook notebook_restore
kubectl exec -i statefulset/notes-notebook-postgresql -- pg_restore -U notebook -d notebook_restore --exit-on-error < caderno-db.dump
# 4. Check it.
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook_restore -c 'select count(*) as people from "user" where left(id, 5) <> $$team_$$' -c 'select count(*) as notes, max(updated_at) as last_write from note'
# 5. Switch.
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d postgres -v ON_ERROR_STOP=1 -c 'ALTER DATABASE notebook RENAME TO notebook_before_restore' -c 'ALTER DATABASE notebook_restore RENAME TO notebook'
# 6. Delete again, before the app serves anyone.
kubectl exec -i statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -v ON_ERROR_STOP=1 < deleted-accounts.sql
```

When the `pg_restore` of step 3 ends with an error, also a lost connection to the cluster, the new database may be incomplete. Do not go on to step 4. Drop it, then run step 3 again:

```sh
kubectl exec statefulset/notes-notebook-postgresql -- dropdb -U notebook --force notebook_restore
```

The re-delete runs in a pod of its own with the image of the release that made the dump (steps 6 and 7 run with it, as in Compose) and the release's `DATABASE_URL`, since the app is stopped. The pod runs as the chart's pod does (uid 1000, not root). Put the image tag in place of `X.Y.Z`, run it once as written (the dry run), then once more with `"--delete"` added after `"--redelete-from-hashes"`. The last step starts the app with the image the chart names, so keep `image.tag` on the dump's release until the check passes:

```sh
kubectl run notes-redelete --rm -i --restart=Never --image=ghcr.io/boathouse-group/caderno:X.Y.Z --overrides='{"spec":{"securityContext":{"runAsUser":1000,"runAsGroup":1000,"runAsNonRoot":true},"containers":[{"name":"notes-redelete","image":"ghcr.io/boathouse-group/caderno:X.Y.Z","command":["node","scripts/delete-account.ts","--redelete-from-hashes"],"env":[{"name":"DATABASE_URL","valueFrom":{"secretKeyRef":{"name":"notes-notebook-db","key":"DATABASE_URL"}}}]}]}}'
```

The output starts with two lines from `kubectl` about the session and the command prompt. They are normal, and there is nothing to type. The pod is deleted at the end of each run.

A dry run that refuses an account stops here, as in Compose step 6. Resolve the case in the restored database, then run the dry run again:

```sh
# An admin: remove the row.
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -c "delete from admin where user_id = '<account id>'"
# The only admin of a team with other members: make another member an admin.
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -c "update team_member set role = 'admin' where team_id = '<team id>' and user_id = '<other member id>'"
```

Then start the app and check it as in Compose steps 7 and 8. `kubectl rollout status` ends when `/healthz` answers 200:

```sh
kubectl scale deployment/notes-notebook --replicas=1
kubectl rollout status deployment/notes-notebook
kubectl logs deployment/notes-notebook | grep 'database migrations applied'
```

Clean up once you trust the result:

```sh
rm deleted-accounts.sql
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d postgres -c 'DROP DATABASE notebook_before_restore'
```

## Hosted service

The hosted service follows the same order with its own names: the database's pod for steps 2 to 6, the app's Deployment scaled to zero for step 1, and the re-delete of [hosted service](hosted-service.md#backups) for step 6. A volume backup restores to a new encrypted volume instead, and then takes steps 6 to 9.

## Tested

`pnpm test:selfhost` runs the Compose steps 1 to 7 and 9 as written, on a database of generated data: 200 people with 25 notes each (5 000 notes, 2 of each person's 25, 400 in all, in the recycle bin), 3 versions per note, and a folder each person shares with the next one, who accepted it: about 11 MB of note text and 33 MB of versions, made of words taken from a hash so that they compress about as little as prose. After the dump, two of the people delete their accounts with `scripts/delete-account.ts`. The test checks that the new database holds what the live one held at the dump (a count and a hash of the `user`, `note`, `note_version`, `folder` and `share` tables), that after the re-delete everything else is unchanged and the two accounts are gone, that a restored person signs in and reads a note, and that a person deleted again gets no sign-in email ([testing](testing.md)). It runs locally and in CI's `selfhost` job.

On the maintainers' development server (2026-12-02) the dump took 34 MB in custom format, its `pg_restore` took 3.9 s, and steps 1 to 7, from the stop until the app was healthy, took 12.3 s. The time grows with the size of the database, and the app is down for steps 1 to 7. The test prints the same line in CI.

## Practised with Helm

Once, on 2026-12-13, on a throwaway cluster of one node (k3s 1.37.3, Helm 3.22.1) on the maintainers' development server, with the chart and the image 1.8.0 and the generated data of the test above ([#128](https://github.com/Boathouse-Group/caderno/issues/128)). No automated test runs the Helm steps.

After the dump (40 MB), one more person and more notes were written, a note was changed and another deleted, and two people's accounts were deleted with `scripts/delete-account.ts`. Then every Helm step ran as written, and all of them worked:

- The new database held the same count and hash of the main tables as the live one at the dump.
- The dry run listed the two accounts, and `--delete` deleted them. Everything else was unchanged, and nothing written after the dump was left.
- A restored person signed in and read a note. A person deleted again got no sign-in email. The Status showed the commit of 1.8.0 and 199 accounts: the 201 people of step 4, less 2.
- The steps took 2 min 17 s from the stop until the app was healthy, and `pg_restore` took 108 s of it. The cluster's disk was limited to 30 MB/s, and the restore waited for the disk most of the time. With PostgreSQL's `fsync` off, for the practice only, the same restore took 17 s.

A second pass restored a dump with an account that was an admin at the dump and was deleted after it. The dry run refused it and ended with code 1. After the `delete from admin` command above, the dry run and the deletion passed. In this pass the connection of `kubectl exec` broke during `pg_restore`, because the cluster was paused. The steps of a restore that ends with an error, above, come from that and ran afterwards.

Not covered: the only admin of a team with other members (the command ran, on no row), `externalDatabase.url`, and a dump of an older release.

## Open questions

None.

## Related

- [Rollback](rollback.md)
- [Self-hosting](../features/self-hosting.md)
- [Kubernetes](kubernetes.md)
- [Hosted service](hosted-service.md)
- [Testing](testing.md)
