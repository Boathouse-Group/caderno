import { loadEnv } from 'vite';
import { sql } from './database';
import { deleteTestAccounts } from './test-accounts';

/**
 * Every end-to-end test reaches the app from the same address, and the rate limits are
 * kept in the database: a run starts with no requests counted, whatever ran before it.
 *
 * Both apps under test share the database, and each takes its sign-ups from its own
 * environment (open on the main app, invite-only on the providers app). Sign-ups saved in the
 * Admin tab would win over both, so the run clears them and puts them back at the end.
 *
 * At the end the run deletes the accounts it created (`test-accounts.ts`).
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
	// On a fresh database the app creates the tables when it starts.
	await sql(
		"do $$ begin if to_regclass('rate_limit') is not null then delete from rate_limit; end if; end $$"
	);
	const saved = await savedSignups();
	if (saved) await sql('update instance set signups = null, signup_allow = null');

	return async () => {
		if (saved) {
			await sql('update instance set signups = $1, signup_allow = $2', [
				saved.signups,
				saved.signup_allow
			]);
		}
		const url = loadEnv('development', process.cwd(), '').DATABASE_URL;
		if (url) await deleteTestAccounts(url);
	};
}

async function savedSignups(): Promise<{ signups: string; signup_allow: string | null } | null> {
	const [table] = await sql<{ t: string | null }>("select to_regclass('instance')::text as t");
	if (!table?.t) return null;
	const [row] = await sql<{ signups: string | null; signup_allow: string | null }>(
		'select signups, signup_allow from instance where id = 1'
	);
	return row?.signups ? { signups: row.signups, signup_allow: row.signup_allow } : null;
}
