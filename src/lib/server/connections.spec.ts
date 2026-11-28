import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { db } from './db/index';
import { connection, oauthClient } from './db/schema';
import {
	API_TOKEN_PREFIX,
	connectionsOfSameApp,
	createApiToken,
	InvalidScopeError,
	listConnections,
	revokeConnection,
	scopeForApiToken
} from './connections';
import { siteScope } from './notes/scope';
import * as notes from './notes/service';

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
		expect(listed.map((c) => [c.name, c.folders])).toEqual([['Mine', ['Work']]]);
		await revokeConnection(userId, (await listConnections(other))[0].id);
		expect((await listConnections(other))[0].status).toBe('active');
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
