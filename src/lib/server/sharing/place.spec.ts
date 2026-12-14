import { and, eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../../../../tests/helpers/mcp';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { connection, folder, note, share, user, userMilestone } from '#lib/server/db/schema.ts';
import { createApiToken, listConnections, scopeForApiToken } from '#lib/server/connections.ts';
import { connectorInstructions } from '#lib/server/mcp/instructions.ts';
import { isFavourite, listFavourites, setFavourite } from '#lib/server/notes/favourites.ts';
import { listTrash, restoreFromTrash, restoreVersion } from '#lib/server/notes/history.ts';
import { noteRenderInput } from '#lib/server/notes/note-html.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import {
	createTemplateNotes,
	setFolderFlags,
	setFolderFlagsById
} from '#lib/server/notes/service.ts';
import { siteFailure } from '#lib/server/notes/site.ts';
import { notebookStamp } from '#lib/server/notes/stamp.ts';
import { startSession } from '#lib/server/notes/session.ts';
import { importZip } from '#lib/server/notes/transfer.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { getSkill, listSkills, sharedSkills } from '#lib/server/skills/skills.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import {
	acceptShareSkills,
	createShare,
	leaveShare,
	listMounts,
	mountsForScope,
	revokeShare
} from './sharing';

/*
 * Ana shares `Trabalho/Obra` with Rui, who puts it in folders of the own notebook. `site` is Rui
 * on the site and `agent()` one of Rui's assistants.
 */
let ana: string;
let rui: string;
let site: Scope;
let shareId: string;

const agent = (overrides: Partial<Scope> = {}): Scope => ({
	userId: rui,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true,
	...overrides
});

async function emailOf(id: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return row.email;
}

async function folderId(ownerId: string, path: string): Promise<string> {
	const [row] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), eq(folder.path, path)));
	return row.id;
}

const mark = async (path: string, flags: { isPrivate?: boolean; isProtected?: boolean }) =>
	setFolderFlagsById(rui, await folderId(rui, path), flags);

const place = (parent: string | null, scope = site, path = '@Obra') =>
	ws.placeSharedFolder(scope, path, parent);

const rootNow = async (scope = site) =>
	(await ws.listFolders(scope)).find((f) => f.shared?.kind === 'share')?.shared?.root ?? null;

const textAt = async (path: string, scope = site) => (await ws.readNote(scope, path)).content;

/** Shares another folder of Ana's with Rui. */
async function shareAlso(path: string, access: 'read' | 'write' = 'write'): Promise<string> {
	const made = await shareAccepted({
		ownerId: ana,
		folderId: await folderId(ana, path),
		email: await emailOf(rui),
		access
	});
	return made.share.id;
}

beforeEach(async () => {
	ana = await createUser('Ana');
	rui = await createUser('Rui');
	site = siteScope(rui);
	await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Plano.md', 'plano [[Medidas]] #obra');
	await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Medidas.md', 'medidas');
	await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Fotos/Sala.md', 'sala');
	await ws.createFolder(site, 'Projetos/Casa');
	shareId = await shareAlso('Trabalho/Obra');
});

describe('the place of a shared folder', () => {
	it('is under `@` until the person puts it in a folder, and again when they take it out', async () => {
		expect(await rootNow()).toBe('@Obra');
		expect(await place('Projetos')).toEqual({
			path: 'Projetos/Obra',
			place: 'Projetos',
			updatedLinks: []
		});
		expect(await rootNow()).toBe('Projetos/Obra');
		expect(await ws.placeSharedFolder(site, 'Projetos/Obra', 'Projetos/Casa')).toMatchObject({
			path: 'Projetos/Casa/Obra',
			place: 'Projetos/Casa'
		});
		expect(await place(null)).toMatchObject({ path: '@Obra', place: null });
		expect(await rootNow()).toBe('@Obra');
	});

	it('reads, lists, finds and changes the notes at their place', async () => {
		await place('Projetos');
		const plano = 'Projetos/Obra/Plano.md';
		expect(await textAt(plano)).toContain('plano');
		expect((await ws.listNotes(site)).map((n) => n.path).sort()).toEqual([
			'Projetos/Obra/Fotos/Sala.md',
			'Projetos/Obra/Medidas.md',
			plano
		]);
		expect((await ws.listNotes(site, { folder: 'Projetos' })).length).toBe(3);
		expect((await ws.listNotes(site, { folder: 'Projetos/Casa' })).length).toBe(0);
		expect(
			(await ws.listNotes(site, { folder: 'Projetos/Obra/Fotos' })).map((n) => n.path)
		).toEqual(['Projetos/Obra/Fotos/Sala.md']);
		expect((await ws.searchNotes(site, 'medidas')).map((h) => h.path)).toContain(
			'Projetos/Obra/Medidas.md'
		);
		expect(await ws.listTags(site)).toEqual([{ tag: 'obra', count: 1 }]);

		expect((await ws.writeNote(site, 'Projetos/Obra/Nova.md', 'nova')).path).toBe(
			'Projetos/Obra/Nova.md'
		);
		expect(await textAt('Trabalho/Obra/Nova.md', siteScope(ana))).toBe('nova');
		await ws.editNote(site, plano, { operation: 'append', content: 'mais' });
		await ws.moveNote(site, 'Projetos/Obra/Nova.md', 'Projetos/Obra/Fotos/Nova.md');
		await ws.createFolder(site, 'Projetos/Obra/Contas');
		await ws.renameFolder(site, 'Projetos/Obra/Contas', 'Projetos/Obra/Faturas');
		expect(await ws.binOf(site, plano)).toBe('share');
		expect(await ws.deleteNote(site, 'Projetos/Obra/Fotos/Nova.md')).toEqual({
			path: 'Projetos/Obra/Fotos/Nova.md'
		});
		const folders = (await ws.listFolders(siteScope(ana))).map((f) => f.path);
		expect(folders).toContain('Trabalho/Obra/Faturas');
		expect((await listTrash(ana)).map((n) => n.path)).toEqual(['Trabalho/Obra/Fotos/Nova.md']);
		expect(await listTrash(rui)).toEqual([]);
	});

	it('keeps opening by the fixed path, which answers with the place', async () => {
		await place('Projetos');
		expect((await ws.readNote(site, '@Obra/Plano.md')).path).toBe('Projetos/Obra/Plano.md');
		expect((await ws.writeNote(site, '@Obra/Nova.md', 'x')).path).toBe('Projetos/Obra/Nova.md');
	});

	it('keeps favourites, the way back and the stamp in step', async () => {
		await setFavourite(rui, '@Obra/Plano.md', true);
		const before = await notebookStamp(rui);
		await place('Projetos');
		expect(await notebookStamp(rui)).not.toBe(before);
		expect(await isFavourite(rui, 'Projetos/Obra/Plano.md')).toBe(true);
		expect((await listFavourites(rui)).map((n) => n.path)).toEqual(['Projetos/Obra/Plano.md']);
		await leaveShare(rui, shareId);
		expect(await listMounts(rui)).toEqual([]);
		expect((await ws.writeNote(site, 'Projetos/Obra/Minha.md', 'x')).created).toBe(true);
	});

	it('is the person’s: the owner and other people with the share see nothing of it', async () => {
		const eva = await createUser('Eva');
		await shareAccepted({
			ownerId: ana,
			folderId: await folderId(ana, 'Trabalho/Obra'),
			email: await emailOf(eva),
			access: 'read'
		});
		await place('Projetos');
		expect(await rootNow(siteScope(eva))).toBe('@Obra');
		expect((await ws.listFolders(siteScope(ana))).every((f) => !f.shared)).toBe(true);
	});

	it('can be given to a folder the person only reads', async () => {
		await db.update(share).set({ access: 'read' }).where(eq(share.id, shareId));
		expect((await place('Projetos')).path).toBe('Projetos/Obra');
		await expect(ws.writeNote(site, 'Projetos/Obra/Nova.md', 'x')).rejects.toMatchObject({
			code: 'read_only'
		});
		expect(await place('Projetos/Casa', agent())).toMatchObject({
			path: '@Obra',
			place: 'Projetos/Casa'
		});
	});

	it('is refused outside the folders of the person’s own notebook', async () => {
		await createTeam({ creatorId: rui, name: `Equipa ${rui.slice(0, 5)}`, trial: true });
		const team = (await teamFor(rui))!.path;
		await ws.writeNote(siteScope(ana), 'Jardim/Plantas.md', 'x');
		await shareAlso('Jardim');
		await ws.placeSharedFolder(site, '@Jardim', 'Projetos');
		for (const parent of [team, '@Jardim', 'Projetos/Jardim', '@Nada']) {
			await expect(place(parent), parent).rejects.toMatchObject({
				code: 'invalid_request',
				reason: 'across'
			});
		}
		await expect(place('Nada')).rejects.toMatchObject({ code: 'not_found' });
		// The team space, a folder inside a share, and a folder of one's own have no place to choose.
		for (const path of [team, '@Obra/Fotos', 'Projetos/Casa']) {
			await expect(ws.placeSharedFolder(site, path, 'Projetos'), path).rejects.toMatchObject({
				code: 'invalid_request'
			});
		}
		await expect(ws.placeSharedFolder(siteScope(ana), '@Obra', null)).rejects.toMatchObject({
			code: 'not_found'
		});
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain('@Obra');
	});

	it('is refused in a Skills folder, and no Skills folder is made around it', async () => {
		await ws.createFolder(site, 'Skills/Textos');
		await ws.createFolder(site, 'Projetos/Skills');
		for (const parent of ['Skills', 'Skills/Textos', 'Projetos/Skills']) {
			await expect(place(parent), parent).rejects.toMatchObject({ code: 'forbidden' });
		}
		await place('Projetos/Casa');
		await expect(ws.renameFolder(site, 'Projetos/Casa', 'Casa/Skills')).rejects.toMatchObject({
			code: 'forbidden'
		});
		expect(await rootNow()).toBe('Projetos/Casa/Obra');
	});

	it('is refused for a share named as the folder of the rules', async () => {
		await ws.writeNote(siteScope(ana), 'Trabalho/Skills/regra.md', 'faz isto');
		const id = await shareAlso('Trabalho/Skills');
		expect((await listMounts(rui)).find((m) => m.shareId === id)?.mount).toBe('Skills');
		await expect(ws.placeSharedFolder(site, '@Skills', 'Projetos')).rejects.toMatchObject({
			code: 'forbidden'
		});
	});

	it.each([
		['a folder', () => ws.createFolder(site, 'Projetos/Obra')],
		['a folder in another case', () => ws.createFolder(site, 'Projetos/OBRA')],
		['a note', () => ws.writeNote(site, 'Projetos/Obra.md', 'x')]
	])('is refused where %s has the name', async (_, take) => {
		await take();
		await expect(place('Projetos')).rejects.toMatchObject({ code: 'exists' });
		expect(await rootNow()).toBe('@Obra');
		expect((await place('Projetos/Casa')).path).toBe('Projetos/Casa/Obra');
	});

	it('goes back with the share itself: a share that ended and comes again has no place', async () => {
		await place('Projetos');
		await leaveShare(rui, shareId);
		await shareAlso('Trabalho/Obra');
		expect(await rootNow()).toBe('@Obra');
	});
});

describe('links to a shared folder by full path', () => {
	const links = async (path: string) => [
		...(await ws.resolveLinks(site, path, ['@Obra/Plano', 'Projetos/Obra/Plano', 'Plano']))
	];

	it('by its name stay as they are and open at every place', async () => {
		const text =
			'ver [[@Obra/Plano]], [[@obra/Fotos/Sala.md#Cor|a sala]], [[Plano]] e [[@Obras/x]]';
		const before = await ws.writeNote(site, 'Nota.md', text);
		for (const at of ['Projetos', 'Projetos/Casa', null]) {
			expect((await place(at)).updatedLinks).toEqual([]);
			const read = await ws.readNote(site, 'Nota.md');
			expect([read.content, read.version]).toEqual([text, before.version]);
			const root = at ? `${at}/Obra` : '@Obra';
			expect((await ws.getNoteMetadata(site, 'Nota.md')).links.resolved).toEqual([
				`${root}/Plano.md`,
				`${root}/Fotos/Sala.md`
			]);
		}
	});

	it('by its place get its name when it leaves the place, and only those links', async () => {
		await place('Projetos');
		const text =
			'[[Projetos/Obra/Plano]], [[projetos/obra/Fotos/Sala.md#Cor|a sala]], [[Projetos/Obras/x]] e [[Plano]]';
		await ws.writeNote(site, 'Nota.md', text);
		const shared = (await ws.readNote(site, '@Obra/Plano.md')).version;
		const opens = async () =>
			(await ws.getNoteMetadata(site, 'Nota.md')).links.resolved.map((p) => p.split('/Obra/')[1]);
		expect(await opens()).toEqual(['Plano.md', 'Fotos/Sala.md']);
		expect((await place('Projetos/Casa')).updatedLinks).toEqual(['Nota.md']);
		expect(await textAt('Nota.md')).toBe(
			'[[@Obra/Plano]], [[@Obra/Fotos/Sala.md#Cor|a sala]], [[Projetos/Obras/x]] e [[Plano]]'
		);
		expect(await opens()).toEqual(['Plano.md', 'Fotos/Sala.md']);
		expect((await ws.readNote(site, '@Obra/Plano.md')).version).toBe(shared);
	});

	it('by the place of another share that stays there do not change', async () => {
		await ws.writeNote(siteScope(ana), 'Jardim/Rosas.md', 'x');
		const garden = await shareAlso('Jardim');
		await place('Projetos');
		await ws.placeSharedFolder(site, '@Jardim', 'Projetos');
		await ws.writeNote(site, 'Nota.md', '[[Projetos/Jardim/Rosas]] [[Projetos/Obra/Plano]]');
		await place(null);
		expect(await textAt('Nota.md')).toBe('[[Projetos/Jardim/Rosas]] [[@Obra/Plano]]');
		expect((await listMounts(rui)).find((m) => m.shareId === garden)?.place).toBe('Projetos');
	});

	it.each([
		['a slash before it', '/Projetos/Obra/Plano'],
		['spaces around a name', 'Projetos/ Obra /Plano'],
		['other letters', ' projetos/OBRA/plano.md '],
		['backslashes', String.raw`Projetos\Obra\Plano`],
		['a space that does not break', 'Projetos/\u00a0Obra/Plano/']
	])('by its place, written with %s, get its name', async (_, way) => {
		await place('Projetos');
		await ws.writeNote(site, 'Nota.md', `[[${way}]]`);
		const opens = async () => {
			const { links } = await ws.getNoteMetadata(site, 'Nota.md');
			return [links.resolved, links.unresolved];
		};
		expect(await opens()).toEqual([['Projetos/Obra/Plano.md'], []]);
		expect((await place('Projetos/Casa')).updatedLinks).toEqual(['Nota.md']);
		expect(await opens()).toEqual([['Projetos/Casa/Obra/Plano.md'], []]);
		expect(await textAt('Nota.md')).not.toMatch(/projetos/i);
	});

	describe('that open a note of the person in a folder with the same letters', () => {
		const TEXT = '[[projetos/obra/Plano]] [[projetos/obra/Só da Ana]] [[Projetos/Obra/Plano]]';
		beforeEach(async () => {
			await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Só da Ana.md', 'x');
			await ws.writeNote(site, 'projetos/obra/Plano.md', 'meu');
			await place('Projetos');
			await ws.writeNote(site, 'Nota.md', TEXT);
		});

		it.each([
			['a new place', () => place('Projetos/Casa')],
			['the way back to the top', () => place(null)],
			['a new place by an assistant', () => place('Projetos/Casa', agent())],
			['a new name of the folder', () => ws.renameFolder(site, 'Projetos', 'Vida')],
			['a delete of the folder', () => ws.deleteFolder(site, 'Projetos')]
		])('stay as they are after %s', async (_, change) => {
			expect((await ws.getNoteMetadata(site, 'Nota.md')).links.resolved).toEqual([
				'projetos/obra/Plano.md',
				'Projetos/Obra/Só da Ana.md',
				'Projetos/Obra/Plano.md'
			]);
			await change();
			expect(await textAt('Nota.md')).toBe(
				'[[projetos/obra/Plano]] [[@Obra/Só da Ana]] [[@Obra/Plano]]'
			);
			const { links } = await ws.getNoteMetadata(site, 'Nota.md');
			expect(links.resolved[0]).toBe('projetos/obra/Plano.md');
			expect(links.unresolved).toEqual([]);
		});

		it('and tell an assistant nothing about a note it may not see', async () => {
			await mark('projetos', { isPrivate: true });
			await ws.writeNote(site, 'Sonda.md', '[[projetos/obra/Plano]] [[projetos/obra/Medidas]]');
			await place('Projetos/Casa', agent());
			expect(await textAt('Sonda.md', agent())).toBe('[[@Obra/Plano]] [[@Obra/Medidas]]');
		});

		it('also when both are in the folder that gets a new name', async () => {
			await ws.deleteNote(site, 'Nota.md');
			await ws.writeNote(site, 'Tudo/casa/obra/Plano.md', 'meu');
			await ws.createFolder(site, 'Tudo/Casa');
			await place('Tudo/Casa');
			await ws.writeNote(site, 'Nota.md', '[[Tudo/casa/obra/Plano]] [[Tudo/Casa/Obra/Plano]]');
			await ws.renameFolder(site, 'Tudo', 'Nada');
			expect(await textAt('Nota.md')).toBe('[[Nada/casa/obra/Plano]] [[@Obra/Plano]]');
		});
	});

	it('open for another person with the same share, and tell them no folder of the person', async () => {
		const eva = await createUser('Eva');
		const share = async (ownerId: string, path: string) =>
			shareAccepted({
				ownerId,
				folderId: await folderId(ownerId, path),
				email: await emailOf(eva),
				access: 'write'
			});
		await share(ana, 'Trabalho/Obra');
		await ws.writeNote(site, 'Grupo/Nota.md', '[[@Obra/Plano]]');
		await share(rui, 'Grupo');
		const read = async () => {
			const at = '@Grupo/Nota.md';
			const { links } = await ws.getNoteMetadata(siteScope(eva), at);
			return [await textAt(at, siteScope(eva)), links.resolved];
		};
		await ws.createFolder(site, 'Arquivo');
		const steps = [
			() => place('Projetos'),
			() => ws.renameFolder(site, 'Projetos', 'Vida'),
			() => place('Arquivo'),
			() => ws.deleteFolder(site, 'Arquivo')
		];
		for (const step of steps) {
			await step();
			expect(await read()).toEqual(['[[@Obra/Plano]]', ['@Obra/Plano.md']]);
		}
	});

	it('open in a note that comes back, whichever way they were written', async () => {
		await ws.writeNote(site, 'Nota.md', '[[@Obra/Plano]]');
		await ws.writeNote(site, 'Projetos/Nota.md', '[[@Obra/Plano]]');
		await place('Projetos');
		await ws.writeNote(site, 'Projetos/Lista.md', '[[Projetos/Obra/Plano]]');
		// An earlier version, from when the share had another place.
		const { version } = await ws.writeNote(site, 'Nota.md', '[[@Obra/Plano]] v');
		await ws.writeNote(site, 'Nota.md', 'outra');
		await ws.deleteFolder(site, 'Projetos');
		const binned = await listTrash(rui);
		for (const path of ['Projetos/Nota.md', 'Projetos/Lista.md']) {
			await restoreFromTrash(rui, binned.find((n) => n.path === path)!.id);
		}
		await restoreVersion(rui, 'Nota.md', version);
		for (const path of ['Nota.md', 'Projetos/Nota.md', 'Projetos/Lista.md']) {
			const { links } = await ws.getNoteMetadata(site, path);
			expect(links.resolved, path).toEqual(['@Obra/Plano.md']);
		}
	});

	it('open again when the owner stops the share and shares the folder again', async () => {
		await ws.writeNote(site, 'Nota.md', '[[@Obra/Plano]]');
		await place('Projetos');
		await revokeShare(ana, shareId);
		await shareAlso('Trabalho/Obra');
		expect((await ws.getNoteMetadata(site, 'Nota.md')).links.resolved).toEqual(['@Obra/Plano.md']);
	});

	it('open the share from the person’s notes, in any case, and never a bare name', async () => {
		await place('Projetos');
		await ws.writeNote(site, 'Nota.md', 'x');
		expect(await links('Nota.md')).toEqual([
			['Plano', null],
			['@Obra/Plano', 'Projetos/Obra/Plano.md'],
			['Projetos/Obra/Plano', 'Projetos/Obra/Plano.md']
		]);
		const loose = await ws.resolveLinks(site, 'Nota.md', ['projetos/obra/plano']);
		expect(loose.get('projetos/obra/plano')).toBe('Projetos/Obra/Plano.md');
		// In a shared note a path is the owner's, whatever the reader has at that path.
		const inside = new Map(await links('Projetos/Obra/Medidas.md'));
		expect(inside.get('Projetos/Obra/Plano')).toBeNull();
		expect(inside.get('@Obra/Plano')).toBe('Projetos/Obra/Plano.md');
		expect(inside.get('Plano')).toBe('Projetos/Obra/Plano.md');
	});

	it('are no moved link when the share has no such note', async () => {
		await ws.writeNote(site, 'Projetos/Obra/Velha.md', 'x');
		await ws.writeNote(site, 'Nota.md', 'x');
		await ws.moveNote(site, 'Projetos/Obra/Velha.md', 'Velha.md');
		await ws.deleteFolder(site, 'Projetos/Obra');
		await ws.writeNote(site, 'Nota.md', '[[Projetos/Obra/Velha]]');
		const target = new Map([['Projetos/Obra/Velha', null]]);
		expect(await ws.movedLinks(site, 'Nota.md', target)).toHaveLength(1);
		await place('Projetos');
		expect(await ws.movedLinks(site, 'Nota.md', target)).toEqual([]);
		expect((await ws.repairMovedLinks(site, 'Nota.md')).fixed).toBe(0);
	});

	it('stay in the shared folder when they are relative, wherever it is placed', async () => {
		await ws.writeNote(
			siteScope(ana),
			'Trabalho/Obra/Fotos/Sala.md',
			'[a](../Plano.md) [b](../../Segredo.md) ![[Medidas]]'
		);
		await ws.writeNote(site, 'Projetos/Segredo.md', 'do Rui');
		await place('Projetos');
		const read = await ws.readNote(site, 'Projetos/Obra/Fotos/Sala.md', { pageMeta: true });
		const { render } = await noteRenderInput(site, read, ['Medidas'], {});
		const options = contextOptions(render!.context);
		expect(options.path).toBe('@Obra/Fotos/Sala.md');
		expect(options.resolveLink('@Obra/Plano.md')).toContain('/notes/Projetos/Obra/Plano.md');
		expect(options.embed!('Medidas')?.content).toBe('medidas');
		expect(JSON.stringify([...render!.context.notes])).not.toContain('Segredo.md"');
	});

	it('are left alone by an assistant in the notes it cannot change', async () => {
		await place('Projetos');
		const link = '[[Projetos/Obra/Plano]]';
		for (const path of ['Diário/Hoje.md', 'Fixa/Nota.md', 'Livre.md']) {
			await ws.writeNote(site, path, link);
		}
		await mark('Diário', { isPrivate: true });
		await mark('Fixa', { isProtected: true });
		expect((await place('Projetos/Casa', agent())).updatedLinks).toEqual(['Livre.md']);
		expect(await textAt('Livre.md')).toBe('[[@Obra/Plano]]');
		expect(await textAt('Diário/Hoje.md')).toBe(link);
		expect(await textAt('Fixa/Nota.md')).toBe(link);
	});
});

describe('no path of the person’s own takes the path of a placed share', () => {
	const exists = { code: 'exists' };
	beforeEach(() => place('Projetos'));

	it('for a new note, a folder, a move or a rename', async () => {
		await ws.writeNote(site, 'Solta.md', 'x');
		await ws.createFolder(site, 'Outra');
		for (const path of ['Projetos/Obra.md', 'Projetos/obra.md']) {
			await expect(ws.writeNote(site, path, 'x'), path).rejects.toMatchObject(exists);
			await expect(ws.moveNote(site, 'Solta.md', path), path).rejects.toMatchObject(exists);
		}
		await expect(ws.createFolder(site, 'Projetos/Obra')).rejects.toMatchObject(exists);
		// Into the share the workspace refuses the move between notebooks first.
		await expect(ws.moveNote(site, 'Solta.md', 'Projetos/Obra/x.md')).rejects.toMatchObject({
			reason: 'across'
		});
		for (const to of ['Projetos/Obra', 'Projetos/obra', 'Projetos/Obra/Outra']) {
			await expect(ws.renameFolder(site, 'Outra', to), to).rejects.toMatchObject({
				reason: 'across'
			});
		}
		expect((await ws.listFolders(site)).filter((f) => !f.shared).map((f) => f.path)).toEqual([
			'Outra',
			'Projetos',
			'Projetos/Casa'
		]);
	});

	it('in the notes service itself, where a change that read no mount yet arrives', async () => {
		const service = await import('#lib/server/notes/service.ts');
		await ws.writeNote(site, 'Solta.md', 'x');
		await ws.createFolder(site, 'Outra');
		const path = 'Projetos/Obra/Nova.md';
		await expect(service.writeNote(site, path, 'x')).rejects.toMatchObject(exists);
		await expect(service.moveNote(site, 'Solta.md', path)).rejects.toMatchObject(exists);
		await expect(service.createFolder(site, 'Projetos/obra/A')).rejects.toMatchObject(exists);
		await expect(service.renameFolder(site, 'Outra', 'Projetos/Obra')).rejects.toMatchObject(
			exists
		);
		expect(await service.createTemplateNotes(rui, [{ path, content: 'x' }])).toEqual({
			created: [],
			storageFull: false
		});
	});

	it('for an import and the starter notes: nothing is lost or replaced', async () => {
		const zip = zipSync({
			'Projetos/Obra/Plano.md': strToU8('do zip'),
			'Projetos/Obra.md': strToU8('do zip'),
			'Nota.md': strToU8('do zip')
		});
		const r = await importZip(rui, zip, { overwrite: true });
		expect(r).toMatchObject({
			created: 1,
			updated: 0,
			ignored: ['Projetos/Obra.md', 'Projetos/Obra/Plano.md']
		});
		expect(await textAt('Projetos/Obra/Plano.md')).toContain('plano');
		const made = await createTemplateNotes(rui, [
			{ path: 'Projetos/Obra/Plano.md', content: 'x' },
			{ path: 'Projetos/Guia.md', content: 'x' }
		]);
		expect(made.created).toEqual(['Projetos/Guia.md']);
	});

	it('for a note of the recycle bin, which comes back beside the share', async () => {
		await place(null);
		await ws.writeNote(site, 'Projetos/Obra/Fotos/Antiga.md', 'minha');
		await ws.writeNote(site, 'Projetos/Obra.md', 'minha');
		await ws.deleteFolder(site, 'Projetos/Obra');
		await ws.deleteNote(site, 'Projetos/Obra.md');
		await place('Projetos');
		const back = [];
		for (const n of await listTrash(rui)) back.push((await restoreFromTrash(rui, n.id)).path);
		expect(back.sort()).toEqual(['Projetos/Antiga.md', 'Projetos/Obra (restored).md']);
		expect(await textAt('Projetos/Antiga.md')).toBe('minha');
	});

	it('also while the owner keeps the shared folder private, a mark from before it was refused', async () => {
		await setFolderFlags(ana, 'Trabalho/Obra', { isPrivate: true });
		expect(await rootNow()).toBeNull();
		await expect(ws.writeNote(site, 'Projetos/Obra/x.md', 'x')).rejects.toMatchObject(exists);
		await setFolderFlagsById(ana, await folderId(ana, 'Trabalho/Obra'), { isPrivate: false });
		expect(await rootNow()).toBe('Projetos/Obra');
	});

	it('and a folder an earlier release put there stays in sight', async () => {
		await db.insert(folder).values({ ownerId: rui, path: 'Projetos/obra' });
		await db.insert(note).values({ ownerId: rui, path: 'Projetos/obra/Minha.md', content: 'x' });
		expect(await rootNow()).toBe('@Obra');
		expect(await textAt('Projetos/obra/Minha.md')).toBe('x');
		expect(await textAt('@Obra/Medidas.md')).toBe('medidas');
	});
});

describe('the folder that holds a placed share', () => {
	it('takes the place along when it is renamed or moved, and links by the old one get the name', async () => {
		await place('Projetos/Casa');
		await ws.writeNote(site, 'Nota.md', '[[Projetos/Casa/Obra/Plano]]');
		await ws.writeNote(site, 'Projetos/Casa/Lista.md', '[[Projetos/Casa/Obra/Medidas|m]]');
		const r = await ws.renameFolder(site, 'Projetos/Casa', 'Arquivo/Casa');
		expect(r.updatedLinks).toEqual(['Arquivo/Casa/Lista.md', 'Nota.md']);
		expect(await rootNow()).toBe('Arquivo/Casa/Obra');
		expect(await textAt('Nota.md')).toBe('[[@Obra/Plano]]');
		expect(await textAt('Arquivo/Casa/Lista.md')).toBe('[[@Obra/Medidas|m]]');
		expect(await textAt('Arquivo/Casa/Obra/Medidas.md')).toBe('medidas');
		expect((await ws.renameFolder(site, 'Arquivo', 'Tudo')).updatedLinks).toEqual([]);
		expect(await rootNow()).toBe('Tudo/Casa/Obra');
	});

	it('lets the share go back to the default place when it is deleted', async () => {
		await place('Projetos/Casa');
		await ws.writeNote(site, 'Nota.md', '[[Projetos/Casa/Obra/Plano]]');
		await ws.writeNote(site, 'Projetos/Minha.md', '[[Projetos/Casa/Obra/Plano]]');
		const r = await ws.deleteFolder(site, 'Projetos');
		expect(r.deleted).toEqual(['Projetos/Minha.md']);
		expect(await rootNow()).toBe('@Obra');
		expect(await textAt('@Obra/Plano.md')).toContain('plano');
		expect(await textAt('Nota.md')).toBe('[[@Obra/Plano]]');
		expect(await listTrash(ana)).toEqual([]);
	});

	it('is not empty for delete_folder without recursive', async () => {
		await place('Projetos/Casa');
		const plain = await callTool(agent(), 'delete_folder', { path: 'Projetos/Casa' });
		expect(plain.isError).toBe(true);
		expect(plain.text).toContain('holds 0 notes and 0 sub-folders, and 1 folder other people');
		expect(await rootNow()).toBe('Projetos/Casa/Obra');
		const all = await callTool(agent(), 'delete_folder', {
			path: 'Projetos/Casa',
			recursive: true
		});
		expect(all.isError).toBe(false);
		expect(all.text).toMatch(
			/^Deleted the folder Projetos\/Casa\.\nShared folders that were in it/
		);
		expect(await rootNow()).toBe('@Obra');
	});

	it('does not make the shared folder itself one to rename or delete', async () => {
		await place('Projetos');
		await expect(ws.deleteFolder(site, 'Projetos/Obra')).rejects.toMatchObject({
			reason: 'mount_root'
		});
		await expect(ws.renameFolder(site, 'Projetos/Obra', 'Projetos/Obra/A')).rejects.toMatchObject({
			reason: 'mount_root'
		});
		await expect(ws.renameFolder(site, 'Projetos/Obra', 'Projetos/Nova')).rejects.toMatchObject({
			reason: 'across'
		});
		const tool = await callTool(agent(), 'delete_folder', {
			path: 'Projetos/Obra',
			recursive: true
		});
		expect(tool.isError).toBe(true);
	});

	it('can be shared, and the people it is shared with see nothing of the share in it', async () => {
		await place('Projetos/Casa');
		const eva = await createUser('Eva');
		await shareAccepted({
			ownerId: rui,
			folderId: await folderId(rui, 'Projetos'),
			email: await emailOf(eva),
			access: 'write'
		});
		const her = siteScope(eva);
		expect((await ws.listFolders(her)).map((f) => f.path)).toEqual(['@Projetos', '@Projetos/Casa']);
		expect(await ws.listNotes(her)).toEqual([]);
		expect(await ws.searchNotes(her, 'plano')).toEqual([]);
		// What she would see of a private folder there, word for word.
		await ws.createFolder(site, 'Projetos/Casa/Segredo');
		await mark('Projetos/Casa/Segredo', { isPrivate: true });
		const answer = (name: string) =>
			Promise.all(
				[
					ws.readNote(her, `@Projetos/Casa/${name}/Plano.md`),
					ws.writeNote(her, `@Projetos/Casa/${name}/Nova.md`, 'x'),
					ws.createFolder(her, `@Projetos/Casa/${name}`),
					ws.createFolder(her, `@Projetos/Casa/${name}/A`)
				].map((p) =>
					p.then(
						() => 'ok',
						(err: Error) => err.message.replace(name, '…')
					)
				)
			);
		expect(await answer('Obra')).toEqual(await answer('Segredo'));
		await mark('Projetos/Casa/Segredo', { isPrivate: false });
		await ws.deleteFolder(site, 'Projetos/Casa/Segredo');
		for (const change of [
			() => ws.renameFolder(her, '@Projetos/Casa', '@Projetos/Lar'),
			() => ws.deleteFolder(her, '@Projetos/Casa'),
			() => ws.deleteFolder(her, '@Projetos/Casa', { emptyOnly: true })
		]) {
			await expect(change()).rejects.toMatchObject({ reason: 'hidden' });
		}
		expect(await rootNow()).toBe('Projetos/Casa/Obra');
	});
});

describe('the assistants of the person', () => {
	const instructions = async (scope: Scope) =>
		connectorInstructions(scope, await listSkills(scope), await mountsForScope(scope));

	it('get the same path at every place, also for a path of the place', async () => {
		const before = await instructions(agent());
		expect(before).toContain('appear as @name/…');
		expect(before).toContain('"@Obra" (read and write)');
		await place('Projetos');
		expect(await instructions(agent())).toBe(before);
		const read = await callTool(agent(), 'read_note', { path: 'Projetos/Obra/Plano.md' });
		expect(read.text).toContain('[path: "@Obra/Plano.md"');
		const written = await callTool(agent(), 'write_note', {
			path: 'Projetos/Obra/Do agente.md',
			content: 'x'
		});
		expect(written.text).toBe('Created @Obra/Do agente.md (version 1)');
		const listed = await callTool(agent(), 'list_notes', { folder: 'Projetos' });
		expect(listed.text).toContain('@Obra/Plano.md');
		const folders = await callTool(agent(), 'list_folders', {});
		expect(folders.text).toContain('- @Obra/ (3) [in Projetos/]\n- @Obra/Fotos/ (1)\n');
		const found = await callTool(agent(), 'search_notes', { query: 'medidas' });
		expect(found.text).toContain('@Obra/Medidas.md');
	});

	it('do not reach the activation of the person with a note of the share', async () => {
		await place('Projetos');
		await callTool(agent(), 'write_note', { path: 'Projetos/Obra/A.md', content: 'x' });
		const first = async () =>
			(await db.select().from(userMilestone).where(eq(userMilestone.userId, rui)))[0]
				?.firstAgentNotePath ?? null;
		// The counts are written after the answer: the own note is the first one they see.
		const token = await createApiToken({
			userId: rui,
			name: 'Script',
			access: 'write',
			folderIds: 'all'
		});
		const scope = (await scopeForApiToken(token.token))!;
		await callTool(scope, 'write_note', { path: 'Projetos/Obra/B.md', content: 'x' });
		await callTool(scope, 'write_note', { path: 'Projetos/Minha.md', content: 'x' });
		await expect.poll(first).toBe('Projetos/Minha.md');
	});

	it.each(['Projetos/Casa', 'Projetos'])(
		'see nothing of a share in a private folder, marked at %s',
		async (marked) => {
			await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Skills/regra.md', 'regra secreta');
			const [set] = await sharedSkills(site);
			await acceptShareSkills(rui, shareId, set.fingerprint);
			await place('Projetos/Casa');
			expect((await listSkills(agent())).map((s) => s.name)).toContain('regra');
			await mark(marked, { isPrivate: true });
			const limited = agent({
				folderPaths: ['Projetos'],
				sharedFolderIds: [await folderId(ana, 'Trabalho/Obra')]
			});
			for (const scope of [agent(), limited]) {
				expect(await mountsForScope(scope)).toEqual([]);
				expect(await ws.listNotes(scope)).toEqual([]);
				expect(await ws.listTags(scope)).toEqual([]);
				expect(await ws.searchNotes(scope, 'plano')).toEqual([]);
				expect((await ws.listFolders(scope)).some((f) => f.shared)).toBe(false);
				expect((await listSkills(scope)).map((s) => s.name)).not.toContain('regra');
				expect(await instructions(scope)).not.toContain('Obra');
				expect((await startSession(scope, 'Obra')).folder).toBeNull();
				for (const path of ['Projetos/Casa/Obra/Plano.md', '@Obra/Plano.md']) {
					const r = await callTool(scope, 'read_note', { path });
					expect(r.text).toMatch(/^not_found/);
					expect((await callTool(scope, 'write_note', { path, content: 'x' })).text).toMatch(
						/^not_found/
					);
				}
			}
			// The person on the site keeps it, and no connection can choose it.
			expect(await textAt('Projetos/Casa/Obra/Medidas.md')).toBe('medidas');
			const choices = ws.scopeChoices(await ws.listFolders(site)).map((c) => c.path);
			expect(choices).not.toContain('Projetos/Casa/Obra');
		}
	);

	it('only read a share in a protected folder, and cannot take it out', async () => {
		await place('Projetos/Casa');
		await mark('Projetos', { isProtected: true });
		const path = 'Projetos/Casa/Obra/Medidas.md';
		expect(await textAt(path, agent())).toBe('medidas');
		expect((await callTool(agent(), 'write_note', { path, content: 'x' })).text).toMatch(
			/^read_only/
		);
		expect(await ws.canChangeNote(agent(), path)).toBe(false);
		expect((await callTool(agent(), 'list_folders', {})).text).toContain(
			'- @Obra/ (2) [read-only] [in Projetos/Casa/]'
		);
		expect(await instructions(agent())).toContain('"@Obra" (read only)');
		await ws.createFolder(site, 'Livre');
		for (const parent of [null, 'Livre']) {
			await expect(place(parent, agent())).rejects.toMatchObject({ reason: 'protected' });
		}
		await ws.writeNote(site, path, 'do Rui');
		expect(await textAt(path)).toBe('do Rui');
	});

	it('place a share only with write access, in a folder they see and can change', async () => {
		await ws.createFolder(site, 'Diário');
		await ws.createFolder(site, 'Fixa');
		await mark('Diário', { isPrivate: true });
		await mark('Fixa', { isProtected: true });
		await expect(place('Projetos', agent({ canWrite: false }))).rejects.toMatchObject({
			code: 'read_only'
		});
		const refusal = (parent: string) =>
			place(parent, agent()).then(
				() => 'placed',
				(err: Error) => err.message.replace(parent, '…')
			);
		expect(await refusal('Diário')).not.toBe('placed');
		expect(await refusal('Diário')).toBe(await refusal('Nada'));
		await expect(place('Fixa', agent())).rejects.toMatchObject({ reason: 'protected' });
		const limited = agent({
			folderPaths: ['Projetos/Casa'],
			sharedFolderIds: [await folderId(ana, 'Trabalho/Obra')]
		});
		await expect(place('Projetos', limited)).rejects.toMatchObject({ code: 'not_found' });
		expect((await place('Projetos/Casa', limited)).place).toBe('Projetos/Casa');
	});

	it('with a limited connection see a share in their folders, or chosen on its own', async () => {
		const token = async (folderIds: string[]) => {
			const made = await createApiToken({ userId: rui, name: 'T', access: 'write', folderIds });
			return (await scopeForApiToken(made.token))!;
		};
		const projects = await token([await folderId(rui, 'Projetos')]);
		const chosen = await token([await folderId(ana, 'Trabalho/Obra')]);
		const other = await token([await folderId(rui, 'Projetos/Casa')]);
		expect(await rootNow(projects)).toBeNull();
		expect(await rootNow(chosen)).toBe('@Obra');
		await place('Projetos');
		expect(await rootNow(projects)).toBe('@Obra');
		expect(await textAt('Projetos/Obra/Medidas.md', projects)).toBe('medidas');
		expect(await rootNow(chosen)).toBe('@Obra');
		// The one that does not see the folder around the share is not told its name.
		const listed = async (scope: Scope) => (await callTool(scope, 'list_folders', {})).text;
		expect(await listed(projects)).toContain('- @Obra/ (2) [in Projetos/]');
		expect(await listed(chosen)).toContain('- @Obra/ (2)\n');
		expect(await listed(chosen)).not.toContain('Projetos');
		expect((await startSession(chosen, 'xyz')).folders).toEqual(['@Obra']);
		expect((await startSession(projects, 'xyz')).folders).toEqual(['Projetos']);
		expect(await rootNow(other)).toBeNull();
		await expect(textAt('Projetos/Obra/Medidas.md', other)).rejects.toMatchObject({
			code: 'not_found'
		});
		const [row] = await db
			.select({ id: connection.id })
			.from(connection)
			.where(eq(connection.id, chosen.connectionId!));
		const shown = (await listConnections(rui)).find((c) => c.id === row.id);
		expect(shown?.folders).toEqual([{ path: 'Projetos/Obra', kind: 'share' }]);
	});

	it('learn nothing about the folder around a share when they do not see it', async () => {
		await place('Projetos/Casa');
		const limited = agent({
			folderPaths: ['Receitas'],
			sharedFolderIds: [await folderId(ana, 'Trabalho/Obra')]
		});
		expect(await textAt('@Obra/Medidas.md', limited)).toBe('medidas');
		/** The answer of a tool about a folder, with another name in place of the folder's. */
		const answer = async (folder: string, name: string, args: (at: string) => object) => {
			const r = await callTool(limited, name, args(folder) as Record<string, unknown>);
			return JSON.stringify(r.text)
				.replaceAll(folder, '…')
				.replace(/[0-9a-f]{8,}/g, 'code');
		};
		const calls: [string, (at: string) => object][] = [
			['list_notes', (folder) => ({ folder })],
			['list_notes', (name) => ({ name })],
			['search_notes', (query) => ({ query })],
			['list_notes', (at) => ({ folder: `${at}/Casa` })],
			['list_notes', (at) => ({ folder: `${at}/Casa/Obra` })],
			['start_session', (topic) => ({ topic })],
			['start_session', (at) => ({ topic: `${at}/Casa/Obra` })],
			['read_note', (at) => ({ path: `${at}/Casa/Obra/Medidas.md` })],
			['get_note_metadata', (at) => ({ path: `${at}/Casa/Obra/Medidas.md` })],
			['write_note', (at) => ({ path: `${at}/Casa/Obra/Nova.md`, content: 'x' })],
			['write_note', (at) => ({ path: `${at}/Casa/Obra.md`, content: 'x' })],
			['move_note', (at) => ({ from: '@Obra/Medidas.md', to: `${at}/Casa/Obra/M.md` })],
			['delete_note', (at) => ({ path: `${at}/Casa/Obra/Medidas.md` })],
			['delete_folder', (at) => ({ path: `${at}/Casa/Obra` })],
			['move_folder', (at) => ({ folder: `${at}/Casa/Obra`, into: 'Receitas' })],
			['move_folder', (at) => ({ folder: '@Obra', into: `${at}/Casa` })],
			['get_skill', (at) => ({ name: `${at}/Casa/Obra/Skills/regra.md` })]
		];
		for (const [name, args] of calls) {
			expect(await answer('Projetos', name, args), `${name} ${JSON.stringify(args('…'))}`).toBe(
				await answer('Nada', name, args)
			);
		}
		expect(await ws.listNotes(limited, { folder: 'Projetos' })).toEqual([]);
		// Nor about an earlier name of the share there.
		await ws.renameFolder(siteScope(ana), 'Trabalho/Obra', 'Trabalho/Quinta');
		expect(await textAt('Projetos/Casa/Obra/Medidas.md', agent())).toBe('medidas');
		expect(await textAt('@Obra/Medidas.md', limited)).toBe('medidas');
		await expect(textAt('Projetos/Casa/Obra/Medidas.md', limited)).rejects.toMatchObject({
			code: 'not_found'
		});
		// A change of the place still knows where the share was.
		await ws.placeSharedFolder(limited, '@Quinta', null);
		expect(await rootNow()).toBe('@Quinta');
	});

	it.each([
		['at the top', ''],
		['in a folder they see', 'Receitas']
	])('learn it from no link when they put the share %s', async (_, into) => {
		await place('Projetos/Casa');
		await ws.renameFolder(siteScope(ana), 'Trabalho/Obra', 'Trabalho/Quinta');
		await ws.createFolder(site, 'Receitas');
		const sharedFolderIds = [await folderId(ana, 'Trabalho/Quinta')];
		const limited = agent({ folderPaths: ['Receitas'], sharedFolderIds });
		const guesses =
			'[[Projetos/Casa/Quinta/Plano]] [[projetos/casa/quinta/Plano]] [[Projetos/Casa/Obra/Plano]] [[Nada/Quinta/Plano]]';
		const path = 'Receitas/Palpites.md';
		await callTool(limited, 'write_note', { path, content: guesses });
		const moved = await callTool(limited, 'move_folder', { folder: '@Quinta', into });
		expect(moved.isError).toBe(false);
		expect(moved.text).not.toContain('Links updated');
		expect((await callTool(limited, 'read_note', { path })).text).toContain(guesses);
		expect((await ws.readNote(site, path)).version).toBe(1);
		expect(await rootNow()).toBe(into ? 'Receitas/Quinta' : '@Quinta');

		// One that sees the folder has its links written again.
		await place('Projetos/Casa', site, '@Quinta');
		const seeing = agent({ folderPaths: ['Receitas', 'Projetos'], sharedFolderIds });
		const again = await callTool(seeing, 'move_folder', { folder: '@Quinta', into });
		expect(again.text).toContain(`Links updated in: ${path}.`);
		expect(await textAt(path)).toBe(
			'[[@Quinta/Plano]] [[@Quinta/Plano]] [[@Quinta/Plano]] [[Nada/Quinta/Plano]]'
		);
	});
});

describe('the trust in the text of a placed share', () => {
	beforeEach(async () => {
		await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Skills/regra-da-ana.md', 'regra da Ana');
		await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Playbook.md', 'lê o plano');
	});
	const names = async () => (await listSkills(agent())).map((s) => s.name);
	const session = async (topic: string) =>
		(await callTool(agent(), 'start_session', { topic })).text;

	it('needs the same acceptance at every place, and keeps the one it has', async () => {
		await place('Projetos');
		expect(await names()).not.toContain('regra-da-ana');
		expect(await session('Obra')).not.toContain('regra da Ana');
		expect(await session('Obra')).not.toContain('## Playbook');
		await expect(getSkill(agent(), 'Projetos/Obra/Skills/regra-da-ana.md')).rejects.toMatchObject({
			code: 'not_found'
		});
		const [set] = await sharedSkills(site);
		expect(set.accepted).toBe(false);
		await acceptShareSkills(rui, shareId, set.fingerprint);
		for (const parent of ['Projetos/Casa', null, 'Projetos']) {
			await place(parent);
			expect(await names(), String(parent)).toContain('regra-da-ana');
		}
		const skill = await getSkill(agent(), 'Projetos/Obra/Skills/regra-da-ana.md');
		expect(skill).toMatchObject({ source: 'share', folder: '@Obra', sourceName: 'Ana' });
		expect(await session('Obra')).toContain('[path: "@Obra/Playbook.md"]');
		await ws.writeNote(siteScope(ana), 'Trabalho/Obra/Playbook.md', 'outro');
		expect(await names()).not.toContain('regra-da-ana');
		expect(await session('Obra')).not.toContain('## Playbook');
	});

	it('keeps the rules of the two notebooks apart in a session', async () => {
		await ws.writeNote(site, 'Projetos/Skills/regra-do-rui.md', 'regra do Rui');
		const [set] = await sharedSkills(site);
		await acceptShareSkills(rui, shareId, set.fingerprint);
		await place('Projetos');
		expect(await session('Obra')).toContain('regra da Ana');
		expect(await session('Obra')).not.toContain('regra do Rui');
		expect(await session('Projetos')).toContain('regra do Rui');
		expect(await session('Projetos')).not.toContain('regra da Ana');
	});

	it('never lets the share take a topic one of the person’s own folders answers', async () => {
		await ws.createFolder(site, 'Arquivo/Obra antiga');
		await place('Projetos');
		expect((await startSession(agent(), 'Obra')).folder).toBe('Arquivo/Obra antiga');
	});

	it('names the shares in the folder of a session, as data and with whose rules they follow', async () => {
		await ws.writeNote(site, 'Projetos/Skills/regra-do-rui.md', 'regra do Rui');
		await ws.writeNote(siteScope(ana), 'Jardim/Rosas.md', 'x');
		await shareAlso('Jardim', 'read');
		const list = async (topic: string, scope = agent()) =>
			(await startSession(scope, topic)).shared;
		expect(await list('Projetos')).toEqual([]);
		expect(await session('Projetos')).not.toContain('other people shared');
		await place('Projetos/Casa');
		await ws.placeSharedFolder(site, '@Jardim', 'Projetos');
		const both = [
			{ path: '@Jardim', access: 'read' },
			{ path: '@Obra', access: 'write' }
		];
		expect((await list('Projetos')).sort((a, b) => a.path.localeCompare(b.path))).toEqual(both);
		expect(await list('Casa')).toEqual([both[1]]);
		// The folder itself and what is below it are no folders in it.
		expect(await list('Projetos/Casa/Obra')).toEqual([]);
		expect(await session('Casa')).toMatch(
			/## Folders other people shared, placed in this folder\nThe rules of this folder do not apply in them: each one has its own\. Before you work in one, call start_session with its path\.\n<<<begin folder list \w+>>>\n- @Obra\/\n<<<end folder list \w+>>>/
		);
		expect(await session('Projetos')).toContain('- @Jardim/ [read-only]');
		const inside = await session('Projetos/Casa/Obra');
		expect(inside).toContain('# Session: "@Obra/"');
		expect(inside).not.toContain('regra do Rui');

		await ws.createFolder(site, 'Projetos/Fechada');
		await ws.placeSharedFolder(site, 'Projetos/Jardim', 'Projetos/Fechada');
		await mark('Projetos/Fechada', { isPrivate: true });
		expect(await list('Projetos')).toEqual([both[1]]);
		expect(await session('Projetos')).not.toContain('Jardim');
		expect(await list('Casa', agent({ folderPaths: ['Projetos/Casa'] }))).toEqual([both[1]]);
	});

	it('starts a session in a share by its path, beside a folder whose path holds that one', async () => {
		await ws.createFolder(site, 'Arquivo/Projetos/Obra');
		await place('Projetos');
		for (const topic of ['Projetos/Obra', '@Obra']) {
			expect((await startSession(agent(), topic)).folder, topic).toBe('@Obra');
		}
		expect((await startSession(agent(), 'Obra')).folder).toBe('Arquivo/Projetos/Obra');
	});

	it('leaves the rules of the share to its owner', async () => {
		await place('Projetos');
		for (const path of ['Projetos/Obra/Skills/nova.md', 'Projetos/Obra/Playbook.md']) {
			await expect(ws.writeNote(site, path, 'x'), path).rejects.toMatchObject({
				reason: 'skills_share'
			});
		}
	});

	it('tells the site whose notebook refused a change', async () => {
		await place('Projetos');
		const refused = await ws
			.writeNote(site, 'Projetos/Obra/Playbook.md', 'x')
			.catch((err: unknown) => err);
		expect(refused).toMatchObject({ inMount: true });
		expect(siteFailure(refused, 'Projetos/Obra/Playbook.md', 'a test').status).toBe(400);
		const own = await ws.writeNote(site, 'Projetos/Obra.md', 'x').catch((err: unknown) => err);
		expect(own).toMatchObject({ inMount: false });
	});
});

describe('a share that is not accepted', () => {
	it('has no place', async () => {
		await ws.writeNote(siteScope(ana), 'Jardim/Plantas.md', 'x');
		const { share: pending } = await createShare({
			ownerId: ana,
			folderId: await folderId(ana, 'Jardim'),
			email: await emailOf(rui),
			access: 'read'
		});
		const { placeShare } = await import('#lib/server/notes/service.ts');
		await expect(placeShare(site, pending.id, 'Projetos')).rejects.toMatchObject({
			code: 'not_found'
		});
	});
});
