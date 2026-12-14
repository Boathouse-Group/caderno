import { eq } from 'drizzle-orm';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { folderSharedWith, shareAccepted } from '../../../../../tests/helpers/sharing';
import { createUser } from '../../../../../tests/helpers/users';
import { moveWarningKey } from '#lib/notes/folder-move.ts';
import { buildTree, type TreeFolder } from '#lib/notes/tree.ts';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import { share, user } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { load as layoutLoad } from '../../+layout.server';
import { actions, load } from './+page.server';
import Page from './+page.svelte';
import type { LayoutData } from '../../$types';
import type { PageData } from './$types';

/*
 * Ana shares `Obra` with Rui. Rui gives it a place in the own notebook from its page, with the
 * dialog that renames or moves the other folders, and deletes folders that hold it.
 */

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/folder'), form: null, status: 200, state: {} },
	navigating: { to: null },
	updated: { current: false }
}));

const locale = getLocale;
let rui: string;
let ana: string;
let site: Scope;

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	({ ownerId: ana } = await folderSharedWith(rui, 'Obra'));
	await ws.createFolder(site, 'Projetos/Casa');
	await ws.createFolder(site, 'Diário');
	await ws.createFolder(site, 'Fixa');
	await ws.createFolder(site, 'Skills/Textos');
	await ws.createFolder(site, 'Projetos/Skills');
	await service.setFolderFlags(rui, 'Diário', { isPrivate: true });
	await service.setFolderFlags(rui, 'Fixa', { isProtected: true });
});
afterEach(() => overwriteGetLocale(locale));

const event = (path: string, userId = rui, query = '') => ({
	params: { path },
	url: new URL(`http://localhost/folder/x${query}`),
	locals: { user: { id: userId, name: 'Rui', email: 'rui@example.test' } },
	cookies: { get: () => undefined },
	depends: () => undefined
});

const open = async (path: string, userId = rui, query = '') =>
	(await load(event(path, userId, query) as never)) as PageData;

type Answer = {
	status: number;
	location?: string;
	data?: { error?: { code: string }; move: { name: string; parent: string; confirm?: string } };
};

/** Posts the form of the dialog, as a browser without scripts does too. */
async function move(path: string, fields: Record<string, string>): Promise<Answer> {
	const post = {
		...event(path),
		request: new Request('http://localhost/folder/x?/rename', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams(fields)
		})
	};
	return Promise.resolve(actions.rename(post as never)).catch((e: Answer) => e) as Promise<Answer>;
}

/** The page's HTML with its data, in English. */
function html(data: PageData, form: unknown = null): string {
	overwriteGetLocale(() => 'en');
	return render(Page as never, { props: { data, form, params: {} } as never }).body;
}

const rootNow = async (scope = site) =>
	(await ws.listFolders(scope)).find((f) => f.shared && f.path === f.shared.root)?.path;

async function readOnly() {
	await db.update(share).set({ access: 'read' }).where(eq(share.granteeId, rui));
}

describe('the page of a folder shared with the person', () => {
	it('offers the top and the own folders that can take it, and only its place', async () => {
		const data = await open('@Obra');
		expect(data).toMatchObject({ canPlace: true, canChange: false, own: null, canShare: false });
		expect(data.moveParents).toEqual([
			'',
			...(await ws.listFolders(site))
				.filter((f) => !f.shared && !f.path.includes('Skills'))
				.map((f) => f.path)
		]);
		expect(data.moveParents).toEqual(
			expect.arrayContaining(['Projetos', 'Projetos/Casa', 'Diário', 'Fixa'])
		);
		const body = html(data);
		expect(body).toMatch(/data-testid="folder-rename"[^>]*>[\s\S]*?Move\s*<\/a>/);
		expect(body).not.toContain('Rename');
		expect(body).not.toContain('data-testid="folder-delete"');
	});

	it('offers a folder the person shares, and a share the person only reads can move', async () => {
		const [id] = await service.folderIdsByPath(rui, ['Projetos']);
		await shareAccepted({
			ownerId: rui,
			folderId: id,
			email: `${await createUser()}@example.test`,
			access: 'read'
		});
		await readOnly();
		const data = await open('@Obra');
		expect(data).toMatchObject({ canPlace: true, canCreate: false });
		expect(data.moveParents).toContain('Projetos');
		expect(await move('@Obra', { parent: 'Projetos' })).toMatchObject({
			status: 303,
			location: '/folder/Projetos/Obra?moved=0&links=0&place=1'
		});
	});

	it('has the form in the page without scripts, with no name in it', async () => {
		const body = html(await open('@Obra', rui, '?move'));
		const form = body.split('data-testid="move-in-page"')[1].split('</form>')[0];
		expect(form).toContain('Move this shared folder');
		expect(form).toContain('Only its place in your notebook changes.');
		expect(form).not.toContain('name="name"');
		expect(form).toContain('<select');
		expect(form).toMatch(/<option value=""[^>]*>Top of the notebook/);
	});

	it('gives no control to the team space, nor to a share that has nowhere to go', async () => {
		const name = `Equipa ${rui.slice(0, 5)}`;
		await createTeam({ creatorId: rui, name, trial: true });
		const team = `@${(await teamFor(rui))!.mount}`;
		const data = await open(team);
		expect(data).toMatchObject({ canPlace: false, canChange: false, moveParents: [] });
		expect(html(data)).not.toContain('data-testid="folder-rename"');
		// A folder in the space, and one in the share, still move only inside it.
		await ws.createFolder(site, `${team}/Atas`);
		await ws.createFolder(site, '@Obra/Dentro');
		expect((await open(`${team}/Atas`)).moveParents).toEqual([team]);
		expect((await open('@Obra/Dentro')).moveParents).toEqual(['@Obra']);
		expect((await open('@Obra')).moveParents).not.toContain(team);
		expect(await move(team, { name, parent: 'Projetos' })).toMatchObject({
			status: 400,
			data: { error: { code: 'across' } }
		});
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain(team);

		await folderSharedWith(rui, 'Skills');
		expect(await open('@Skills')).toMatchObject({ canPlace: false, moveParents: [] });
	});
});

describe('the dialog of a folder shared with the person', () => {
	it('puts it in a folder and back at the top, and the links follow', async () => {
		await ws.writeNote(site, 'Índice.md', 'Ver [[@Obra/Plano]].');
		expect(await move('@Obra', { parent: 'Projetos/Casa' })).toMatchObject({
			status: 303,
			location: '/folder/Projetos/Casa/Obra?moved=0&links=1&place=1'
		});
		expect((await ws.readNote(site, 'Índice.md')).content).toBe(
			'Ver [[Projetos/Casa/Obra/Plano]].'
		);
		const data = await open('Projetos/Casa/Obra');
		expect(data).toMatchObject({ canPlace: true, path: 'Projetos/Casa/Obra' });
		expect(data.moveParents).toContain('Projetos/Casa');
		expect(await move('Projetos/Casa/Obra', { parent: '' })).toMatchObject({
			status: 303,
			location: '/folder/%40Obra?moved=0&links=1&place=1'
		});
		expect(await rootNow()).toBe('@Obra');
		// The owner's folder never moved.
		expect((await ws.listFolders(siteScope(ana))).map((f) => f.path)).toContain('Obra');
	});

	it('never takes a name for it', async () => {
		await move('@Obra', { name: 'Outro nome', parent: 'Projetos' });
		expect(await rootNow()).toBe('Projetos/Obra');
		expect((await ws.listFolders(siteScope(ana))).map((f) => f.path)).not.toContain('Outro nome');
	});

	it('works from a page that has the address of before', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		expect(await move('@Obra', { parent: 'Projetos/Casa' })).toMatchObject({ status: 303 });
		expect(await rootNow()).toBe('Projetos/Casa/Obra');
	});

	it('leaves a folder of the own with the name a share had before to the rename', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		await ws.renameFolder(siteScope(ana), 'Obra', 'Reforma');
		expect(await rootNow()).toBe('Projetos/Reforma');
		await ws.createFolder(site, 'Projetos/Obra');
		expect(await move('Projetos/Obra', { name: 'Minha', parent: 'Projetos' })).toMatchObject({
			status: 303
		});
		expect((await ws.listFolders(site)).map((f) => f.path)).toEqual(
			expect.arrayContaining(['Projetos/Minha', 'Projetos/Reforma'])
		);
	});

	it.each([
		['a folder has the name', 'exists', () => ws.createFolder(site, 'Projetos/Obra'), 'Projetos'],
		[
			'a note has the name',
			'exists',
			() => ws.writeNote(site, 'Projetos/Obra.md', 'x'),
			'Projetos'
		],
		['it is there already', 'same', () => null, ''],
		['the place is a Skills folder', 'among_skills', () => null, 'Projetos/Skills'],
		['the place is not there', 'not_found', () => null, 'Nada'],
		[
			'the path gets too long',
			'too_long',
			() => ws.createFolder(site, 'x'.repeat(510)),
			'x'.repeat(510)
		],
		['the place is in a share', 'across', () => folderSharedWith(rui, 'Horta'), '@Horta']
	])('says why when %s', async (_, code, before, parent) => {
		await before();
		const answer = await move('@Obra', { parent });
		expect(answer.status).toBe(code === 'not_found' ? 404 : 400);
		expect(answer.data).toEqual({ error: { code }, move: { name: 'Obra', parent } });
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain('@Obra');
	});

	it('says why in the page for a browser without scripts', async () => {
		await ws.createFolder(site, 'Projetos/Obra');
		const { data: form } = await move('@Obra', { parent: 'Projetos' });
		const body = html(await open('@Obra'), form);
		const shown = body.split('data-testid="move-in-page"')[1];
		expect(shown).toContain(
			'That folder already has something with this name. Choose another folder.'
		);
		expect(shown).toMatch(/<option value="Projetos" selected/);
	});

	it('answers a place that is too long to be a path with a refusal', async () => {
		expect(await move('@Obra', { parent: 'x'.repeat(601) })).toMatchObject({
			status: 400,
			data: { error: { code: 'not_found' } }
		});
	});
});

describe('the warnings about what assistants see and do', () => {
	const said = async (parent: string) => {
		const root = (await rootNow())!;
		const all = (await open(root)).moveWarnings[parent];
		return Object.entries(all)
			.filter(([, value]) => value)
			.map(([name]) => name);
	};
	const place = (parent: string | null) =>
		rootNow().then((root) => ws.placeSharedFolder(site, root!, parent));

	it('come before a private or a protected folder, in and out', async () => {
		await ws.createFolder(site, 'Diário/Dentro');
		expect(await said('Projetos')).toEqual([]);
		expect(await said('')).toEqual([]);
		expect(await said('Diário')).toEqual(['entersPrivate']);
		expect(await said('Diário/Dentro')).toEqual(['entersPrivate']);
		expect(await said('Fixa')).toEqual(['entersProtected']);
		await place('Diário');
		expect(await said('Projetos')).toEqual(['leavesPrivate']);
		expect(await said('')).toEqual(['leavesPrivate']);
		expect(await said('Diário/Dentro')).toEqual([]);
		expect(await said('Fixa')).toEqual(['leavesPrivate', 'entersProtected']);
		await place('Fixa');
		expect(await said('Projetos')).toEqual(['leavesProtected']);
		expect(await said('Diário')).toEqual(['entersPrivate']);
	});

	it('say nothing of a protected folder when assistants could only read the share', async () => {
		await readOnly();
		expect(await said('Fixa')).toEqual([]);
		expect(await said('Diário')).toEqual(['entersPrivate']);
		await place('Fixa');
		expect(await said('')).toEqual([]);
		// The same when the owner protects the folder.
		await place(null);
		await db.update(share).set({ access: 'write' }).where(eq(share.granteeId, rui));
		await service.setFolderFlags(ana, 'Obra', { isProtected: true });
		expect(await said('Fixa')).toEqual([]);
	});

	it.each([
		[
			'Diário',
			'move-warning-hidden',
			'This folder goes into a private folder: your assistants will no longer see it.'
		],
		[
			'Fixa',
			'move-warning-read',
			'This folder goes into a protected folder: your assistants will only be able to read it.'
		]
	])('stop the move into %s until the person saves again', async (parent, testid, text) => {
		const first = await move('@Obra', { parent });
		expect(first.status).toBe(409);
		expect(await rootNow()).toBe('@Obra');
		const confirm = first.data!.move.confirm!;
		expect(confirm).toBe(moveWarningKey((await open('@Obra')).moveWarnings[parent]));
		const body = html(await open('@Obra'), first.data);
		expect(body.split(`data-testid="${testid}"`)[1]).toContain(text);
		// The confirmation of another place is not one for this.
		expect((await move('@Obra', { parent, confirm: '[["leavesPrivate",true]]' })).status).toBe(409);
		expect((await move('@Obra', { parent, confirm })).status).toBe(303);
		expect(await rootNow()).toBe(`${parent}/Obra`);

		const back = await move(`${parent}/Obra`, { parent: '' });
		expect(back.status).toBe(409);
		expect(html(await open(`${parent}/Obra`), back.data)).toContain(
			parent === 'Diário'
				? 'This folder leaves a private folder: your assistants will see it.'
				: 'This folder leaves a protected folder: your assistants will be able to change it.'
		);
		await move(`${parent}/Obra`, { parent: '', confirm: back.data!.move.confirm! });
		expect(await rootNow()).toBe('@Obra');
	});
});

describe('where a placed share shows', () => {
	const tree = async () => {
		const { folders, notes } = (await layoutLoad(event('') as never)) as LayoutData;
		return buildTree(folders, notes);
	};
	const inside = (folder: TreeFolder, name: string): TreeFolder | undefined =>
		folder.items.find((item): item is TreeFolder => 'items' in item && item.name === name);

	it('is the place in the tree and the list of the folder, right after the move', async () => {
		expect(inside(await tree(), 'Obra')).toMatchObject({ path: '@Obra' });
		await move('@Obra', { parent: 'Projetos' });
		const now = await tree();
		expect(inside(now, 'Obra')).toBeUndefined();
		expect(inside(inside(now, 'Projetos')!, 'Obra')).toMatchObject({
			path: 'Projetos/Obra',
			shared: { kind: 'share', ownerName: 'Ana' }
		});
		expect((await open('Projetos')).subfolders).toContainEqual({
			path: 'Projetos/Obra',
			shared: { kind: 'share', ownerName: 'Ana', root: 'Projetos/Obra' }
		});
	});
});

describe('the folder that holds placed shares', () => {
	beforeEach(async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos/Casa');
	});

	it('names them, at any depth, and a delete sends them back to the top', async () => {
		expect((await open('Projetos')).heldShares).toEqual(['Obra']);
		expect((await open('Projetos/Casa')).heldShares).toEqual(['Obra']);
		expect((await open('Diário')).heldShares).toEqual([]);
		// The shared folder itself has none, and neither has one whose name starts the same.
		expect((await open('Projetos/Casa/Obra')).heldShares).toEqual([]);
		await ws.createFolder(site, 'Proj');
		expect((await open('Proj')).heldShares).toEqual([]);
		await Promise.resolve(actions.delete(event('Projetos/Casa') as never)).catch(() => undefined);
		expect(await rootNow()).toBe('@Obra');
		expect((await ws.readNote(site, '@Obra/Plano.md')).content).toBe('x');
	});

	it('says nothing of them to the people the folder is shared with', async () => {
		const bia = await createUser('Bia');
		const [id] = await service.folderIdsByPath(rui, ['Projetos']);
		const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, bia));
		await shareAccepted({ ownerId: rui, folderId: id, email, access: 'write' });
		for (const path of ['@Projetos', '@Projetos/Casa']) {
			const data = await open(path, bia);
			expect(data.heldShares, path).toEqual([]);
			expect(JSON.stringify(data), path).not.toMatch(/Obra|Ana/);
		}
	});

	it('does not name one that its owner keeps private', async () => {
		await service.setFolderFlags(ana, 'Obra', { isPrivate: true });
		expect((await open('Projetos/Casa')).heldShares).toEqual([]);
	});
});
