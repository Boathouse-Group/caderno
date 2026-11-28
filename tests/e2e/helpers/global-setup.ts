import { sql } from './database';

/**
 * Every end-to-end test reaches the app from the same address, and the rate limits are
 * kept in the database: a run starts with no requests counted, whatever ran before it.
 */
export default async function globalSetup(): Promise<void> {
	// On a fresh database the app creates the table when it starts.
	await sql(
		"do $$ begin if to_regclass('rate_limit') is not null then delete from rate_limit; end if; end $$"
	);
}
