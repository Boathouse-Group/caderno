import { loadEnv } from 'vite';
import { sql } from './database';
import { restoreSavedSignups, setAsideSavedSignups } from './saved-signups';
import { deleteTestAccounts } from './test-accounts';

/**
 * Every end-to-end test reaches the app from the same address, and the rate limits are
 * kept in the database: a run starts with no requests counted, whatever ran before it.
 *
 * Both apps under test share the database, and each takes its sign-ups from its own
 * environment (open on the main app, invite-only on the providers app). Sign-ups saved in the
 * Admin tab would win over both, so the run copies them to a file, clears them and puts them
 * back at the end; a copy left by an interrupted run is put back first (`saved-signups.ts`).
 *
 * At the end the run deletes the accounts it created (`test-accounts.ts`).
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
	// On a fresh database the app creates the tables when it starts.
	await sql(
		"do $$ begin if to_regclass('rate_limit') is not null then delete from rate_limit; end if; end $$"
	);
	await setAsideSavedSignups(sql);

	return async () => {
		await restoreSavedSignups(sql);
		const url = loadEnv('development', process.cwd(), '').DATABASE_URL;
		if (url) await deleteTestAccounts(url);
	};
}
