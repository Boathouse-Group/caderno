import postgres from 'postgres';
import { loadEnv } from 'vite';

/**
 * Direct SQL on the database the app under test uses, for moving time forward (a trial
 * that ends). Only tests use it; the app never takes shortcuts like this.
 */
export async function sql<T extends object = Record<string, unknown>>(
	query: string,
	params: (string | number | null)[] = []
): Promise<T[]> {
	const url = loadEnv('development', process.cwd(), '').DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set for the end-to-end tests');
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		return (await client.unsafe(query, params)) as unknown as T[];
	} finally {
		await client.end();
	}
}
