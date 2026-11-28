import { randomUUID } from 'node:crypto';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';

export async function createUser(name = 'Test user'): Promise<string> {
	const id = randomUUID();
	await db.insert(user).values({ id, name, email: `${id}@example.test`, emailVerified: true });
	return id;
}
