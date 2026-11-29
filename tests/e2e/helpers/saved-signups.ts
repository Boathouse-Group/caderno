import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Runs one query on the database the app under test uses (`database.ts`). */
export type Query = <T extends object = Record<string, unknown>>(
	query: string,
	params?: (string | number | null)[]
) => Promise<T[]>;

interface Saved {
	signups: string;
	signup_allow: string | null;
}

/**
 * The copy of the sign-ups saved in the Admin tab while a run has them cleared. It sits next
 * to Playwright's output folder, which each run deletes before the global setup, so it
 * outlives an interrupted run; `test-results` is git-ignored.
 */
export const SAVED_SIGNUPS_FILE = join(process.cwd(), 'test-results', 'e2e-saved-signups.json');

async function savedSignups(sql: Query): Promise<Saved | null> {
	const [table] = await sql<{ t: string | null }>("select to_regclass('instance')::text as t");
	if (!table?.t) return null;
	const [row] = await sql<{ signups: string | null; signup_allow: string | null }>(
		'select signups, signup_allow from instance where id = 1'
	);
	return row?.signups ? { signups: row.signups, signup_allow: row.signup_allow } : null;
}

/**
 * Puts back the sign-ups of the copy, if there is one, and deletes it. It puts them back only
 * while the sign-ups are still cleared, the state an interrupted run leaves; when someone saved
 * others since, those stay, and the copy is deleted and logged.
 */
export async function restoreSavedSignups(sql: Query, file = SAVED_SIGNUPS_FILE): Promise<boolean> {
	if (!existsSync(file)) return false;
	const [row] = await sql<{ signups: string | null }>('select signups from instance where id = 1');
	if (row?.signups) {
		rmSync(file);
		console.warn(
			'saved-signups: the sign-ups were saved again since the copy was made; kept them and deleted the copy'
		);
		return false;
	}
	const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved;
	await sql('update instance set signups = $1, signup_allow = $2 where id = 1', [
		saved.signups,
		saved.signup_allow
	]);
	rmSync(file);
	return true;
}

/**
 * Before a run: first the copy an interrupted run left, then a new copy of the sign-ups saved
 * in the Admin tab, which the run clears, since they would win over each app's environment.
 */
export async function setAsideSavedSignups(sql: Query, file = SAVED_SIGNUPS_FILE): Promise<void> {
	await restoreSavedSignups(sql, file);
	const saved = await savedSignups(sql);
	if (!saved) return;
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, JSON.stringify(saved));
	await sql('update instance set signups = null, signup_allow = null where id = 1');
}
