import { db } from '#lib/server/db/index.ts';
import { connection, folder, note, noteVersion } from '#lib/server/db/schema.ts';

/** An active API-token connection of the person, as an assistant would have. */
export async function createConnection(userId: string, lastUsedAt: Date | null = null) {
	const [row] = await db
		.insert(connection)
		.values({
			userId,
			name: 'Test assistant',
			kind: 'api_token',
			access: 'write',
			allFolders: true,
			status: 'active',
			lastUsedAt
		})
		.returning();
	return row.id;
}

/**
 * A note with its versions, written directly so a test can date every change. `changes` are
 * the versions in order: the first one is usually a create.
 */
export async function createNote(
	ownerId: string,
	path: string,
	content: string,
	changes: { kind: 'create' | 'update'; at: Date; connectionId?: string | null }[] = [],
	updatedAt = new Date()
) {
	const [row] = await db
		.insert(note)
		.values({ ownerId, path, content, version: Math.max(1, changes.length), updatedAt })
		.returning();
	for (const [i, c] of changes.entries()) {
		await db.insert(noteVersion).values({
			noteId: row.id,
			version: i + 1,
			kind: c.kind,
			path,
			content,
			actorUserId: ownerId,
			connectionId: c.connectionId ?? null,
			createdAt: c.at
		});
	}
	return row.id;
}

export async function createFolder(ownerId: string, path: string, isPrivate = false) {
	await db.insert(folder).values({ ownerId, path, isPrivate });
}
