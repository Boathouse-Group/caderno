import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, folderChange, share } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { setFolderFlagsById } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { buildMcpServer, FOLDER_LINKS_LEFT, PLACE_PROTECTED } from './server';

/* Ana shares `Trabalho/Obra` with Rui, whose assistant calls the tool. */
let ana: string;
let rui: string;
let shareId: string;
let site: Scope;
let agent: Scope;

type Result = { text: string; structured: Record<string, unknown> | undefined; isError: boolean };

async function withClient<T>(scope: Scope, fn: (client: Client) => Promise<T>): Promise<T> {
	const server = buildMcpServer(scope, []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'move-folder-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return await fn(client);
	} finally {
		await client.close();
		await server.close();
	}
}

const move = (shared: string, into: string, scope = agent): Promise<Result> =>
	withClient(scope, async (client) => {
		const r = await client.callTool({ name: 'move_folder', arguments: { folder: shared, into } });
		return {
			text: (r.content as { text: string }[])[0].text,
			structured: r.structuredContent as Record<string, unknown> | undefined,
			isError: r.isError === true
		};
	});

/** The text of a refusal, which changed nothing. */
async function refusal(shared: string, into: string, scope = agent): Promise<string> {
	const before = await places();
	const r = await move(shared, into, scope);
	expect(r.isError, r.text).toBe(true);
	expect(await places()).toEqual(before);
	return r.text;
}

const places = () =>
	db
		.select({ id: share.id, in: share.parentFolderId, name: share.mountName })
		.from(share)
		.where(eq(share.granteeId, rui))
		.orderBy(share.id);

async function folderId(ownerId: string, path: string): Promise<string> {
	const [row] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), eq(folder.path, path)));
	return row.id;
}

const mark = async (path: string, flags: { isPrivate?: boolean; isProtected?: boolean }) =>
	setFolderFlagsById(rui, await folderId(rui, path), flags);

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	agent = { ...site, agent: true };
	({ ownerId: ana, shareId } = await folderSharedWith(rui, 'Trabalho/Obra'));
	await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Fotos/Sala.md', 'x');
	await ws.createFolder(site, 'Projetos/Casa');
});

describe('move_folder on a folder other people shared', () => {
	it('puts it in a folder and back, with the path it keeps and the notes it changed', async () => {
		await ws.writeNote(site, 'Outra.md', '[[Plano]] [[@Obra/Plano]]');
		expect((await move('@Obra', 'Projetos')).text).toBe(
			`@Obra is in the folder Projetos now. Its path is still @Obra. ${FOLDER_LINKS_LEFT}`
		);
		await ws.writeNote(site, 'Nota.md', '[[Projetos/Obra/Plano]]');
		const text = `@Obra is in the folder Projetos/Casa now. Its path is still @Obra. Links updated in: Nota.md. ${FOLDER_LINKS_LEFT}`;
		expect(await move('@Obra', 'Projetos/Casa')).toEqual({
			text,
			structured: {
				path: '@Obra',
				place: 'Projetos/Casa',
				updatedLinks: ['Nota.md'],
				text
			},
			isError: false
		});
		expect((await ws.readNote(site, 'Nota.md')).content).toBe('[[@Obra/Plano]]');
		expect((await move('Projetos/Casa/Obra', '')).text).toBe(
			`@Obra is at the top of the notebook now. Its path is still @Obra. ${FOLDER_LINKS_LEFT}`
		);
	});

	it('records the move with the paths that the person reads on the site', async () => {
		await move('@Obra', 'Projetos');
		await move('@Obra', '');
		const changes = await db
			.select({ from: folderChange.previousPath, to: folderChange.path })
			.from(folderChange)
			.where(and(eq(folderChange.ownerId, rui), eq(folderChange.kind, 'moved')))
			.orderBy(folderChange.createdAt);
		expect(changes).toEqual([
			{ from: '@Obra', to: 'Projetos/Obra' },
			{ from: 'Projetos/Obra', to: '@Obra' }
		]);
	});

	it.each(['', ' ', '/', ' / '])('takes %j for the top of the notebook', async (top) => {
		await move('@Obra', 'Projetos');
		expect((await move('@Obra', top)).structured).toMatchObject({ path: '@Obra', place: null });
	});

	it('takes the path by an earlier name, and answers with the present one', async () => {
		await move('@Obra', 'Projetos');
		await ws.renameFolder(siteScope(ana), 'Trabalho/Obra', 'Trabalho/Quinta');
		expect((await move('Projetos/Obra', 'Projetos/Casa')).structured).toMatchObject({
			path: '@Quinta',
			place: 'Projetos/Casa'
		});
		expect((await move('@Obra', '')).structured).toMatchObject({ path: '@Quinta', place: null });
	});

	it('names no note that the assistant cannot change', async () => {
		await move('@Obra', 'Projetos');
		await ws.writeNote(site, 'Diário/Hoje.md', '[[Projetos/Obra/Plano]]');
		await mark('Diário', { isPrivate: true });
		expect((await move('Projetos/Obra', 'Projetos/Casa')).text).toBe(
			`@Obra is in the folder Projetos/Casa now. Its path is still @Obra. ${FOLDER_LINKS_LEFT}`
		);
	});

	it('moves one that the person only reads', async () => {
		await db.update(share).set({ access: 'read' }).where(eq(share.id, shareId));
		expect((await move('@Obra', 'Projetos')).isError).toBe(false);
	});
});

describe('move_folder refuses', () => {
	it('a folder of the person’s own, and answers a hidden one as a missing one', async () => {
		expect(await refusal('Projetos/Casa', 'Projetos')).toBe(
			'invalid_request: This tool moves only folders other people shared with the user. The user can move their own folders on the site.'
		);
		await ws.createFolder(site, 'Diário');
		await mark('Diário', { isPrivate: true });
		for (const name of ['Diário', 'Nada', 'Projetos/Nada']) {
			expect(await refusal(name, 'Projetos')).toBe(`not_found: Folder not found: "${name}"`);
		}
		const limited: Scope = { ...agent, folderPaths: ['Projetos/Casa'] };
		expect(await refusal('Projetos/Outra', '', limited)).toBe(
			'not_found: Folder not found: "Projetos/Outra"'
		);
	});

	it('the team space, and a folder in it or in a share', async () => {
		await createTeam({ creatorId: rui, name: `Equipa ${rui.slice(0, 5)}`, trial: true });
		const team = (await teamFor(rui))!.path;
		await ws.createFolder(site, `${team}/Atas`);
		expect(await refusal(team, 'Projetos')).toBe(
			'invalid_request: The team space always stays at the top of the notebook.'
		);
		for (const inside of [`${team}/Atas`, '@Obra/Fotos']) {
			expect(await refusal(inside, 'Projetos'), inside).toBe(
				'invalid_request: A folder inside a shared folder or the team space stays there. This tool moves only the shared folder itself.'
			);
		}
		await ws.createFolder(siteScope(ana), 'Trabalho/Obra/Secreta');
		await setFolderFlagsById(ana, await folderId(ana, 'Trabalho/Obra/Secreta'), {
			isPrivate: true
		});
		for (const name of ['@Obra/Secreta', '@Obra/Nada', `${team}/Nada`]) {
			expect(await refusal(name, 'Projetos')).toBe(`not_found: Folder not found: "${name}"`);
		}
	});

	it('a place in a share or the team space, the same whether it is there or not', async () => {
		await createTeam({ creatorId: rui, name: `Equipa ${rui.slice(0, 5)}`, trial: true });
		const { path: team } = (await teamFor(rui))!;
		await folderSharedWith(rui, 'Jardim');
		await move('@Jardim', 'Projetos');
		for (const into of [team, '@Jardim', '@Jardim/Nada', 'Projetos/Jardim', '@Nada']) {
			expect(await refusal('@Obra', into), into).toBe(
				"invalid_request: A shared folder can only go in a folder of the person's own notebook"
			);
		}
	});

	it('a missing or hidden folder to put it in, with the same words', async () => {
		await ws.createFolder(site, 'Diário');
		await mark('Diário', { isPrivate: true });
		for (const into of ['Diário', 'Nada']) {
			expect(await refusal('@Obra', into)).toBe(`not_found: Folder not found: "${into}"`);
		}
		const limited: Scope = {
			...agent,
			folderPaths: ['Projetos/Casa'],
			sharedFolderIds: [await folderId(ana, 'Trabalho/Obra')]
		};
		for (const into of ['Projetos', 'Diário', 'Nada']) {
			expect(await refusal('@Obra', into, limited)).toBe(`not_found: Folder not found: "${into}"`);
		}
		expect((await move('@Obra', 'Projetos/Casa', limited)).isError).toBe(false);
		expect((await move('@Obra', '', limited)).isError).toBe(false);
	});

	it('a share the connection does not have, as one that does not exist', async () => {
		const limited: Scope = { ...agent, folderPaths: ['Projetos'] };
		expect(await refusal('@Obra', 'Projetos', limited)).toBe('not_found: No shared folder "@Obra"');
		expect(await refusal('@Nada', 'Projetos', limited)).toBe('not_found: No shared folder "@Nada"');
		await ws.createFolder(site, 'Diário');
		await move('@Obra', 'Diário');
		await mark('Diário', { isPrivate: true });
		expect(await refusal('Diário/Obra', 'Projetos')).toBe(
			'not_found: Folder not found: "Diário/Obra"'
		);
		expect(await refusal('@Obra', 'Projetos')).toBe('not_found: No shared folder "@Obra"');
	});

	it('to take one out of the only folder that shows it to a limited connection', async () => {
		await move('@Obra', 'Projetos');
		const limited: Scope = { ...agent, folderPaths: ['Projetos'] };
		expect(await refusal('Projetos/Obra', '', limited)).toBe(
			'forbidden: This connection sees the shared folder only inside the folder that holds it, so it cannot take it out'
		);
		expect((await move('Projetos/Obra', 'Projetos/Casa', limited)).isError).toBe(false);
	});

	it('a protected folder, in both directions', async () => {
		await ws.createFolder(site, 'Fixa');
		await mark('Fixa', { isProtected: true });
		expect(await refusal('@Obra', 'Fixa')).toBe(`read_only: ${PLACE_PROTECTED}`);
		await ws.placeSharedFolder(site, '@Obra', 'Fixa');
		for (const into of ['', 'Projetos']) {
			expect(await refusal('Fixa/Obra', into)).toBe(`read_only: ${PLACE_PROTECTED}`);
		}
	});

	it('a name that is taken there, with the same words for what it cannot see', async () => {
		const taken =
			'exists: "Projetos" already holds something with the name "Obra". This connection may not see it.';
		await ws.createFolder(site, 'Projetos/Obra');
		expect(await refusal('@Obra', 'Projetos')).toBe(taken);
		await mark('Projetos/Obra', { isPrivate: true });
		expect(await refusal('@Obra', 'Projetos')).toBe(taken);
	});

	it('a Skills folder, and the place it has', async () => {
		await ws.createFolder(site, 'Projetos/Skills');
		expect(await refusal('@Obra', 'Projetos/Skills')).toBe(
			'forbidden: A folder other people shared cannot go in a Skills folder'
		);
		expect(await refusal('@Obra', '')).toBe(
			'invalid_request: The shared folder is already in that place'
		);
		await move('@Obra', 'Projetos');
		expect(await refusal('@Obra', 'Projetos')).toBe(
			'invalid_request: The shared folder is already in that place'
		);
	});

	it('a path that is no path', async () => {
		expect(await refusal('Projetos/../x', '')).toBe('invalid_path: Invalid path: "Projetos/../x"');
		expect(await refusal('@Obra', 'a//b')).toBe('invalid_path: Invalid path: "a//b"');
		expect(await refusal('/', 'Projetos')).toBe('not_found: Folder not found: "/"');
	});
});

it('is not offered to a connection that only reads, and a call changes nothing', async () => {
	const reader: Scope = { ...agent, canWrite: false };
	await withClient(reader, async (client) => {
		const { tools } = await client.listTools();
		expect(tools.map((t) => t.name)).not.toContain('move_folder');
		await expect(
			client.callTool({ name: 'move_folder', arguments: { folder: '@Obra', into: 'Projetos' } })
		).rejects.toThrow(/move_folder/);
	});
	await expect(ws.moveFolder(reader, '@Obra', 'Projetos')).rejects.toMatchObject({
		code: 'read_only'
	});
	expect((await ws.listFolders(site)).some((f) => f.path === '@Obra')).toBe(true);
});
