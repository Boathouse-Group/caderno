# Rollback

How any install goes back to the previous release after an upgrade, in a known number of steps, and how it knows before it starts when it cannot. The steps cover the Compose install and the Helm chart; the hosted service follows the same order with its own image tags ([hosted service](hosted-service.md)).

## Before you start

- **Read the release's notes.** Each release says whether the previous release can run on its schema (see "Releases and their schemas" below, and the release steps in [self-hosting](../features/self-hosting.md)). When it can, a rollback is a deploy of the previous image. When it cannot, or the notes say nothing, the way back is a restore of the dump made before the upgrade ([restore](restore.md)), which loses every write made since.
- **Which image.** The previous release's tag, `X.Y.Z`, never a moving tag: `CADERNO_VERSION` in Compose, `image.tag` in the Helm chart. The hosted service deploys the `sha-<commit>` image it ran before.
- **What happens to the migrations already applied.** They stay. Migrations only go forward, and nothing undoes them. The previous release starts, reads the last migration applied, finds it newer than every migration it knows, applies nothing and runs on the newer schema ([decision 0111](../decisions/0111-migrations-run-with-a-lock-timeout.md)). That is why each release keeps its migrations compatible with the previous one ([decision 0152](../decisions/0152-the-app-runs-more-than-one-process.md)).
- **Back up first.** A backup of the current state (both volumes in Compose) lets you go forward again with nothing lost ([self-hosting](../features/self-hosting.md#backups)).

## Compose

Run next to `compose.yaml`. With the https profile, add `--profile https` to the `docker compose up` command of step 3.

1. Back up both volumes and check the backup ([self-hosting](../features/self-hosting.md#backups)).
2. Set `CADERNO_VERSION` in `.env` to the previous release, for example `CADERNO_VERSION=1.4.0`.
3. Pull it and start it. Compose replaces the app's container and keeps the database:

   ```sh
   docker compose pull app
   docker compose up -d --wait
   ```

4. Check after the start (below).

An install that builds its image from source (`compose.build.yaml`) checks out the previous release's tag (`git checkout vX.Y.Z`) and runs `docker compose up -d --build --wait` instead of step 3.

## Helm

For a release `notes`, in the namespace of your current `kubectl` context ([Kubernetes](kubernetes.md)):

1. Back up both volumes ([Kubernetes](kubernetes.md#backups)).
2. Deploy the previous image, with the chart's other values as they are:

   ```sh
   helm upgrade notes deploy/helm/notebook --reuse-values --set image.tag=1.4.0
   kubectl rollout status deployment/notes-notebook
   ```

   Or go back to the last revision that ran the previous release. This brings back that revision's chart and values too:

   ```sh
   helm history notes
   helm rollback notes <revision>
   kubectl rollout status deployment/notes-notebook
   ```

   `helm history` shows the chart's release under `APP VERSION`, and not the image. A revision with its own `image.tag` may run another release: `helm get values notes --revision <revision>` shows the tag.

3. Check after the start (below).

The `image.tag` of step 2 stays set. The next `helm upgrade` with a newer chart and no option says it succeeded and keeps the old image. So make the next upgrade with this command (Helm 3.14 or later), which removes the tag and runs the chart's own release:

```sh
helm upgrade notes deploy/helm/notebook --reset-then-reuse-values --set image.tag=
kubectl rollout status deployment/notes-notebook
```

After `helm rollback` to a revision without an `image.tag`, a plain `helm upgrade notes deploy/helm/notebook` is enough.

## Checks after the start

- The app answers: `/healthz` returns 200. In Compose the container shows `healthy`. With Helm, `kubectl rollout status` ends only when `/healthz` answers 200.
- The log of the start (`docker compose logs app`, or `kubectl logs deployment/notes-notebook`) has `database migrations applied` and no error line. When the start fails on the schema, the log shows the error and the app never becomes healthy: go back to the release you came from, and restore instead.
- The Admin tab's Status shows the commit of the previous release. `git rev-list -n 1 vX.Y.Z` prints the commit of a release.
- A person signs in and opens a note.

## The next upgrade after a rollback

The previous release writes in its own way while it runs. A release before 1.4.0 has no plain text of search excerpts: the notes it writes lose theirs (a trigger clears it), and the fill, which has recorded its end, does not look again. After a rollback across 1.4.0 and a new upgrade, delete the fill's record and restart ([hosted service](hosted-service.md), [decision 0148](../decisions/0148-search-excerpts-come-from-plain-text-stored-at-write-time.md)):

```sh
docker compose exec -T db psql -U notebook -d notebook -c "delete from operation_run where kind = 'note_plain_text_filled'"
docker compose restart app
```

With Helm:

```sh
kubectl exec statefulset/notes-notebook-postgresql -- psql -U notebook -d notebook -c "delete from operation_run where kind = 'note_plain_text_filled'"
kubectl rollout restart deployment/notes-notebook
```

Page metadata (1.5.0) needs no such step: a release before it leaves the old page metadata of a note it writes, the note page checks it against the text and parses the note instead, and the next write stores it again ([decision 0146](../decisions/0146-the-note-page-reads-what-the-write-stored.md)).

## Releases and their schemas

Whether the previous release runs on each release's schema, as each release's notes say:

| Release | Previous release | Runs on the new schema | Migrations of the release                                                 |
| ------- | ---------------- | ---------------------- | ------------------------------------------------------------------------- |
| Next    | 1.8.2            | Yes                    | `0032`, a table that 1.8.2 does not read; `0033`, a column of that table  |
| 1.8.2   | 1.8.1            | Yes                    | None                                                                      |
| 1.8.1   | 1.8.0            | Yes                    | None                                                                      |
| 1.8.0   | 1.7.1            | Yes                    | `0031`, a table (`folder_change`) that 1.7.1 does not read                |
| 1.7.1   | 1.7.0            | Yes                    | `0030`, a nullable column and a trigger that sets it                      |
| 1.7.0   | 1.6.2            | Yes                    | None                                                                      |
| 1.6.2   | 1.6.1            | Yes                    | None                                                                      |
| 1.6.1   | 1.6.0            | Yes                    | None                                                                      |
| 1.6.0   | 1.5.0            | Yes                    | `0029`, a table (`app_process`) that 1.5.0 does not read                  |
| 1.5.0   | 1.4.0            | Yes                    | `0028`, a nullable column                                                 |
| 1.4.0   | 1.3.1            | Yes                    | `0026`, a table; `0027`, a nullable column and a trigger for the rollback |

Earlier releases did not record it. After a rollback to 1.8.2, the sidebar is by name with the folders first, and the order and the position of the folders a person saved stay in `notebook_preference` and come back with the next upgrade ([decision 0163](../decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md)). After a rollback to 1.7.1, the rows of `folder_change` stay unread and are not deleted until the next upgrade, and folder changes made meanwhile are not recorded ([decision 0157](../decisions/0157-folder-changes-are-recorded.md)). The audit log of a team keeps the folder events, and the page of 1.7.1 has no words for them: it shows the raw kind, for example `folder_deleted`. After a rollback from 1.6.0 to 1.5.0, the rows the newer processes left in `app_process` stay unread, and the next upgrade's first start deletes them, since none is fresh. A rollback to a release older than migration `0016` needs the manual check in [hosted service](hosted-service.md).

## Practised

### With Compose

Once, on 2026-12-02, on a throwaway Compose install on the maintainers' development server, with the published images and the generated data of the restore test (200 people, 5 000 notes):

1. Installed 1.4.0, wrote the data, upgraded to 1.5.0 after a backup: migration `0028` applied (29 migrations recorded), and the page metadata fill started.
2. Rolled back to 1.4.0 by the Compose steps above, after a backup: `CADERNO_VERSION=1.4.0`, `docker compose pull app`, `docker compose up -d --wait`. With the image already pulled, it took 9 s until the container was healthy. 1.4.0 applied nothing (29 migrations still recorded), its log had `database migrations applied` and no error line, `/healthz` answered 200, and a generated person signed in with the code from the log and opened a note, which showed its text.
3. Upgraded again to 1.5.0 with the same checks, all passed.

The setup was marked done in the database instead of the wizard, and the checks ran with `curl` against the forms; the Admin tab was not opened, since the install had no admin.

### With Helm

Once, on 2026-12-13, on a throwaway cluster of one node (k3s 1.37.3, Helm 3.22.1) on the maintainers' development server, with the charts 1.7.1 and 1.8.0, the published images and the same generated data ([#128](https://github.com/Boathouse-Group/caderno/issues/128)):

1. Installed the chart 1.7.1, completed the setup wizard and wrote the data. Upgraded to the chart 1.8.0 after a backup of both volumes: migration `0031` applied (32 migrations recorded).
2. Rolled back to 1.7.1 by step 2 above, after a backup: `--reuse-values --set image.tag=1.7.1`. With the image already pulled, it took 7.5 s until the rollout ended. 1.7.1 applied nothing (32 migrations still recorded).
3. Upgraded again with `--reset-then-reuse-values --set image.tag=`, which took 6.7 s. Then rolled back with `helm rollback notes 1`, which took 6.9 s and brought back the chart 1.7.1.
4. Upgraded again with a plain `helm upgrade`, which took 6.6 s.

After each of the two rollbacks, every check above passed. The log had `database migrations applied` and no error line. `/healthz` answered 200. The Status showed the commit of 1.7.1. A generated person signed in with the code from the log and opened a note. The count and the hash of the main tables did not change.

The rollback commands worked as written. The practice added the next upgrade after a rollback, since a plain `helm upgrade` stayed on 1.7.1, and corrected the check of the Status, which shows a commit and not a release number.

Not covered: folder changes or other writes made by 1.8.0 before the rollback, and a rollback across 1.4.0 (its two Helm commands ran, with no fill to repeat). The pages were opened without a browser's scripts.

## Open questions

None.

## Related

- [Restore](restore.md)
- [Self-hosting](../features/self-hosting.md)
- [Kubernetes](kubernetes.md)
- [Hosted service](hosted-service.md)
