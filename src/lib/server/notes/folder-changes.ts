/**
 * The record of what people and assistants do to folders: create, rename, move, delete. One
 * record for each operation asked for. A folder that a note write, move or restore makes has
 * none, because the note's own version has that path.
 */
import { and, desc, eq, gte, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { connection, folderChange } from '#lib/server/db/schema.ts';
import { recordTeamFolderChange } from '#lib/server/teams/audit.ts';
import { isTeamOwnerId } from '#lib/server/teams/state.ts';
import { parentFolder, type Scope } from './scope';

type Change = typeof folderChange.$inferSelect;
export type FolderChangeKind = Change['kind'];
export type FolderChange = Pick<Change, 'id' | 'kind' | 'path' | 'previousPath' | 'createdAt'> & {
	/** The owner made it. False for someone else, also when their account is gone. */
	byYou: boolean;
};

/** A new path below the same parent is a rename, and below another one a move. */
export function folderPathChange(from: string, to: string): 'renamed' | 'moved' {
	return parentFolder(from) === parentFolder(to) ? 'renamed' : 'moved';
}

/**
 * Records a folder operation, in its own transaction: in the audit log for a team space, and
 * in the owner's activity for any other notebook, also when someone else made the change.
 */
export async function recordFolderChange(
	tx: Pick<typeof db, 'select' | 'insert'>,
	scope: Scope,
	kind: FolderChangeKind,
	path: string,
	previousPath: string | null = null
): Promise<void> {
	if (isTeamOwnerId(scope.userId)) {
		await recordTeamFolderChange(tx, scope, kind, path, previousPath);
		return;
	}
	await tx.insert(folderChange).values({
		ownerId: scope.userId,
		actorId: scope.actorId ?? scope.userId,
		connectionId: scope.connectionId,
		kind,
		path,
		previousPath
	});
}

/** How many changes one list of the activity view shows. */
export const RECENT_CHANGES = 10;

/** The newest changes to the folders of an owner that match, with whether the owner made them. */
const newest = (ownerId: string, since: Date, by: SQL | undefined): Promise<FolderChange[]> =>
	db
		.select({
			id: folderChange.id,
			kind: folderChange.kind,
			path: folderChange.path,
			previousPath: folderChange.previousPath,
			createdAt: folderChange.createdAt,
			byYou: sql<boolean>`${folderChange.actorId} is not distinct from ${ownerId}`
		})
		.from(folderChange)
		.leftJoin(connection, eq(connection.id, folderChange.connectionId))
		.where(and(eq(folderChange.ownerId, ownerId), gte(folderChange.createdAt, since), by))
		.orderBy(desc(folderChange.createdAt), desc(folderChange.id))
		.limit(RECENT_CHANGES);

/** The latest changes a connection made to the folders of the person's own notebook. */
export const folderChangesBy = (ownerId: string, connectionId: string, since: Date) =>
	newest(ownerId, since, eq(folderChange.connectionId, connectionId));

/**
 * The latest changes to the folders of the person's own notebook that none of their connections
 * made: their own on the site, and those of other people, whose names and connections stay
 * theirs (decision 0046).
 */
export const otherFolderChanges = (ownerId: string, since: Date) =>
	newest(ownerId, since, or(isNull(folderChange.connectionId), ne(connection.userId, ownerId)));
