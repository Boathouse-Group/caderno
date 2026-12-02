/**
 * The restore of wiki/operations/restore.md for Compose, as written there, step by step. The
 * selfhost test runs these commands, and scripts/restore-runbook.spec.ts checks that the page
 * holds each one word for word.
 */
export const RUNBOOK = {
	stop: 'docker compose stop app',
	keepHashes:
		'docker compose exec -T db pg_dump -U notebook -d notebook --data-only --inserts --on-conflict-do-nothing -t deleted_account > deleted-accounts.sql',
	restore: [
		'docker compose exec -T db createdb -U notebook notebook_restore',
		'docker compose exec -T db pg_restore -U notebook -d notebook_restore --exit-on-error < caderno-db.dump'
	],
	check: `docker compose exec -T db psql -U notebook -d notebook_restore -c 'select count(*) as people from "user" where left(id, 5) <> $$team_$$' -c 'select count(*) as notes, max(updated_at) as last_write from note'`,
	switch: `docker compose exec -T db psql -U notebook -d postgres -v ON_ERROR_STOP=1 -c 'ALTER DATABASE notebook RENAME TO notebook_before_restore' -c 'ALTER DATABASE notebook_restore RENAME TO notebook'`,
	redelete: [
		'docker compose exec -T db psql -U notebook -d notebook -v ON_ERROR_STOP=1 < deleted-accounts.sql',
		'docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes',
		'docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes --delete'
	],
	start: 'docker compose up -d --wait',
	cleanUp: [
		'rm deleted-accounts.sql',
		`docker compose exec -T db psql -U notebook -d postgres -c 'DROP DATABASE notebook_before_restore'`
	]
};
