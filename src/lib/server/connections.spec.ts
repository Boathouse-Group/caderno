import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../tests/helpers/users';
import { shareAccepted } from '../../../tests/helpers/sharing';
import { db } from './db/index';
import {
	connection,
	connectionChange,
	connectionFolder,
	note,
	oauthClient,
	share,
	user
} from './db/schema';
import {
	API_TOKEN_PREFIX,
	ConnectionGone,
	connectionsOfSameApp,
	createApiToken,
	createPendingOAuthConnection,
	editConnection,
	InvalidScopeError,
	listConnections,
	RecentSignInRequired,
	revokeConnection,
	scopeForApiToken,
	scopeForConnection,
	scopeFromRow
} from './connections';
import { buildMcpServer } from './mcp/server';
import { listActivity } from './notes/history';
import { siteScope } from './notes/scope';
import * as notes from './notes/service';
import { setPlansConfigForTests } from './plans/config';
import { LimitError } from './plans/plans';
import { mountsForScope, revokeShare } from './sharing/sharing';
import { listSkills } from './skills/skills';
import { createTeam } from './teams/teams';

let userId: string;

beforeEach(async () => {
	userId = await createUser();
	const site = siteScope(userId);
	await notes.writeNote(site, 'Work/plan.md', 'work');
	await notes.writeNote(site, 'Home/list.md', 'home');
});

async function folderId(path: string): Promise<string> {
	const [id] = await notes.folderIdsByPath(userId, [path]);
	return id;
}

describe('API tokens', () => {
	it('creates a token whose scope the MCP endpoint can resolve, and shows it only once', async () => {
		const { token, connection } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: [await folderId('Work')]
		});
		expect(token.startsWith(API_TOKEN_PREFIX)).toBe(true);
		expect(connection.tokenHash).not.toContain(token);
		expect(connection.tokenHint).toBe(token.slice(-4));

		const scope = await scopeForApiToken(token);
		expect(scope).toMatchObject({ userId, canWrite: false, folderPaths: ['Work'], agent: true });
		expect(await scopeForApiToken(`${token}x`)).toBeNull();
		expect(await scopeForApiToken('not-a-token')).toBeNull();
	});

	it('stops working once revoked', async () => {
		const { token, connection } = await createApiToken({
			userId,
			name: 'Script',
			access: 'write',
			folderIds: 'all'
		});
		await revokeConnection(userId, connection.id);
		expect(await scopeForApiToken(token)).toBeNull();
		const listed = await listConnections(userId);
		expect(listed.find((c) => c.id === connection.id)?.status).toBe('revoked');
	});

	it('drops a folder from the scope when it becomes private', async () => {
		const { token } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: [await folderId('Work'), await folderId('Home')]
		});
		await notes.setFolderFlags(userId, 'Home', { isPrivate: true });
		expect((await scopeForApiToken(token))?.folderPaths).toEqual(['Work']);
	});

	it('reads access and folders together, and a scope with no folder left sees none', async () => {
		const { token } = await createApiToken({
			userId,
			name: 'Script',
			access: 'write',
			folderIds: [await folderId('Home')]
		});
		expect(await scopeForApiToken(token)).toMatchObject({ canWrite: true, folderPaths: ['Home'] });
		await notes.setFolderFlags(userId, 'Home', { isPrivate: true });
		expect(await scopeForApiToken(token)).toMatchObject({ canWrite: true, folderPaths: [] });
	});

	it('refuses private, unknown and foreign folders', async () => {
		await notes.setFolderFlags(userId, 'Home', { isPrivate: true });
		const other = await createUser();
		await notes.writeNote(siteScope(other), 'Theirs/x.md', 'x');
		const [foreign] = await notes.folderIdsByPath(other, ['Theirs']);
		for (const id of [await folderId('Home'), foreign, crypto.randomUUID()]) {
			await expect(
				createApiToken({ userId, name: 'x', access: 'read', folderIds: [id] })
			).rejects.toBeInstanceOf(InvalidScopeError);
		}
	});

	it('lists connections with their folders, and never another user’s', async () => {
		await createApiToken({
			userId,
			name: 'Mine',
			access: 'read',
			folderIds: [await folderId('Work')]
		});
		const other = await createUser();
		await createApiToken({ userId: other, name: 'Theirs', access: 'read', folderIds: 'all' });
		const listed = await listConnections(userId);
		expect(listed.map((c) => [c.name, c.folders])).toEqual([
			['Mine', [{ path: 'Work', kind: null }]]
		]);
		await revokeConnection(userId, (await listConnections(other))[0].id);
		expect((await listConnections(other))[0].status).toBe('active');
	});
});

describe('the folders of a listed connection', () => {
	const emailOf = async (id: string) =>
		(await db.select({ email: user.email }).from(user).where(eq(user.id, id)))[0].email;

	/** A folder of someone else, shared with the person and accepted. */
	async function shared(path: string) {
		const ownerId = await createUser();
		await notes.writeNote(siteScope(ownerId), `${path}/a.md`, 'a');
		const [id] = await notes.folderIdsByPath(ownerId, [path]);
		const made = await shareAccepted({
			ownerId,
			folderId: id,
			email: await emailOf(userId),
			access: 'read'
		});
		return { ownerId, id, path, shareId: made.share.id };
	}

	const chosen = (folderIds: string[]) =>
		createApiToken({ userId, name: 'x', access: 'read', folderIds });
	const listed = async () => (await listConnections(userId))[0].folders;
	const own = (path: string) => ({ path, kind: null });
	const someone = (path: string, kind: 'share' | 'team' = 'share') => ({ path, kind });

	it('has the paths the person sees, for own folders, a share and the team space', async () => {
		const { id } = await shared('Quimera/Zarolho/Obra');
		await createTeam({ creatorId: userId, name: 'Oficina', trial: true });
		const space = (await mountsForScope(siteScope(userId))).find((m) => m.kind === 'team')!;
		await notes.writeNote(siteScope(userId), 'Work/Deep/a.md', 'a');
		await chosen([id, space.folderId, await folderId('Work/Deep'), await folderId('Home')]);
		const others = [someone('@Oficina', 'team'), own('Home'), own('Work/Deep')];
		expect(await listed()).toEqual([someone('@Obra'), ...others]);
		// The recipient's own name for the share, when it has another one.
		await db.update(share).set({ mountName: 'Casa' }).where(eq(share.folderId, id));
		expect(await listed()).toEqual([someone('@Casa'), ...others]);
	});

	it('keeps the path of an own folder that is private now', async () => {
		await chosen([await folderId('Work'), await folderId('Home')]);
		await notes.setFolderFlags(userId, 'Home', { isPrivate: true });
		expect(await listed()).toEqual([own('Home'), own('Work')]);
	});

	it('has one null for the folders the person no longer sees', async () => {
		const first = await shared('Quimera/Obra');
		const second = await shared('Quimera/Casa');
		await chosen([first.id, second.id, await folderId('Work')]);
		for (const s of [first, second]) {
			await notes.setFolderFlags(s.ownerId, s.path, { isPrivate: true });
		}
		expect(await listed()).toEqual([own('Work'), null]);
	});

	it('has no entry for a folder that is no longer shared', async () => {
		const { id, ownerId, shareId } = await shared('Quimera/Obra');
		await chosen([id, await folderId('Work')]);
		await revokeShare(ownerId, shareId);
		expect(await listed()).toEqual([own('Work')]);
	});
});

describe('replacing a connection of the same app', () => {
	it('matches the registered client, never a client that only took the same name', async () => {
		const register = async (clientId: string) => {
			await db.insert(oauthClient).values({
				id: clientId,
				clientId,
				name: 'Claude',
				redirectUris: ['https://claude.example/callback']
			});
		};
		const real = `real-${randomUUID()}`;
		const impostor = `impostor-${randomUUID()}`;
		const cimd = `https://claude.example/${randomUUID()}/client.json`;
		await register(real);
		await register(impostor);
		await register(cimd);
		const [existing] = await db
			.insert(connection)
			.values({
				userId,
				name: 'Claude',
				kind: 'oauth',
				access: 'write',
				allFolders: true,
				status: 'active',
				clientId: real
			})
			.returning();
		expect((await connectionsOfSameApp(userId, real)).map((c) => c.id)).toEqual([existing.id]);
		expect(await connectionsOfSameApp(userId, impostor)).toEqual([]);
		expect(await connectionsOfSameApp(userId, cimd)).toEqual([]);
	});
});

describe('a pending connection', () => {
	const pending = async () => {
		const clientId = `client-${randomUUID()}`;
		await db.insert(oauthClient).values({
			id: clientId,
			clientId,
			name: 'Claude',
			redirectUris: ['https://claude.example/callback']
		});
		const row = await createPendingOAuthConnection({
			userId,
			name: 'Claude',
			access: 'read',
			folderIds: 'all',
			clientId,
			sessionId: randomUUID()
		});
		return { row, clientId };
	};
	const statusOf = async (id: string) =>
		(await db.select({ s: connection.status }).from(connection).where(eq(connection.id, id)))[0].s;

	it('becomes active when its first request resolves the scope', async () => {
		const { row, clientId } = await pending();
		expect(await scopeForConnection(row.id, clientId)).toMatchObject({
			userId,
			connectionId: row.id
		});
		expect(await statusOf(row.id)).toBe('active');
	});

	it('stays revoked when it was revoked after the request read it', async () => {
		const { row } = await pending();
		await revokeConnection(userId, row.id);
		expect(await scopeFromRow(row)).toBeNull();
		expect(await statusOf(row.id)).toBe('revoked');
	});
});

/** One MCP request made with an API token, built as `/mcp` builds it: a scope read now. */
async function withToken<T>(token: string, run: (client: Client) => Promise<T>): Promise<T> {
	const scope = await scopeForApiToken(token);
	if (!scope) throw new Error('token refused');
	const [skills, mounts] = await Promise.all([listSkills(scope), mountsForScope(scope)]);
	const server = buildMcpServer(scope, skills, mounts);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'edit-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return await run(client);
	} finally {
		await client.close();
		await server.close();
	}
}

function callWithToken(token: string, name: string, args: Record<string, unknown>) {
	return withToken(token, async (client) => {
		const result = (await client.callTool({ name, arguments: args })) as {
			isError?: boolean;
			content: { type: string; text?: string }[];
		};
		return { isError: Boolean(result.isError), text: result.content.map((c) => c.text).join('') };
	});
}

function toolsWithToken(token: string) {
	return withToken(token, async (client) => (await client.listTools()).tools.map((t) => t.name));
}

describe('editing a connection', () => {
	async function oauthConnection(access: 'read' | 'write', folderIds: string[] | 'all') {
		const clientId = `client-${randomUUID()}`;
		const [row] = await db
			.insert(connection)
			.values({
				userId,
				name: 'Claude',
				kind: 'oauth',
				access,
				allFolders: folderIds === 'all',
				status: 'active',
				clientId
			})
			.returning();
		if (folderIds !== 'all') {
			await db
				.insert(connectionFolder)
				.values(folderIds.map((folderId) => ({ connectionId: row.id, folderId })));
		}
		return { id: row.id, clientId };
	}

	const changesOf = (connectionId: string) =>
		db.select().from(connectionChange).where(eq(connectionChange.connectionId, connectionId));

	it('applies at the next request with the same token: OAuth', async () => {
		const work = await folderId('Work');
		const home = await folderId('Home');
		const { id, clientId } = await oauthConnection('read', [work]);
		// The token's claims name only the connection (cid) and the client (azp).
		const before = (await scopeForConnection(id, clientId))!;
		expect(before).toMatchObject({ canWrite: false, folderPaths: ['Work'] });

		const change = await editConnection({
			userId,
			connectionId: id,
			access: 'write',
			folderIds: [work, home],
			recentSignIn: true
		});
		expect(change).toMatchObject({ access: 'write', foldersAdded: [home], addsAccess: true });
		const after = (await scopeForConnection(id, clientId))!;
		expect(after.canWrite).toBe(true);
		expect(after.folderPaths?.sort()).toEqual(['Home', 'Work']);
	});

	it('applies at the next request with the same token: API token, every tool', async () => {
		const work = await folderId('Work');
		const home = await folderId('Home');
		const { token, connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'write',
			folderIds: [work, home]
		});
		expect((await callWithToken(token, 'read_note', { path: 'Home/list.md' })).isError).toBe(false);

		await editConnection({
			userId,
			connectionId: made.id,
			access: 'write',
			folderIds: [work],
			recentSignIn: false
		});
		const read = await callWithToken(token, 'read_note', { path: 'Home/list.md' });
		expect(read.isError).toBe(true);
		const listed = await callWithToken(token, 'list_folders', {});
		expect(listed.text).toContain('Work');
		expect(listed.text).not.toContain('Home');
		const notesListed = await callWithToken(token, 'list_notes', {});
		expect(notesListed.text).not.toContain('Home/list.md');
		const found = await callWithToken(token, 'search_notes', { query: 'home' });
		expect(found.text).not.toContain('Home/list.md');
		const written = await callWithToken(token, 'write_note', {
			path: 'Home/new.md',
			content: 'x'
		});
		expect(written.isError).toBe(true);
		expect((await callWithToken(token, 'read_note', { path: 'Work/plan.md' })).isError).toBe(false);

		// Write to read only: the write tools are gone at the next request.
		await editConnection({
			userId,
			connectionId: made.id,
			access: 'read',
			folderIds: [work],
			recentSignIn: false
		});
		expect(await toolsWithToken(token)).not.toContain('write_note');
		await expect(
			callWithToken(token, 'write_note', { path: 'Work/x.md', content: 'x' })
		).rejects.toThrow('Tool write_note not found');
	});

	it('needs a recent sign-in to add access, and none to remove it', async () => {
		const work = await folderId('Work');
		const home = await folderId('Home');
		const { connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: [work]
		});
		const edit = { userId, connectionId: made.id, recentSignIn: false };
		for (const more of [
			{ access: 'write' as const, folderIds: [work] },
			{ access: 'read' as const, folderIds: [work, home] },
			{ access: 'read' as const, folderIds: 'all' as const }
		]) {
			await expect(editConnection({ ...edit, ...more })).rejects.toBeInstanceOf(
				RecentSignInRequired
			);
		}
		// Nothing changed and nothing was logged.
		expect((await listConnections(userId))[0]).toMatchObject({
			access: 'read',
			folderIds: [work]
		});
		expect(await changesOf(made.id)).toEqual([]);

		// Swapping one folder for another adds one: it needs the sign-in too.
		await expect(
			editConnection({ ...edit, access: 'read', folderIds: [home] })
		).rejects.toBeInstanceOf(RecentSignInRequired);
		await editConnection({ ...edit, recentSignIn: true, access: 'write', folderIds: 'all' });
		// From all folders to some, and from write to read: both narrow it.
		const narrowed = await editConnection({ ...edit, access: 'read', folderIds: [home] });
		expect(narrowed).toMatchObject({
			access: 'read',
			allFolders: false,
			foldersAdded: [home],
			addsAccess: false
		});
	});

	it('logs what changed by folder id, and nothing for an edit that changes nothing', async () => {
		const work = await folderId('Work');
		const home = await folderId('Home');
		const { connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: [work, home]
		});
		const edit = { userId, connectionId: made.id, recentSignIn: false };
		await editConnection({ ...edit, access: 'read', folderIds: [home, work] });
		expect(await changesOf(made.id)).toEqual([]);
		await editConnection({ ...edit, access: 'read', folderIds: [work] });
		const [row] = await changesOf(made.id);
		expect(row).toMatchObject({
			access: null,
			allFolders: null,
			foldersAdded: [],
			foldersRemoved: [home]
		});
		const [activity] = (await listActivity(userId)).filter((c) => c.id === made.id);
		expect(activity.changes).toHaveLength(1);
		expect(JSON.stringify(activity.changes)).not.toContain('Home');
	});

	it('refuses a revoked or another person’s connection, and a folder deleted while chosen', async () => {
		const work = await folderId('Work');
		const { connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: 'all'
		});
		const other = await createUser();
		await expect(
			editConnection({
				userId: other,
				connectionId: made.id,
				access: 'read',
				folderIds: 'all',
				recentSignIn: true
			})
		).rejects.toBeInstanceOf(ConnectionGone);

		await notes.setFolderFlags(userId, 'Work', { isPrivate: true });
		await expect(
			editConnection({
				userId,
				connectionId: made.id,
				access: 'read',
				folderIds: [work],
				recentSignIn: true
			})
		).rejects.toBeInstanceOf(InvalidScopeError);
		await expect(
			editConnection({
				userId,
				connectionId: made.id,
				access: 'read',
				folderIds: [randomUUID()],
				recentSignIn: true
			})
		).rejects.toBeInstanceOf(InvalidScopeError);

		await revokeConnection(userId, made.id);
		await expect(
			editConnection({
				userId,
				connectionId: made.id,
				access: 'write',
				folderIds: 'all',
				recentSignIn: true
			})
		).rejects.toBeInstanceOf(ConnectionGone);
	});

	/*
	 * The delete stops on a note the test holds, with its folder locked; the edit then stops on
	 * that folder, and the delete goes on.
	 */
	it.each([
		['all folders', 'all'],
		['that folder', 'Work']
	])('ends beside a folder delete by the same connection, limited to %s', async (_, limit) => {
		const work = await folderId('Work');
		const home = await folderId('Home');
		const { token, connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'write',
			folderIds: limit === 'all' ? 'all' : [work]
		});
		const waiting = async () => {
			const [row] = await db.execute<{ n: number }>(
				sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`
			);
			return row.n;
		};
		let release!: () => void;
		const released = new Promise<void>((resolve) => (release = resolve));
		let locked!: () => void;
		const isLocked = new Promise<void>((resolve) => (locked = resolve));
		const holder = db.transaction(async (tx) => {
			await tx
				.select({ id: note.id })
				.from(note)
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Work/plan.md')))
				.for('update');
			locked();
			await released;
		});
		await isLocked;
		const deleted = callWithToken(token, 'delete_folder', { path: 'Work', recursive: true });
		await expect.poll(waiting, { timeout: 5000, interval: 20 }).toBe(1);
		const edited = editConnection({
			userId,
			connectionId: made.id,
			access: 'write',
			folderIds: [work, home],
			recentSignIn: true
		}).catch((err: unknown) => err);
		await expect.poll(waiting, { timeout: 5000, interval: 20 }).toBe(2);
		release();
		await holder;

		expect((await deleted).isError).toBe(false);
		expect(await edited).toBeInstanceOf(InvalidScopeError);
		expect(await changesOf(made.id)).toEqual([]);
	});

	it('is not a new connection: the plan limit does not apply', async () => {
		setPlansConfigForTests({
			defaultPlan: 'free',
			plans: {
				free: {
					notes: null,
					notesPerAcceptedInvite: 0,
					notesMax: null,
					assistants: 1,
					historyDays: null,
					sharedFolders: null,
					warnAtNotes: [],
					checkout: false
				}
			}
		});
		try {
			const { connection: made } = await createApiToken({
				userId,
				name: 'Only one',
				access: 'read',
				folderIds: 'all'
			});
			await expect(
				createApiToken({ userId, name: 'Two', access: 'read', folderIds: 'all' })
			).rejects.toBeInstanceOf(LimitError);
			await editConnection({
				userId,
				connectionId: made.id,
				access: 'write',
				folderIds: 'all',
				recentSignIn: true
			});
			expect((await listConnections(userId))[0].access).toBe('write');
		} finally {
			setPlansConfigForTests(undefined);
		}
	});

	it('adds and removes a folder someone shared, as a mount', async () => {
		const owner = await createUser();
		await notes.writeNote(siteScope(owner), 'Shared/doc.md', 'shared text');
		const [ownerEmail] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId));
		const [sharedId] = await notes.folderIdsByPath(owner, ['Shared']);
		await shareAccepted({
			ownerId: owner,
			folderId: sharedId,
			email: ownerEmail.email,
			access: 'write'
		});
		const work = await folderId('Work');
		const { token, connection: made } = await createApiToken({
			userId,
			name: 'Script',
			access: 'read',
			folderIds: [work]
		});
		expect(await mountsForScope((await scopeForApiToken(token))!)).toEqual([]);
		const edit = { userId, connectionId: made.id, access: 'read' as const };
		await expect(
			editConnection({ ...edit, folderIds: [work, sharedId], recentSignIn: false })
		).rejects.toBeInstanceOf(RecentSignInRequired);
		await editConnection({ ...edit, folderIds: [work, sharedId], recentSignIn: true });
		expect(await mountsForScope((await scopeForApiToken(token))!)).toHaveLength(1);
		await editConnection({ ...edit, folderIds: [work], recentSignIn: false });
		expect(await mountsForScope((await scopeForApiToken(token))!)).toEqual([]);
	});
});
