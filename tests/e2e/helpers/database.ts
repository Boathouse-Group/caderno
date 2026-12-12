import postgres from 'postgres';
import { loadEnv } from 'vite';
import { refuseProductionHost } from '../../setup/database';

/** The database of the end-to-end apps. Each run empties it before the apps start. */
const E2E_DATABASE = 'caderno_e2e';

/**
 * The URL of the end-to-end database: the development `DATABASE_URL` (from the environment or
 * `.env`) with its database name replaced, so the run reaches the same server with the same
 * role and never the development data. A server in the production namespace is refused.
 */
export function e2eDatabaseUrl(): string {
	const url = loadEnv('development', process.cwd(), '').DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set for the end-to-end tests');
	refuseProductionHost(url);
	const e2e = new URL(url);
	e2e.pathname = `/${E2E_DATABASE}`;
	return e2e.toString();
}

/**
 * Direct SQL on the database the apps under test use, for moving time forward (a trial
 * that ends). Only tests use it; the app never takes shortcuts like this.
 */
export async function sql<T extends object = Record<string, unknown>>(
	query: string,
	params: (string | number | null)[] = []
): Promise<T[]> {
	const client = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
	try {
		return (await client.unsafe(query, params)) as unknown as T[];
	} finally {
		await client.end();
	}
}
