import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	connection,
	connectionChange,
	connectionFolder,
	folder,
	share,
	oauthClient,
	oauthRefreshToken,
	team,
	teamMember
} from '#lib/server/db/schema.ts';
import { siteMountPath } from '#lib/notes/mount-path.ts';
import type { SharedKind } from '#lib/notes/shared-folder.ts';
import type { Scope } from '#lib/server/notes/scope.ts';
import { assertCanAddAssistant } from '#lib/server/plans/plans.ts';
import { listMounts } from '#lib/server/sharing/sharing.ts';

export type Connection = typeof connection.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type FolderChoice = string[] | 'all';

export interface NewOAuthConnection {
	userId: string;
	sessionId: string;
	clientId: string;
	name: string;
	access: 'read' | 'write';
	folderIds: FolderChoice;
	/** Active connections this one replaces: they count as gone for the plan's limit, and `revokeConnections` revokes them once the client has its code. */
	replaceIds?: string[];
}

export class InvalidScopeError extends Error {}

/** Prefix of API tokens, so they are recognisable in logs and secret scanners. */
export const API_TOKEN_PREFIX = 'nbk_';

/** How often the last-use time is written, at most. */
const LAST_USED_RESOLUTION_MS = 60_000;

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

async function attachFolders(
	tx: Tx,
	userId: string,
	connectionId: string,
	folderIds: FolderChoice
): Promise<void> {
	if (folderIds === 'all') return;
	const wanted = [...new Set(folderIds)];
	// Own folders that are not private, folders someone shared with this person, or their team space.
	const teamFolders = tx
		.select({ id: team.folderId })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.where(eq(teamMember.userId, userId));
	const owned = wanted.length
		? await tx
				.select({ id: folder.id })
				.from(folder)
				.leftJoin(
					share,
					and(
						eq(share.folderId, folder.id),
						eq(share.granteeId, userId),
						eq(share.status, 'accepted')
					)
				)
				.where(
					and(
						eq(folder.isPrivate, false),
						inArray(folder.id, wanted),
						or(eq(folder.ownerId, userId), isNotNull(share.id), inArray(folder.id, teamFolders))
					)
				)
		: [];
	if (owned.length === 0 || owned.length !== wanted.length) {
		throw new InvalidScopeError('Unknown or private folder in connection scope');
	}
	await tx.insert(connectionFolder).values(owned.map((f) => ({ connectionId, folderId: f.id })));
}

async function revokeIn(tx: Tx, userId: string, ids: string[]): Promise<void> {
	if (ids.length === 0) return;
	const now = new Date();
	const revoked = await tx
		.update(connection)
		.set({ status: 'revoked', revokedAt: now, pendingSessionId: null, updatedAt: now })
		.where(and(eq(connection.userId, userId), inArray(connection.id, ids)))
		.returning({ id: connection.id });
	if (revoked.length === 0) return;
	// Refresh tokens carry the connection as their consent reference.
	await tx
		.update(oauthRefreshToken)
		.set({ revoked: now })
		.where(
			and(
				inArray(
					oauthRefreshToken.referenceId,
					revoked.map((r) => r.id)
				),
				isNull(oauthRefreshToken.revoked)
			)
		);
}

/** Records the scope chosen on the connect page, before the client gets its code. */
export async function createPendingOAuthConnection(input: NewOAuthConnection): Promise<Connection> {
	await assertCanAddAssistant(input.userId, input.replaceIds?.length ?? 0);
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(connection)
			.values({
				userId: input.userId,
				name: input.name,
				kind: 'oauth',
				access: input.access,
				allFolders: input.folderIds === 'all',
				status: 'pending',
				clientId: input.clientId,
				pendingSessionId: input.sessionId
			})
			.returning();
		await attachFolders(tx, input.userId, row.id, input.folderIds);
		return row;
	});
}

/** Removes a connection that is still pending: its client never got a code. */
export async function discardPendingConnection(
	userId: string,
	connectionId: string
): Promise<void> {
	await db
		.delete(connection)
		.where(
			and(
				eq(connection.userId, userId),
				eq(connection.id, connectionId),
				eq(connection.status, 'pending')
			)
		);
}

export async function pendingConnectionForSession(
	sessionId: string
): Promise<Connection | undefined> {
	const [row] = await db
		.select()
		.from(connection)
		.where(and(eq(connection.pendingSessionId, sessionId), eq(connection.status, 'pending')))
		.orderBy(desc(connection.createdAt))
		.limit(1);
	return row;
}

/**
 * Active OAuth connections of the same client: the same registered client id (for a client
 * ID metadata document, its URL). The client's name is never enough: any dynamic
 * registration chooses its own, so a stranger's client could otherwise offer to replace,
 * and so revoke, a connection of another app.
 */
export async function connectionsOfSameApp(
	userId: string,
	clientId: string
): Promise<{ id: string; name: string }[]> {
	return db
		.select({ id: connection.id, name: connection.name })
		.from(connection)
		.where(
			and(
				eq(connection.userId, userId),
				eq(connection.kind, 'oauth'),
				eq(connection.status, 'active'),
				eq(connection.clientId, clientId)
			)
		)
		.orderBy(desc(connection.createdAt));
}

/** The scope of a request with this connection, whose use it records. Null when it was revoked meanwhile. */
export async function scopeFromRow(row: Connection): Promise<Scope | null> {
	const now = Date.now();
	const touch: Partial<Connection> = {};
	if (!row.lastUsedAt || now - row.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
		touch.lastUsedAt = new Date(now);
	}
	if (row.status === 'pending') Object.assign(touch, { status: 'active', pendingSessionId: null });
	if (Object.keys(touch).length) {
		// Only a pending row becomes active: one revoked meanwhile stays revoked.
		await db
			.update(connection)
			.set(touch)
			.where(
				and(
					eq(connection.id, row.id),
					row.status === 'pending' ? eq(connection.status, 'pending') : undefined
				)
			);
	}
	return connectionScope(row.id);
}

/**
 * The scope of a connection as the database has it now. Its access, its "all folders" choice and
 * its folders come from one statement, one snapshot, so an edit in place (editConnection) is seen
 * whole or not at all. Null when the connection is revoked or gone.
 */
export async function connectionScope(
	connectionId: string,
	q: Tx | typeof db = db
): Promise<Scope | null> {
	const rows = await q
		.select({
			userId: connection.userId,
			createdAt: connection.createdAt,
			access: connection.access,
			allFolders: connection.allFolders,
			status: connection.status,
			folderId: folder.id,
			folderPath: folder.path,
			folderOwnerId: folder.ownerId
		})
		.from(connection)
		.leftJoin(connectionFolder, eq(connectionFolder.connectionId, connection.id))
		// A folder made private after the connection was created drops out of its scope.
		.leftJoin(folder, and(eq(folder.id, connectionFolder.folderId), eq(folder.isPrivate, false)))
		.where(eq(connection.id, connectionId));
	if (rows.length === 0 || rows[0].status === 'revoked') return null;

	const { userId, createdAt, access, allFolders } = rows[0];
	let folderPaths: string[] | null = null;
	let sharedFolderIds: string[] | undefined;
	if (!allFolders) {
		const listed = rows.filter((r) => r.folderId !== null);
		folderPaths = listed.filter((r) => r.folderOwnerId === userId).map((r) => r.folderPath!);
		sharedFolderIds = listed.filter((r) => r.folderOwnerId !== userId).map((r) => r.folderId!);
	}
	return {
		userId,
		connectionId,
		canWrite: access === 'write',
		folderPaths,
		sharedFolderIds,
		hiddenFolderIds: await hiddenTeamFolders(q, { userId, createdAt }),
		agent: true
	};
}

/**
 * Team spaces a connection no longer sees: a team admin revoked the person's connections, and
 * those made until then lose the space. An edit keeps the connection, so it keeps this too.
 */
async function hiddenTeamFolders(
	q: Tx | typeof db,
	row: Pick<Connection, 'userId' | 'createdAt'>
): Promise<string[]> {
	const hidden = await q
		.select({ id: team.folderId })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.where(
			and(eq(teamMember.userId, row.userId), gte(teamMember.connectionsRevokedAt, row.createdAt))
		);
	return hidden.map((h) => h.id);
}

/**
 * Resolves the scope of a request made with a token bound to `connectionId` and issued
 * to `clientId`. Returns null when the connection is unknown, revoked, or belongs to
 * another client (two authorizations finishing at once in one browser session).
 */
export async function scopeForConnection(
	connectionId: string,
	clientId: string
): Promise<Scope | null> {
	const [row] = await db
		.select()
		.from(connection)
		.where(
			and(
				eq(connection.id, connectionId),
				eq(connection.kind, 'oauth'),
				ne(connection.status, 'revoked')
			)
		)
		.limit(1);
	if (!row || row.clientId !== clientId) return null;
	return scopeFromRow(row);
}

/** Resolves the scope of an API token, or null when it is unknown or revoked. */
export async function scopeForApiToken(token: string): Promise<Scope | null> {
	if (!token.startsWith(API_TOKEN_PREFIX)) return null;
	const [row] = await db
		.select()
		.from(connection)
		.where(
			and(
				eq(connection.tokenHash, hashToken(token)),
				eq(connection.kind, 'api_token'),
				eq(connection.status, 'active')
			)
		)
		.limit(1);
	return row ? scopeFromRow(row) : null;
}

export interface NewApiToken {
	userId: string;
	name: string;
	access: 'read' | 'write';
	folderIds: FolderChoice;
}

/** Creates an API token. The token is returned once and only its hash is stored. */
export async function createApiToken(
	input: NewApiToken
): Promise<{ connection: Connection; token: string }> {
	await assertCanAddAssistant(input.userId);
	const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
	const row = await db.transaction(async (tx) => {
		const [created] = await tx
			.insert(connection)
			.values({
				userId: input.userId,
				name: input.name,
				kind: 'api_token',
				access: input.access,
				allFolders: input.folderIds === 'all',
				status: 'active',
				tokenHash: hashToken(token),
				tokenHint: token.slice(-4)
			})
			.returning();
		await attachFolders(tx, input.userId, created.id, input.folderIds);
		return created;
	});
	return { connection: row, token };
}

/** The edit adds access and the person's sign-in is not recent: nothing changed. */
export class RecentSignInRequired extends Error {}

/** The connection is not one of the person's active connections (revoked, or never theirs). */
export class ConnectionGone extends Error {}

export interface ConnectionEdit {
	userId: string;
	connectionId: string;
	access: 'read' | 'write';
	folderIds: FolderChoice;
	/** The person signed in within the last few minutes; needed to add access. */
	recentSignIn: boolean;
}

/** What an edit changed, by folder id; nothing when the choice was the one in force. */
export interface ScopeChange {
	access: 'read' | 'write' | null;
	allFolders: boolean | null;
	foldersAdded: string[];
	foldersRemoved: string[];
	/** It gave the connection more than it had: write access, or more folders. */
	addsAccess: boolean;
}

/**
 * Changes the access and the folders of an active connection or API token in place, logged for
 * the person's activity view. The scope is read from the database on every request, so the
 * change applies at the next request with the same token. Adding access needs a recent sign-in;
 * removing it does not. An edit is not a new connection, so no plan limit applies.
 */
export async function editConnection(input: ConnectionEdit): Promise<ScopeChange> {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select()
			.from(connection)
			.where(
				and(
					eq(connection.id, input.connectionId),
					eq(connection.userId, input.userId),
					eq(connection.status, 'active')
				)
			)
			// Not `update`: a folder delete by this connection refers to the row in its versions while
			// it holds a folder this edit needs.
			.for('no key update');
		if (!row) throw new ConnectionGone('Connection not found or revoked');

		const before = row.allFolders
			? []
			: (
					await tx
						.select({ id: connectionFolder.folderId })
						.from(connectionFolder)
						.where(eq(connectionFolder.connectionId, row.id))
				).map((r) => r.id);
		const allFolders = input.folderIds === 'all';
		const after = input.folderIds === 'all' ? [] : [...new Set(input.folderIds)];
		// From all folders to some, the chosen ones are listed as added, but that narrows access.
		const someToSome = !row.allFolders && !allFolders;
		const foldersAdded = row.allFolders ? after : after.filter((id) => !before.includes(id));
		const foldersRemoved = someToSome ? before.filter((id) => !after.includes(id)) : [];
		const change: ScopeChange = {
			access: input.access === row.access ? null : input.access,
			allFolders: allFolders === row.allFolders ? null : allFolders,
			foldersAdded,
			foldersRemoved,
			addsAccess: false
		};
		change.addsAccess =
			change.access === 'write' ||
			change.allFolders === true ||
			(someToSome && foldersAdded.length > 0);

		const changed =
			change.access !== null ||
			change.allFolders !== null ||
			change.foldersAdded.length > 0 ||
			change.foldersRemoved.length > 0;
		if (!changed) return change;
		if (change.addsAccess && !input.recentSignIn) {
			throw new RecentSignInRequired('Adding access needs a recent sign-in');
		}

		// A team admin's cut stays: an edit never gives a connection its team space back.
		const hidden = new Set(await hiddenTeamFolders(tx, row));
		if (after.some((id) => hidden.has(id))) {
			throw new InvalidScopeError('Folder hidden from this connection');
		}
		// The folders before the rows that link them, as a folder delete takes them. One that a
		// delete took meanwhile is then unknown to `attachFolders`.
		await tx
			.select({ id: folder.id })
			.from(folder)
			.where(inArray(folder.id, [...before, ...after]))
			.orderBy(asc(folder.path))
			.for('key share');
		await tx.delete(connectionFolder).where(eq(connectionFolder.connectionId, row.id));
		await attachFolders(tx, input.userId, row.id, input.folderIds);
		await tx
			.update(connection)
			.set({ access: input.access, allFolders, updatedAt: new Date() })
			.where(eq(connection.id, row.id));
		await tx.insert(connectionChange).values({
			connectionId: row.id,
			access: change.access,
			allFolders: change.allFolders,
			foldersAdded: change.foldersAdded,
			foldersRemoved: change.foldersRemoved
		});
		return change;
	});
}

/** A folder a connection is limited to, as its card shows it. `kind` is null for an own folder. */
export interface ChosenFolder {
	path: string;
	kind: SharedKind | null;
}

export interface ConnectionSummary {
	id: string;
	name: string;
	kind: 'oauth' | 'api_token';
	status: 'pending' | 'active' | 'revoked';
	access: 'read' | 'write';
	clientName: string | null;
	/**
	 * The chosen folders by the paths the person sees (a shared folder at its place, or a team
	 * space, each with its kind), with one null last when any of them is no longer theirs to see;
	 * null with all folders.
	 */
	folders: (ChosenFolder | null)[] | null;
	/** The chosen folders by id, for the edit form; empty with all folders. */
	folderIds: string[];
	/** Team spaces this connection no longer sees, left out of its edit form. */
	hiddenFolderIds: string[];
	tokenHint: string | null;
	createdAt: Date;
	lastUsedAt: Date | null;
	revokedAt: Date | null;
}

/** Connections for the settings page: active ones, and those revoked in the last 30 days. */
export async function listConnections(userId: string): Promise<ConnectionSummary[]> {
	const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
	const rows = await db
		.select({ c: connection, clientName: oauthClient.name })
		.from(connection)
		.leftJoin(oauthClient, eq(oauthClient.clientId, connection.clientId))
		.where(eq(connection.userId, userId))
		.orderBy(desc(connection.createdAt));
	const shown = rows.filter(
		({ c }) =>
			c.status === 'active' || (c.status === 'revoked' && c.revokedAt && c.revokedAt > since)
	);
	const ids = shown.filter(({ c }) => !c.allFolders).map(({ c }) => c.id);
	const folderRows = ids.length
		? await db
				.select({
					connectionId: connectionFolder.connectionId,
					id: folder.id,
					ownerId: folder.ownerId,
					path: folder.path
				})
				.from(connectionFolder)
				.innerJoin(folder, eq(folder.id, connectionFolder.folderId))
				.where(inArray(connectionFolder.connectionId, ids))
		: [];
	const mounts = folderRows.some((f) => f.ownerId !== userId) ? await listMounts(userId) : [];
	const shownAs = (f: (typeof folderRows)[number]): ChosenFolder | null => {
		if (f.ownerId === userId) return { path: f.path, kind: null };
		const mount = mounts.find((m) => m.folderId === f.id);
		return mount ? { path: siteMountPath(mount), kind: mount.kind } : null;
	};
	const chosenBy = (connectionId: string): (ChosenFolder | null)[] => {
		const chosen = folderRows.filter((f) => f.connectionId === connectionId).map(shownAs);
		const seen = chosen
			.filter((folder) => folder !== null)
			.sort((a, b) => (a.path < b.path ? -1 : 1));
		return seen.length < chosen.length ? [...seen, null] : seen;
	};
	const cuts = await db
		.select({ id: team.folderId, at: teamMember.connectionsRevokedAt })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.where(and(eq(teamMember.userId, userId), isNotNull(teamMember.connectionsRevokedAt)));
	return shown.map(({ c, clientName }) => ({
		id: c.id,
		name: c.name,
		kind: c.kind,
		status: c.status,
		access: c.access,
		clientName,
		folders: c.allFolders ? null : chosenBy(c.id),
		folderIds: c.allFolders
			? []
			: folderRows.filter((f) => f.connectionId === c.id).map((f) => f.id),
		hiddenFolderIds: cuts.filter((t) => t.at && t.at >= c.createdAt).map((t) => t.id),
		tokenHint: c.tokenHint,
		createdAt: c.createdAt,
		lastUsedAt: c.lastUsedAt,
		revokedAt: c.revokedAt
	}));
}

/** An active connection or token that sees only some folders, and the ones it was given. */
export interface LimitedConnection {
	name: string;
	/** Of the person's own notebook. */
	folderPaths: string[];
	/** Shared with the person, or their team space, by the id of the owner's folder. */
	sharedFolderIds: string[];
}

/** The person's active connections that are limited to some folders, by name. */
export async function limitedConnections(userId: string): Promise<LimitedConnection[]> {
	const rows = await db
		.select({
			id: connection.id,
			name: connection.name,
			folderId: folder.id,
			ownerId: folder.ownerId,
			path: folder.path
		})
		.from(connection)
		.leftJoin(connectionFolder, eq(connectionFolder.connectionId, connection.id))
		// As in `connectionScope`: a folder made private after the choice is out of it.
		.leftJoin(folder, and(eq(folder.id, connectionFolder.folderId), eq(folder.isPrivate, false)))
		.where(
			and(
				eq(connection.userId, userId),
				eq(connection.status, 'active'),
				eq(connection.allFolders, false)
			)
		)
		.orderBy(asc(connection.name), asc(connection.createdAt), asc(connection.id));
	const found = new Map<string, LimitedConnection>();
	for (const row of rows) {
		const limited = found.get(row.id) ?? { name: row.name, folderPaths: [], sharedFolderIds: [] };
		found.set(row.id, limited);
		if (row.folderId === null || row.path === null) continue;
		if (row.ownerId === userId) limited.folderPaths.push(row.path);
		else limited.sharedFolderIds.push(row.folderId);
	}
	return [...found.values()];
}

/**
 * Revokes every connection and API token of a person that is not revoked yet, inside the
 * caller's transaction. Returns how many.
 */
export async function revokeAllConnectionsIn(tx: Tx, userId: string): Promise<number> {
	const rows = await tx
		.select({ id: connection.id })
		.from(connection)
		.where(and(eq(connection.userId, userId), ne(connection.status, 'revoked')));
	await revokeIn(
		tx,
		userId,
		rows.map((r) => r.id)
	);
	return rows.length;
}

export async function revokeConnection(userId: string, connectionId: string): Promise<void> {
	await revokeConnections(userId, [connectionId]);
}

/** Revokes several connections of one person, and their refresh tokens, in one transaction. */
export async function revokeConnections(userId: string, connectionIds: string[]): Promise<void> {
	await db.transaction((tx) => revokeIn(tx, userId, connectionIds));
}

/**
 * Revokes every connection made through one OAuth client, whoever made it: a manual client
 * can carry the connections of several people (an organisation's assistant). Returns how
 * many were revoked.
 */
export async function revokeConnectionsOfClient(clientId: string): Promise<number> {
	return db.transaction(async (tx) => {
		const rows = await tx
			.select({ id: connection.id, userId: connection.userId })
			.from(connection)
			.where(
				and(
					eq(connection.clientId, clientId),
					eq(connection.kind, 'oauth'),
					ne(connection.status, 'revoked')
				)
			);
		for (const userId of new Set(rows.map((r) => r.userId))) {
			const own = rows.filter((r) => r.userId === userId).map((r) => r.id);
			await revokeIn(tx, userId, own);
		}
		return rows.length;
	});
}
